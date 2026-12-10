import { useEffect, useId, useState, type ReactNode } from 'react'
import { Search, SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import type { Conexao, Membro, Tag } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { formatarNumero } from '../leads/filtros'
import {
  contarFiltros,
  DIAS_SEM_INTERACAO,
  ROTULO_SITUACAO,
  SEM_RESPONSAVEL,
  type ChaveFiltro,
  type FiltrosQuadro,
  type SituacaoFiltro,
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

const OPCOES_SITUACAO: Opcao[] = (Object.keys(ROTULO_SITUACAO) as SituacaoFiltro[]).map((v) => ({
  valor: v,
  rotulo: ROTULO_SITUACAO[v],
}))

function opcoesResponsavel(membros: Membro[]): Opcao[] {
  return [
    { valor: SEM_RESPONSAVEL, rotulo: 'Sem responsável' },
    ...membros.map((m) => ({ valor: m.usuario_id, rotulo: m.nome })),
  ]
}

/**
 * Busca com espera de 300 ms antes de ir para a URL (`?q=`). Acompanha a URL quando ela muda por fora
 * (ex.: "Limpar"). Ao perder o foco, grava na hora o texto pendente. `autoFocus` e `aoSair` servem à busca que
 * expande no celular.
 */
export function CampoBusca({
  valor,
  aoMudar,
  className,
  autoFocus,
  aoSair,
}: {
  valor: string
  aoMudar: (v: string) => void
  className?: string
  autoFocus?: boolean
  aoSair?: () => void
}) {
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

  // Ao sair do campo, o texto ainda na espera vai para a URL na hora: no celular a busca fecha no blur e,
  // sem isso, o que foi digitado nos últimos 300 ms se perderia.
  function sair() {
    if (texto.trim() !== valor.trim()) aoMudar(texto.trim())
    aoSair?.()
  }

  return (
    <div className={cn('relative w-[240px] max-w-full', className)}>
      <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-texto-3" />
      <Input
        type="search"
        aria-label="Pesquisar por nome, telefone, e-mail ou CPF"
        placeholder="Pesquisar..."
        title="Nome, telefone, e-mail ou CPF"
        value={texto}
        maxLength={60}
        autoFocus={autoFocus}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={sair}
        onKeyDown={(e) => e.key === 'Escape' && sair()}
        className="h-8 pl-9 text-[13px] pointer-coarse:h-11"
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

/** Sheet com todos os filtros (Pessoas, Andamento, Lead). */
export function PainelFiltros({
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
          <SheetDescription className="text-[13px] text-texto-2">Aplicados na hora ao funil.</SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-5 py-5">
          <Secao titulo="Pessoas">{linha('responsavel', 'Responsável', opcoesResponsavel(opcoes.membros))}</Secao>
          <Secao titulo="Andamento">
            {linha('situacao', 'Situação', OPCOES_SITUACAO)}
            {linha(
              'etapaId',
              'Etapa',
              opcoes.etapas.map((e) => ({ valor: e.id, rotulo: e.nome, cor: e.corCss })),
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
            {visiveis === null ? 'Ver negócios' : `Ver ${formatarNumero(visiveis)} ${visiveis === 1 ? 'negócio' : 'negócios'}`}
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

/** Botão "Filtros" escuro com o contador de filtros ativos; abre o `PainelFiltros`. */
export function BotaoFiltros({ ativos, aoClicar, className }: { ativos: number; aoClicar: () => void; className?: string }) {
  return (
    <Button
      tamanho="sm"
      onClick={aoClicar}
      className={cn('shrink-0 bg-texto text-superficie hover:bg-texto/85', className)}
      aria-label={ativos ? `Filtros, ${ativos} ${ativos === 1 ? 'ativo' : 'ativos'}` : 'Filtros'}
    >
      <SlidersHorizontal /> Filtros
      {ativos ? (
        <span className="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-[4px] bg-superficie px-1 text-[11px] font-semibold tabular-nums text-texto">
          {ativos}
        </span>
      ) : null}
    </Button>
  )
}
