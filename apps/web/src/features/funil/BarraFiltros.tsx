import { useCallback, useEffect, useId, useState, type ReactNode } from 'react'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import type { Conexao, Membro, Tag } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { CLASSE_COR } from '../tags/cores'
import { formatarNumero } from '../leads/filtros'
import {
  COR_FAMILIA,
  contarFiltros,
  DIAS_SEM_INTERACAO,
  SEM_RESPONSAVEL,
  type ChaveFiltro,
  type ChipFiltro,
  type FiltrosQuadro,
} from './filtros-funil'
import type { EtapaComCor } from './Quadro'

const TODOS = '__todos__'
const ESPERA_BUSCA = 300

export type OpcoesFiltro = {
  membros: Membro[]
  etapas: EtapaComCor[]
  tags: Tag[]
  conexoes: Conexao[]
}

type Props = {
  filtros: FiltrosQuadro
  opcoes: OpcoesFiltro
  chips: ChipFiltro[]
  /** Leads que passam nos filtros (soma das colunas visíveis); `null` enquanto carrega. */
  visiveis: number | null
  /** Total do funil, sem filtros. */
  total: number | null
  aoMudar: (parcial: Partial<FiltrosQuadro>) => void
  aoLimpar: () => void
}

export function BarraFiltros({ filtros, opcoes, chips, visiveis, total, aoMudar, aoLimpar }: Props) {
  const [painel, setPainel] = useState(false)
  const ativos = contarFiltros(filtros)
  const algumFiltro = ativos > 0 || Boolean(filtros.busca.trim())
  const aoBuscar = useCallback((busca: string) => aoMudar({ busca }), [aoMudar])

  return (
    <div className="flex shrink-0 flex-col gap-2 border-b border-borda bg-superficie px-3 py-2.5 lg:px-4">
      {/* Celular: só a busca e o botão "Filtros" (os atalhos ficam no sheet, que já tem todos os seletores). */}
      <div className="flex flex-wrap items-center gap-2">
        <CampoBusca valor={filtros.busca} aoMudar={aoBuscar} />
        <SeletorRapido
          className="max-md:hidden"
          rotulo="Responsável"
          valor={filtros.responsavel}
          aoMudar={(responsavel) => aoMudar({ responsavel })}
          opcoes={opcoesResponsavel(opcoes.membros)}
        />
        <SeletorRapido
          className="max-md:hidden"
          rotulo="Etapa"
          valor={filtros.etapaId}
          aoMudar={(etapaId) => aoMudar({ etapaId })}
          opcoes={opcoes.etapas.map((e) => ({ valor: e.id, rotulo: e.nome, cor: e.cor }))}
        />
        <SeletorRapido
          className="max-md:hidden"
          rotulo="Tag"
          valor={filtros.tagId}
          aoMudar={(tagId) => aoMudar({ tagId })}
          opcoes={opcoes.tags.map((t) => ({ valor: t.id, rotulo: t.nome }))}
        />
        <SeletorRapido
          className="max-md:hidden"
          rotulo="Conexão"
          valor={filtros.conexaoId}
          aoMudar={(conexaoId) => aoMudar({ conexaoId })}
          opcoes={opcoes.conexoes.map((c) => ({ valor: c.id, rotulo: c.nome }))}
        />
        <Button
          tamanho="sm"
          onClick={() => setPainel(true)}
          className="shrink-0 bg-texto text-superficie hover:bg-texto/85"
          aria-label={ativos ? `Filtros, ${ativos} ${ativos === 1 ? 'ativo' : 'ativos'}` : 'Filtros'}
        >
          <SlidersHorizontal /> Filtros
          {ativos ? (
            <span className="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-[4px] bg-superficie px-1 text-[11px] font-semibold tabular-nums text-texto">
              {ativos}
            </span>
          ) : null}
        </Button>

        {algumFiltro ? (
          <p className="ml-auto flex items-center gap-1.5 text-xs text-texto-2 max-md:ml-0 max-md:w-full" aria-live="polite">
            <span className="tabular-nums">
              {visiveis === null ? '…' : formatarNumero(visiveis)} de {total === null ? '…' : formatarNumero(total)} leads
            </span>
            <span aria-hidden>·</span>
            <button
              type="button"
              onClick={aoLimpar}
              className="rounded-[4px] font-medium text-primaria-texto hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
            >
              Limpar
            </button>
          </p>
        ) : null}
      </div>

      {chips.length > 0 ? (
        <ul className="flex flex-wrap items-center gap-1.5" aria-label="Filtros ativos">
          {chips.map((c) => (
            <li key={c.chave}>
              <ChipAtivo chip={c} aoRemover={() => aoMudar({ [c.chave]: null } as Partial<FiltrosQuadro>)} />
            </li>
          ))}
        </ul>
      ) : null}

      <PainelFiltros
        aberto={painel}
        aoMudarAberto={setPainel}
        filtros={filtros}
        opcoes={opcoes}
        visiveis={visiveis}
        aoMudar={aoMudar}
        aoLimpar={aoLimpar}
      />
    </div>
  )
}

function opcoesResponsavel(membros: Membro[]): Opcao[] {
  return [
    { valor: SEM_RESPONSAVEL, rotulo: 'Sem responsável' },
    ...membros.map((m) => ({ valor: m.usuario_id, rotulo: m.nome })),
  ]
}

function CampoBusca({ valor, aoMudar }: { valor: string; aoMudar: (v: string) => void }) {
  const [texto, setTexto] = useState(valor)
  const [ultimoUrl, setUltimoUrl] = useState(valor)
  // A URL mudou por fora (ex.: "Limpar"): o campo acompanha.
  if (valor !== ultimoUrl) {
    setUltimoUrl(valor)
    if (valor.trim() !== texto.trim()) setTexto(valor)
  }

  useEffect(() => {
    if (texto.trim() === valor.trim()) return
    const t = setTimeout(() => aoMudar(texto.trim()), ESPERA_BUSCA)
    return () => clearTimeout(t)
  }, [texto, valor, aoMudar])

  return (
    <div className="relative w-[260px] max-w-full max-md:w-auto max-md:min-w-0 max-md:flex-1 max-md:basis-0">
      <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-texto-3" />
      <Input
        type="search"
        aria-label="Buscar por nome, telefone, e-mail ou CPF"
        placeholder="Nome, telefone, e-mail ou CPF"
        value={texto}
        maxLength={60}
        onChange={(e) => setTexto(e.target.value)}
        className="h-8 pl-9 text-[13px]"
      />
    </div>
  )
}

type Opcao = { valor: string; rotulo: string; cor?: string }

function SeletorRapido({
  rotulo,
  valor,
  opcoes,
  aoMudar,
  className,
  id,
}: {
  rotulo: string
  valor: string | null
  opcoes: Opcao[]
  aoMudar: (v: string | null) => void
  className?: string
  id?: string
}) {
  const valido = valor && opcoes.some((o) => o.valor === valor) ? valor : TODOS
  return (
    <Select value={valido} onValueChange={(v) => aoMudar(v === TODOS ? null : v)}>
      <SelectTrigger
        id={id}
        aria-label={rotulo}
        className={cn(
          'h-8 w-auto min-w-0 max-w-48 gap-1.5 px-2.5 text-[13px]',
          valido !== TODOS && 'border-primaria/40 bg-primaria-suave text-primaria-texto',
          className,
        )}
      >
        <SelectValue placeholder={rotulo} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={TODOS}>{rotulo}: todos</SelectItem>
        {opcoes.map((o) => (
          <SelectItem key={o.valor} value={o.valor}>
            <span className="inline-flex min-w-0 items-center gap-2">
              {o.cor ? <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: o.cor }} /> : null}
              <span className="truncate">{o.rotulo}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function ChipAtivo({ chip, aoRemover }: { chip: ChipFiltro; aoRemover: () => void }) {
  return (
    <span
      className={cn(
        'inline-flex h-6 max-w-72 items-center gap-1 rounded-[5px] pl-2 pr-0.5 text-xs font-medium',
        CLASSE_COR[COR_FAMILIA[chip.familia]],
      )}
    >
      <span className="truncate">{chip.rotulo}</span>
      <button
        type="button"
        onClick={aoRemover}
        aria-label={`Remover filtro ${chip.rotulo}`}
        className="relative inline-flex size-5 items-center justify-center rounded-[4px] opacity-70 after:absolute after:-inset-1 hover:bg-current/10 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-foco"
      >
        <X className="size-3" aria-hidden />
      </button>
    </span>
  )
}

function PainelFiltros({
  aberto,
  aoMudarAberto,
  filtros,
  opcoes,
  visiveis,
  aoMudar,
  aoLimpar,
}: {
  aberto: boolean
  aoMudarAberto: (v: boolean) => void
  filtros: FiltrosQuadro
  opcoes: OpcoesFiltro
  visiveis: number | null
  aoMudar: (parcial: Partial<FiltrosQuadro>) => void
  aoLimpar: () => void
}) {
  const base = useId()
  const linha = (chave: ChaveFiltro, rotulo: string, opcoesLinha: Opcao[], todos?: string) => (
    <Linha rotulo={rotulo} htmlFor={`${base}-${chave}`}>
      <SeletorRapido
        id={`${base}-${chave}`}
        rotulo={todos ?? rotulo}
        valor={filtros[chave] === null ? null : String(filtros[chave])}
        opcoes={opcoesLinha}
        aoMudar={(v) =>
          aoMudar({ [chave]: chave === 'semInteracaoDias' ? (v ? Number(v) : null) : v } as Partial<FiltrosQuadro>)
        }
        className="h-9 w-full max-w-none"
      />
    </Linha>
  )

  return (
    <Sheet open={aberto} onOpenChange={aoMudarAberto}>
      <SheetContent side="right" className="w-full gap-0 sm:max-w-[400px]">
        <SheetHeader className="border-b border-borda px-5 py-4 pr-14">
          <SheetTitle className="text-base">Filtros</SheetTitle>
          <SheetDescription className="text-[13px] text-texto-2">Aplicados na hora ao quadro.</SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-5 py-5">
          <Secao titulo="Pessoas">{linha('responsavel', 'Responsável', opcoesResponsavel(opcoes.membros))}</Secao>
          <Secao titulo="Andamento">
            {linha(
              'etapaId',
              'Etapa',
              opcoes.etapas.map((e) => ({ valor: e.id, rotulo: e.nome, cor: e.cor })),
            )}
            {linha(
              'semInteracaoDias',
              'Sem interação',
              DIAS_SEM_INTERACAO.map((d) => ({ valor: String(d), rotulo: `Há ${d} dias ou mais` })),
              'Sem interação',
            )}
          </Secao>
          <Secao titulo="Lead">
            {linha('tagId', 'Tags', opcoes.tags.map((t) => ({ valor: t.id, rotulo: t.nome })), 'Tag')}
            {linha('conexaoId', 'Conexão', opcoes.conexoes.map((c) => ({ valor: c.id, rotulo: c.nome })))}
          </Secao>
        </div>
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-borda px-5 py-4">
          <Button variant="secundaria" onClick={aoLimpar} disabled={contarFiltros(filtros) === 0 && !filtros.busca}>
            Limpar
          </Button>
          <Button onClick={() => aoMudarAberto(false)}>
            {visiveis === null ? 'Ver leads' : `Ver ${formatarNumero(visiveis)} ${visiveis === 1 ? 'lead' : 'leads'}`}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  )
}

function Secao({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className="text-[11px] font-semibold uppercase tracking-wide text-texto-3">{titulo}</h3>
      {children}
    </section>
  )
}

function Linha({ rotulo, htmlFor, children }: { rotulo: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[104px_1fr] items-center gap-3">
      <label htmlFor={htmlFor} className="text-[13px] text-texto-2">
        {rotulo}
      </label>
      {children}
    </div>
  )
}
