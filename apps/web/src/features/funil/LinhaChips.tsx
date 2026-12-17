import { useState, type ComponentProps, type ReactNode } from 'react'
import { Check, ChevronDown, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@/components/ui/dropdown-menu'
import { Campo, Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { formatarNumero } from '../leads/filtros'
import {
  dataDaUrl,
  dataParaUrl,
  ORDENS,
  PERIODOS_INTERVALO,
  ROTULO_INTERVALO,
  ROTULO_ORDEM,
  rotuloIntervalo,
  type ChaveFiltro,
  type ChipFiltro,
  type Intervalo,
  type OrdemQuadro,
} from './filtros-funil'

/** Chip do funil: rótulo preto + valor azul, com borda (referência DataCrazy). */
const ESTILO_CHIP =
  'inline-flex h-8 max-w-80 items-center gap-1.5 rounded-md border border-borda bg-superficie px-2.5 text-[13px] pointer-coarse:h-11'

/** Itens de ordenação (para o menu próprio e para o submenu do ⋮ no celular). */
export function ItensOrdenacao({ ordem, aoMudar }: { ordem: OrdemQuadro; aoMudar: (o: OrdemQuadro) => void }) {
  return (
    <>
      {ORDENS.map((o) => (
        <MenuItem key={o} onSelect={() => aoMudar(o)} role="menuitemradio" aria-checked={o === ordem}>
          <Check className={cn(o !== ordem && 'invisible')} aria-hidden />
          {ROTULO_ORDEM[o]}
        </MenuItem>
      ))}
    </>
  )
}

export function MenuOrdenacao({
  ordem,
  aoMudar,
  children,
}: {
  ordem: OrdemQuadro
  aoMudar: (o: OrdemQuadro) => void
  /** O gatilho (botão ou chip). */
  children: ReactNode
}) {
  return (
    <Menu>
      <MenuTrigger asChild>{children}</MenuTrigger>
      <MenuContent align="start" className="w-56">
        <MenuLabel className="text-xs font-medium text-texto-3">Ordenar negócios por</MenuLabel>
        <ItensOrdenacao ordem={ordem} aoMudar={aoMudar} />
      </MenuContent>
    </Menu>
  )
}

/** Escolha do intervalo pela data de entrada: períodos prontos ou de/até. */
export function SeletorIntervalo({
  intervalo,
  aoMudar,
  children,
}: {
  intervalo: Intervalo
  aoMudar: (i: Intervalo) => void
  children: ReactNode
}) {
  const [aberto, setAberto] = useState(false)
  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent className="w-72 p-1" aria-label="Intervalo">
        {aberto ? (
          <ConteudoIntervalo
            intervalo={intervalo}
            aoMudar={(i) => {
              aoMudar(i)
              setAberto(false)
            }}
          />
        ) : null}
      </PopoverContent>
    </Popover>
  )
}

function ConteudoIntervalo({ intervalo, aoMudar }: { intervalo: Intervalo; aoMudar: (i: Intervalo) => void }) {
  const hoje = dataParaUrl(new Date())
  const [de, setDe] = useState(intervalo.tipo === 'personalizado' ? intervalo.de : '')
  const [ate, setAte] = useState(intervalo.tipo === 'personalizado' ? intervalo.ate : '')
  const valido = Boolean(dataDaUrl(de) && dataDaUrl(ate))
  return (
    <div className="flex flex-col">
      <p className="px-2 py-1.5 text-xs font-medium text-texto-3">Data de criação do negócio</p>
      <ul className="flex flex-col">
        {PERIODOS_INTERVALO.map((p) => (
          <li key={p}>
            <button
              type="button"
              aria-pressed={intervalo.tipo === p}
              onClick={() => aoMudar({ tipo: p })}
              className="flex h-8 w-full items-center gap-2 rounded-[6px] px-2 text-left text-sm hover:bg-hover focus-visible:bg-hover focus-visible:outline-none pointer-coarse:h-11"
            >
              <Check className={cn('size-4 text-texto-3', intervalo.tipo !== p && 'invisible')} aria-hidden />
              {ROTULO_INTERVALO[p]}
            </button>
          </li>
        ))}
      </ul>
      <form
        className="mt-1 flex flex-col gap-2 border-t border-borda px-2 pb-1 pt-2.5"
        onSubmit={(e) => {
          e.preventDefault()
          if (!valido) return
          const [a, b] = de <= ate ? [de, ate] : [ate, de]
          aoMudar({ tipo: 'personalizado', de: a, ate: b })
        }}
      >
        <p className="text-xs font-medium text-texto-3">Personalizado</p>
        <div className="grid grid-cols-2 gap-2">
          <Campo rotulo="De" htmlFor="intervalo-de">
            <Input id="intervalo-de" type="date" max={hoje} value={de} onChange={(e) => setDe(e.target.value)} className="h-8 px-2 text-[13px]" />
          </Campo>
          <Campo rotulo="Até" htmlFor="intervalo-ate">
            <Input id="intervalo-ate" type="date" max={hoje} value={ate} onChange={(e) => setAte(e.target.value)} className="h-8 px-2 text-[13px]" />
          </Campo>
        </div>
        <Button type="submit" tamanho="sm" disabled={!valido}>
          Aplicar
        </Button>
      </form>
    </div>
  )
}

/** Chip com rótulo e valor que abre um menu (Ordenação, Intervalo). */
function ChipMenu({ rotulo, valor, ...props }: { rotulo: string; valor: string } & ComponentProps<'button'>) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        ESTILO_CHIP,
        'hover:border-borda-forte focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco',
      )}
    >
      <span className="font-medium text-texto">{rotulo}</span>
      <span className="truncate text-primaria-traco">{valor}</span>
      <ChevronDown className="size-3.5 shrink-0 text-texto-3" aria-hidden />
    </button>
  )
}

function ChipFiltroAtivo({ chip, aoRemover }: { chip: ChipFiltro; aoRemover: () => void }) {
  return (
    <span className={cn(ESTILO_CHIP, 'pr-0.5')}>
      <span className="shrink-0 font-medium text-texto">{chip.nome}</span>
      <span className="truncate text-primaria-traco" title={chip.valor}>
        {chip.valor}
      </span>
      <button
        type="button"
        onClick={aoRemover}
        aria-label={`Remover filtro ${chip.rotulo}`}
        className="inline-flex size-7 shrink-0 items-center justify-center rounded-[6px] text-texto-3 hover:bg-hover hover:text-texto focus-visible:outline-2 focus-visible:outline-foco pointer-coarse:size-10"
      >
        <X className="size-3.5" aria-hidden />
      </button>
    </span>
  )
}

/**
 * Linha abaixo do cabeçalho: chips de Ordenação e Intervalo (sempre), um chip por filtro ativo,
 * "Limpar" quando há filtro e "N de M negócios" à direita só com filtro.
 */
export function LinhaChips({
  ordem,
  aoOrdem,
  intervalo,
  aoIntervalo,
  chips,
  aoRemover,
  comFiltro,
  aoLimpar,
  visiveis,
  total,
}: {
  ordem: OrdemQuadro
  aoOrdem: (o: OrdemQuadro) => void
  intervalo: Intervalo
  aoIntervalo: (i: Intervalo) => void
  chips: ChipFiltro[]
  aoRemover: (chave: ChaveFiltro) => void
  /** Algum filtro (busca, painel ou intervalo) ativo. */
  comFiltro: boolean
  aoLimpar: () => void
  /** Leads que passam nos filtros na visão atual; `null` enquanto carrega. */
  visiveis: number | null
  /** Total do funil, sem filtros. */
  total: number | null
}) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 bg-superficie px-4 pb-3 lg:px-6">
      <MenuOrdenacao ordem={ordem} aoMudar={aoOrdem}>
        <ChipMenu rotulo="Ordenação" valor={ROTULO_ORDEM[ordem]} aria-label={`Ordenação: ${ROTULO_ORDEM[ordem]}`} />
      </MenuOrdenacao>
      <SeletorIntervalo intervalo={intervalo} aoMudar={aoIntervalo}>
        <ChipMenu rotulo="Intervalo" valor={rotuloIntervalo(intervalo)} aria-label={`Intervalo: ${rotuloIntervalo(intervalo)}`} />
      </SeletorIntervalo>
      {chips.length > 0 ? (
        <ul className="contents" aria-label="Filtros ativos">
          {chips.map((c) => (
            <li key={c.chave} className="min-w-0">
              <ChipFiltroAtivo chip={c} aoRemover={() => aoRemover(c.chave)} />
            </li>
          ))}
        </ul>
      ) : null}
      {comFiltro ? (
        <>
          <Button variant="link" tamanho="sm" onClick={aoLimpar} className="px-1 text-[13px] underline pointer-coarse:min-h-11">
            Limpar
          </Button>
          <p className="ml-auto text-xs tabular-nums text-texto-2" aria-live="polite">
            {visiveis === null ? '…' : formatarNumero(visiveis)} de {total === null ? '…' : formatarNumero(total)} negócios
          </p>
        </>
      ) : null}
    </div>
  )
}
