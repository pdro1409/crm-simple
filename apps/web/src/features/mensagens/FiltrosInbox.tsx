import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ListFilter, Search, UserRoundX, X } from "lucide-react";
import { AvatarMembro } from "@/components/avatar-membro";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useMidiaQuery } from "@/lib/midia-query";
import type { Conexao, Membro, Tag } from "@/lib/tipos";
import { cn } from "@/lib/utils";
import { corDaEtapa } from "../funil/cores-etapa";
import type { FunilComEtapas } from "../funil/hooks-funis";
import { TagChip } from "../tags/componentes";
import {
  chipsDosFiltros,
  contarFiltros,
  limparFiltros,
  ROTULO_ABA,
  ROTULO_PERIODO,
  ROTULO_STATUS,
  SEM_RESPONSAVEL,
  semGrupo,
  type Aba,
  type FiltrosInbox as Filtros,
  type NomesFiltros,
  type PeriodoConversa,
  type StatusConversa,
} from "./filtros";

const ESPERA_BUSCA = 300;
/** Abaixo de `md`, o painel abre num sheet de baixo; acima, num popover. */
const CELULAR = "(max-width: 767px)";
const TODOS = "__todos__";

export type OpcoesFiltrosInbox = {
  membros: Pick<Membro, "usuario_id" | "nome" | "foto_path">[];
  funis: Pick<FunilComEtapas, "id" | "nome" | "etapas">[];
  conexoes: Pick<Conexao, "id" | "nome">[];
  tags: Pick<Tag, "id" | "nome" | "cor">[];
};

type Props = {
  filtros: Filtros;
  aoMudar: (f: Filtros) => void;
  opcoes: OpcoesFiltrosInbox;
  /** `conversas.ver_todas`: seção Atendente no painel. Sem ela, a seção não aparece (o "Ver sem responsável" da tela vazia ainda liga o chip). */
  podeVerTodas: boolean;
};

export function FiltrosInbox({
  filtros,
  aoMudar,
  opcoes,
  podeVerTodas,
}: Props) {
  const nomes: NomesFiltros = {
    membros: new Map(opcoes.membros.map((m) => [m.usuario_id, m.nome])),
    etapas: new Map(
      opcoes.funis.flatMap((f) => f.etapas.map((e) => [e.id, e.nome] as const)),
    ),
    conexoes: new Map(opcoes.conexoes.map((c) => [c.id, c.nome])),
    tags: new Map(opcoes.tags.map((t) => [t.id, t.nome])),
  };
  const chips = chipsDosFiltros(filtros, nomes);

  return (
    <div className="flex flex-col gap-2.5 px-3 pb-2.5 pt-1">
      <CampoBusca
        valor={filtros.busca}
        aoMudar={(busca) => aoMudar({ ...filtros, busca })}
      />
      <div className="flex items-center gap-2">
        <Tabs
          className="min-w-0 flex-1"
          value={filtros.aba}
          // "Minhas" é o atalho de "atendente = eu": os dois não se somam.
          onValueChange={(v) =>
            aoMudar({
              ...filtros,
              aba: v as Aba,
              atendentes: v === "minhas" ? [] : filtros.atendentes,
            })
          }
        >
          <TabsList className="w-full">
            {(Object.keys(ROTULO_ABA) as Aba[]).map((a) => (
              <TabsTrigger
                key={a}
                value={a}
                className="whitespace-nowrap px-1.5"
              >
                {ROTULO_ABA[a]}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <BotaoFiltros
          filtros={filtros}
          aoMudar={aoMudar}
          opcoes={opcoes}
          podeVerTodas={podeVerTodas}
        />
      </div>
      {chips.length ? (
        <div className="-mx-3 flex items-center gap-1.5 overflow-x-auto px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <ul
            className="flex shrink-0 items-center gap-1.5"
            aria-label="Filtros ativos"
          >
            {chips.map((c) => (
              <li key={c.grupo}>
                <span
                  title={c.titulo}
                  className="inline-flex h-7 max-w-56 items-center gap-0.5 rounded-full bg-primaria-suave pl-2.5 pr-0.5 text-xs font-medium text-primaria-texto"
                >
                  <span className="truncate">{c.rotulo}</span>
                  <button
                    type="button"
                    onClick={() => aoMudar(semGrupo(filtros, c.grupo))}
                    aria-label={`Remover filtro ${c.titulo}`}
                    className="relative inline-flex size-6 shrink-0 items-center justify-center rounded-full opacity-70 after:absolute after:-inset-1 hover:bg-primaria-suave-2 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-foco pointer-coarse:after:-inset-2.5"
                  >
                    <X className="size-3.5" aria-hidden />
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() =>
              aoMudar({ ...limparFiltros(filtros), busca: filtros.busca })
            }
            className="relative shrink-0 rounded-[4px] px-1 text-xs font-medium text-primaria-texto after:absolute after:-inset-y-2 after:inset-x-0 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco pointer-coarse:after:-inset-y-2.5"
          >
            Limpar
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Busca com espera de 300 ms: o texto é local e só vai para os filtros (e a URL) quando a pessoa para. */
function CampoBusca({
  valor,
  aoMudar,
}: {
  valor: string;
  aoMudar: (v: string) => void;
}) {
  const [texto, setTexto] = useState(valor);
  const [aplicado, setAplicado] = useState(valor);
  const aoMudarRef = useRef(aoMudar);
  useEffect(() => {
    aoMudarRef.current = aoMudar;
  });
  // Os filtros mudaram por fora (ex.: "Limpar filtros", voltar do navegador): o campo acompanha.
  if (valor !== aplicado) {
    setAplicado(valor);
    setTexto(valor);
  }
  useEffect(() => {
    if (texto === aplicado) return;
    const t = setTimeout(() => {
      setAplicado(texto);
      aoMudarRef.current(texto);
    }, ESPERA_BUSCA);
    return () => clearTimeout(t);
  }, [texto, aplicado]);

  return (
    <div className="relative">
      <Search
        aria-hidden
        className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-texto-3"
      />
      <input
        type="search"
        value={texto}
        maxLength={60}
        onChange={(e) => setTexto(e.target.value)}
        placeholder="Nome, telefone, e-mail ou CPF"
        aria-label="Buscar por nome, telefone, e-mail ou CPF"
        className="h-9 w-full rounded-ui border border-transparent bg-hover pl-9 pr-9 text-[13px] placeholder:text-texto-3 focus-visible:border-primaria focus-visible:bg-superficie focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-primaria/15 pointer-coarse:h-11 pointer-coarse:text-base [&::-webkit-search-cancel-button]:hidden"
      />
      {texto ? (
        <button
          type="button"
          aria-label="Limpar busca"
          onClick={() => {
            setTexto("");
            setAplicado("");
            aoMudar("");
          }}
          className="absolute right-1 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-texto-3 hover:bg-selecionado hover:text-texto focus-visible:outline-2 focus-visible:outline-foco pointer-coarse:size-10"
        >
          <X className="size-4" />
        </button>
      ) : null}
    </div>
  );
}

function BotaoFiltros({ filtros, aoMudar, opcoes, podeVerTodas }: Props) {
  const [aberto, setAberto] = useState(false);
  const celular = useMidiaQuery(CELULAR);
  const ativos = contarFiltros(filtros);

  const botao = (
    <Button
      variant="secundaria"
      tamanho="sm"
      aria-label={
        ativos
          ? `Filtros, ${ativos} ${ativos === 1 ? "ativo" : "ativos"}`
          : "Filtros"
      }
      className={cn(
        "h-9 shrink-0",
        ativos > 0 &&
          "border-primaria/40 bg-primaria-suave text-primaria-texto hover:bg-primaria-suave",
      )}
      onClick={celular ? () => setAberto(true) : undefined}
    >
      <ListFilter /> Filtros
      {ativos ? (
        <span
          aria-hidden
          className="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-[4px] bg-primaria px-1 text-[11px] font-semibold tabular-nums text-sobre-primaria"
        >
          {ativos}
        </span>
      ) : null}
    </Button>
  );

  const conteudo = (
    <ConteudoPainel
      filtros={filtros}
      aoMudar={aoMudar}
      opcoes={opcoes}
      podeVerTodas={podeVerTodas}
    />
  );
  const rodape = (
    <div className="flex shrink-0 items-center justify-between gap-2 border-t border-borda px-4 py-3">
      <Button
        variant="fantasma"
        tamanho="sm"
        disabled={ativos === 0}
        onClick={() =>
          aoMudar({ ...limparFiltros(filtros), busca: filtros.busca })
        }
      >
        Limpar
      </Button>
      <Button tamanho="sm" onClick={() => setAberto(false)}>
        Ver conversas
      </Button>
    </div>
  );

  if (celular) {
    return (
      <>
        {botao}
        <Sheet open={aberto} onOpenChange={setAberto}>
          <SheetContent
            side="bottom"
            className="max-h-[85dvh] gap-0 rounded-t-cartao"
          >
            <SheetHeader className="border-b border-borda px-5 py-4 pr-14">
              <SheetTitle className="text-base">Filtros</SheetTitle>
              <SheetDescription className="text-[13px] text-texto-2">
                Aplicados na hora à lista.
              </SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
              {conteudo}
            </div>
            {rodape}
          </SheetContent>
        </Sheet>
      </>
    );
  }

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>{botao}</PopoverTrigger>
      <PopoverContent
        align="end"
        aria-label="Filtros"
        className="flex max-h-[min(560px,var(--radix-popover-content-available-height))] w-[340px] flex-col p-0"
      >
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
          {conteudo}
        </div>
        {rodape}
      </PopoverContent>
    </Popover>
  );
}

function ConteudoPainel({ filtros, aoMudar, opcoes, podeVerTodas }: Props) {
  const base = useId();
  const alternar = (lista: string[], valor: string, ligado: boolean) =>
    ligado
      ? [...lista.filter((v) => v !== valor), valor]
      : lista.filter((v) => v !== valor);

  const mudarAtendente = (valor: string, ligado: boolean) =>
    // Escolher atendente sai do atalho "Minhas".
    aoMudar({
      ...filtros,
      aba: "todas",
      atendentes: alternar(filtros.atendentes, valor, ligado),
    });

  return (
    <div className="flex flex-col gap-5">
      {podeVerTodas ? (
        <Secao titulo="Atendente">
          <Opcao
            marcado={filtros.atendentes.includes(SEM_RESPONSAVEL)}
            aoMudar={(v) => mudarAtendente(SEM_RESPONSAVEL, v)}
            icone={
              <span
                aria-hidden
                className="inline-flex size-6 items-center justify-center rounded-full bg-hover text-texto-3"
              >
                <UserRoundX className="size-3.5" />
              </span>
            }
          >
            Sem responsável
          </Opcao>
          {podeVerTodas
            ? opcoes.membros.map((m) => (
                <Opcao
                  key={m.usuario_id}
                  marcado={filtros.atendentes.includes(m.usuario_id)}
                  aoMudar={(v) => mudarAtendente(m.usuario_id, v)}
                  icone={
                    <AvatarMembro membro={m} className="size-6 text-[10px]" />
                  }
                >
                  {m.nome}
                </Opcao>
              ))
            : null}
        </Secao>
      ) : null}

      {opcoes.funis.some((f) => f.etapas.length) ? (
        <Secao titulo="Etapa do funil">
          {opcoes.funis.map((f) =>
            f.etapas.length ? (
              <div
                key={f.id}
                role="group"
                aria-label={f.nome}
                className="flex flex-col"
              >
                {opcoes.funis.length > 1 ? (
                  <p className="truncate px-2 pb-0.5 pt-1 text-xs font-medium text-texto-2">
                    {f.nome}
                  </p>
                ) : null}
                {f.etapas.map((e) => (
                  <Opcao
                    key={e.id}
                    marcado={filtros.etapas.includes(e.id)}
                    aoMudar={(v) =>
                      aoMudar({
                        ...filtros,
                        etapas: alternar(filtros.etapas, e.id, v),
                      })
                    }
                    icone={
                      <span
                        aria-hidden
                        className="mx-1 size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: corDaEtapa(e.cor, e.tipo) }}
                      />
                    }
                  >
                    {e.nome}
                  </Opcao>
                ))}
              </div>
            ) : null,
          )}
        </Secao>
      ) : null}

      <Secao titulo="Status">
        <RadioGroup
          aria-label="Status"
          className="gap-0"
          value={filtros.status ?? TODOS}
          onValueChange={(v) =>
            aoMudar({
              ...filtros,
              status: v === TODOS ? null : (v as StatusConversa),
            })
          }
        >
          <OpcaoRadio id={`${base}-st-todos`} valor={TODOS} rotulo="Todos" />
          {(Object.keys(ROTULO_STATUS) as StatusConversa[]).map((s) => (
            <OpcaoRadio
              key={s}
              id={`${base}-st-${s}`}
              valor={s}
              rotulo={ROTULO_STATUS[s]}
            />
          ))}
        </RadioGroup>
      </Secao>

      <Secao titulo="Última mensagem">
        <RadioGroup
          aria-label="Período da última mensagem"
          className="gap-0"
          value={filtros.periodo ?? TODOS}
          onValueChange={(v) => {
            const periodo = v === TODOS ? null : (v as PeriodoConversa);
            aoMudar({
              ...filtros,
              periodo,
              de: periodo === "personalizado" ? filtros.de : null,
              ate: periodo === "personalizado" ? filtros.ate : null,
            });
          }}
        >
          <OpcaoRadio
            id={`${base}-p-todos`}
            valor={TODOS}
            rotulo="Qualquer data"
          />
          {(Object.keys(ROTULO_PERIODO) as PeriodoConversa[]).map((p) => (
            <OpcaoRadio
              key={p}
              id={`${base}-p-${p}`}
              valor={p}
              rotulo={ROTULO_PERIODO[p]}
            />
          ))}
        </RadioGroup>
        {filtros.periodo === "personalizado" ? (
          <div className="grid grid-cols-2 gap-2 px-2 pt-1">
            <label className="flex min-w-0 flex-col gap-1 text-xs text-texto-2">
              De
              <Input
                type="date"
                value={filtros.de ?? ""}
                max={filtros.ate ?? undefined}
                onChange={(e) =>
                  aoMudar({ ...filtros, de: e.target.value || null })
                }
                className="min-w-0 px-2 text-[13px]"
              />
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-xs text-texto-2">
              Até
              <Input
                type="date"
                value={filtros.ate ?? ""}
                min={filtros.de ?? undefined}
                onChange={(e) =>
                  aoMudar({ ...filtros, ate: e.target.value || null })
                }
                className="min-w-0 px-2 text-[13px]"
              />
            </label>
          </div>
        ) : null}
      </Secao>

      {opcoes.conexoes.length > 1 ? (
        <Secao titulo="Conexão">
          {opcoes.conexoes.map((c) => (
            <Opcao
              key={c.id}
              marcado={filtros.conexoes.includes(c.id)}
              aoMudar={(v) =>
                aoMudar({
                  ...filtros,
                  conexoes: alternar(filtros.conexoes, c.id, v),
                })
              }
            >
              {c.nome}
            </Opcao>
          ))}
        </Secao>
      ) : null}

      {opcoes.tags.length ? (
        <Secao titulo="Tag">
          {opcoes.tags.map((t) => (
            <Opcao
              key={t.id}
              rotulo={t.nome}
              marcado={filtros.tags.includes(t.id)}
              aoMudar={(v) =>
                aoMudar({ ...filtros, tags: alternar(filtros.tags, t.id, v) })
              }
            >
              <TagChip tag={t} className="h-6 text-xs" />
            </Opcao>
          ))}
        </Secao>
      ) : null}
    </div>
  );
}

function Secao({ titulo, children }: { titulo: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col">
      <h3
        id={id}
        className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-texto-3"
      >
        {titulo}
      </h3>
      {children}
    </section>
  );
}

const CLASSE_LINHA =
  "flex min-h-9 cursor-pointer items-center gap-2.5 rounded-ui px-2 text-[13px] text-texto hover:bg-hover pointer-coarse:min-h-11 pointer-coarse:text-sm";

/** Linha de seleção múltipla: a linha inteira é o rótulo (alvo de 36 px, 44 px no toque). */
function Opcao({
  marcado,
  aoMudar,
  icone,
  rotulo,
  children,
}: {
  marcado: boolean;
  aoMudar: (v: boolean) => void;
  icone?: ReactNode;
  /** Nome acessível quando o conteúdo não é texto simples. */
  rotulo?: string;
  children: ReactNode;
}) {
  return (
    <label className={CLASSE_LINHA}>
      <Checkbox
        checked={marcado}
        onCheckedChange={(v) => aoMudar(v === true)}
        aria-label={rotulo}
        className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
      />
      {icone}
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </label>
  );
}

function OpcaoRadio({
  id,
  valor,
  rotulo,
}: {
  id: string;
  valor: string;
  rotulo: string;
}) {
  return (
    <label htmlFor={id} className={CLASSE_LINHA}>
      <RadioGroupItem id={id} value={valor} />
      <span className="min-w-0 flex-1 truncate">{rotulo}</span>
    </label>
  );
}
