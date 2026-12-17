import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useDndMonitor, useDroppable, type DragEndEvent } from '@dnd-kit/core'
import { arrayMove, horizontalListSortingStrategy, SortableContext, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Circle,
  KanbanSquare,
  MoreHorizontal,
  Pencil,
  Plus,
  SearchX,
  ThumbsDown,
  Trash2,
  Trophy,
} from 'lucide-react'
import { EstadoErro, EstadoVazio } from '@/components/estado'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogRodape } from '@/components/ui/dialog'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/dropdown-menu'
import { Campo, Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Dica } from '@/components/ui/tooltip'
import { useFotosLeads } from '@/lib/fotos-leads'
import type { Etapa, EtapaTipo, Membro, Tag } from '@/lib/tipos'
import { cn, deduplicarPorId } from '@/lib/utils'
import { usePode } from '../auth/sessao'
import { formatarBRL } from '../negocios/formato'
import { CardFunil, type AcoesCard } from './CardFunil'
import { bloquear } from './card-util'
import { ehCorEtapa, estilosDaEtapa, PALETA_ETAPA, ROTULO_COR_ETAPA, tokenCorEtapa, type CorEtapa } from './cores-etapa'
import { idColuna, idOrdemColuna, idZona, TIPO_COLUNA, zonaHabilitada, type Acao } from './destinos'
import { useExclusaoEtapa } from './exclusao-etapa'
import type { FiltrosQuadro } from './filtros-funil'
import { useCriarEtapa, useEditarEtapa, useReordenarEtapas } from './hooks-funis'
import { totalDaColuna, useColuna, useSomaColuna, type CardNegocio, type EstadoQuadro, type OrdemColuna } from './hooks-quadro'
import { useArrastoParaRolar, useRolagemHorizontal } from './rolagem'

/** Etapa com a cor já resolvida para CSS (`var(--color-etapa-<nome>)`); `cor` continua o nome gravado no banco. */
export type EtapaComCor = Etapa & { corCss: string }

/** Largura da coluna: ~85% da tela no celular (uma por vez, com snap), 310 px a partir de `md`. */
const LARGURA_COLUNA = 'w-[85%] shrink-0 snap-start md:w-[310px] md:snap-align-none'
const ESTILO_COLUNA = cn(
  LARGURA_COLUNA,
  'flex h-full flex-col overflow-hidden rounded-lg border border-t-4 border-borda bg-superficie shadow-ui',
)
const ESTILO_QUADRO =
  'flex h-full min-h-0 snap-x snap-mandatory scroll-px-3 gap-3 overflow-x-auto overscroll-x-contain px-3 pb-3 pt-3 [scrollbar-width:none] md:snap-none lg:gap-4 lg:px-4 [&::-webkit-scrollbar]:hidden'

export type ContextoCards = {
  membros: Map<string, Membro>
  tags: Map<string, Tag>
  agora: Date
  acoes: AcoesCard
  /** `negocios.editar`: "+" no cabeçalho da coluna abre "Novo negócio" nessa etapa. */
  aoNovoNegocio?: (etapaId: string) => void
}

export function Quadro({
  funilId,
  etapas,
  todas,
  gerencia,
  filtros,
  estado,
  arrastando,
  recente,
  ordem,
  aoTotal,
  aoLimparFiltros,
  contexto,
  zonas,
}: {
  funilId: string
  /** Colunas visíveis (o filtro de etapa pode deixar só uma). */
  etapas: EtapaComCor[]
  /** Todas as etapas do funil, na ordem: mover, excluir e reordenar usam a lista inteira. */
  todas: EtapaComCor[]
  /** `funis.gerenciar`: ⋯ da coluna, "+ Nova coluna" e reordenar arrastando o cabeçalho. */
  gerencia: boolean
  filtros: FiltrosQuadro
  estado: EstadoQuadro
  arrastando: CardNegocio | null
  recente: string | null
  /** Ordem global do funil (`?ordem=`), igual para todas as colunas. */
  ordem: OrdemColuna
  aoTotal: (etapaId: string, total: number | null) => void
  aoLimparFiltros: () => void
  contexto: ContextoCards
  zonas: Record<Acao, Etapa | null>
}) {
  const { ref, pontas, rolar } = useRolagemHorizontal<HTMLDivElement>()
  const arrastoRolagem = useArrastoParaRolar(ref)
  const reordenar = useReordenarEtapas()

  useDndMonitor({
    onDragEnd(e: DragEndEvent) {
      if (e.active.data.current?.tipo !== TIPO_COLUNA || !e.over || e.active.id === e.over.id) return
      const ids = todas.map((x) => x.id)
      const de = ids.indexOf(String(e.active.id).slice('coluna:'.length))
      const para = ids.indexOf(String(e.over.id).slice('coluna:'.length))
      if (de < 0 || para < 0) return
      reordenar.mutate({ funilId, etapaIds: arrayMove(ids, de, para) })
    },
  })

  return (
    <div className="relative h-full min-h-0">
      <div ref={ref} className={ESTILO_QUADRO} {...arrastoRolagem}>
        <SortableContext items={etapas.map((e) => idOrdemColuna(e.id))} strategy={horizontalListSortingStrategy}>
          {etapas.map((e) => (
            <Coluna
              key={e.id}
              funilId={funilId}
              etapa={e}
              todas={todas}
              gerencia={gerencia}
              filtros={filtros}
              ordem={ordem}
              arrastando={arrastando}
              recente={recente}
              aoTotal={aoTotal}
              contexto={contexto}
            />
          ))}
        </SortableContext>
        {gerencia ? <NovaColuna funilId={funilId} /> : null}
      </div>

      {/* Degradês e setas só quando há o que rolar para aquele lado. */}
      <div
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-y-0 left-0 w-10 bg-linear-to-r from-fundo to-transparent transition-opacity',
          pontas.esquerda ? 'opacity-100' : 'opacity-0',
        )}
      />
      <div
        aria-hidden
        className={cn(
          'pointer-events-none absolute inset-y-0 right-0 w-10 bg-linear-to-l from-fundo to-transparent transition-opacity',
          pontas.direita ? 'opacity-100' : 'opacity-0',
        )}
      />
      {pontas.esquerda ? <SetaQuadro lado={-1} aoClicar={rolar} /> : null}
      {pontas.direita ? <SetaQuadro lado={1} aoClicar={rolar} /> : null}

      {estado === 'funil-vazio' || estado === 'nada-encontrado' ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
          <div className="pointer-events-auto w-full max-w-sm rounded-lg border border-borda bg-superficie shadow-flutuante">
            {estado === 'funil-vazio' ? (
              <EstadoVazio
                icone={<KanbanSquare />}
                titulo="Nenhum negócio neste funil"
                texto="Entram aqui com a mensagem de um lead novo ou pelo “Novo negócio”."
                className="py-8"
              />
            ) : (
              <EstadoVazio
                icone={<SearchX />}
                titulo="Nenhum negócio encontrado"
                acao={
                  <Button variant="secundaria" tamanho="sm" onClick={aoLimparFiltros}>
                    Limpar filtros
                  </Button>
                }
                className="py-8"
              />
            )}
          </div>
        </div>
      ) : null}

      {arrastando ? <ZonasAcao card={arrastando} zonas={zonas} /> : null}
    </div>
  )
}

function SetaQuadro({ lado, aoClicar }: { lado: -1 | 1; aoClicar: (lado: -1 | 1) => void }) {
  return (
    <button
      type="button"
      aria-label={lado < 0 ? 'Rolar para as etapas anteriores' : 'Rolar para as próximas etapas'}
      onClick={() => aoClicar(lado)}
      className={cn(
        'absolute top-1/2 z-10 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-borda bg-superficie/90 text-texto-2 shadow-lg backdrop-blur-sm transition-colors',
        'hover:bg-superficie hover:text-texto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco',
        lado < 0 ? 'left-2' : 'right-2',
      )}
    >
      {lado < 0 ? <ChevronLeft className="size-5" aria-hidden /> : <ChevronRight className="size-5" aria-hidden />}
    </button>
  )
}

/**
 * Cabeçalho da coluna: bolinha + nome em maiúsculas (até 2 linhas), "+" (novo negócio) e ⋯; embaixo, a soma
 * em R$ à esquerda e "N negócios" à direita. Com `alca`, arrasta a coluna.
 */
export function CabecalhoColuna({
  etapa,
  total,
  soma,
  aoNovo,
  menu,
  alca,
}: {
  etapa: EtapaComCor
  total: number | null
  /** Soma em R$ dos negócios da coluna; `null` carregando ou com erro. */
  soma: number | null
  /** `negocios.editar`: "+" abre "Novo negócio" nesta etapa. */
  aoNovo?: () => void
  menu?: ReactNode
  alca?: { ref: (el: HTMLElement | null) => void; listeners: Record<string, unknown> | undefined }
}) {
  return (
    <header
      ref={alca?.ref}
      {...(alca?.listeners ?? {})}
      data-alca-coluna={alca ? '' : undefined}
      className={cn('shrink-0 px-3 pb-2 pt-2.5', alca && 'cursor-grab touch-manipulation active:cursor-grabbing')}
    >
      <div className="flex min-h-8 items-start gap-2">
        <span aria-hidden className="mt-[9px] size-2.5 shrink-0 rounded-full" style={{ backgroundColor: etapa.corCss }} />
        <h2 className="line-clamp-2 min-w-0 flex-1 break-words pt-1.5 text-[13px] font-semibold uppercase leading-5 tracking-wide" title={etapa.nome}>
          {etapa.nome}
        </h2>
        {aoNovo ? (
          <Button
            variant="fantasma"
            tamanho="icone-sm"
            aria-label={`Novo negócio em ${etapa.nome}`}
            title="Novo negócio"
            {...bloquear}
            onClick={(e) => {
              e.stopPropagation()
              aoNovo()
            }}
            className={cn('shrink-0', !menu && '-mr-1.5')}
          >
            <Plus />
          </Button>
        ) : null}
        {menu}
      </div>
      <div className="flex h-5 items-center justify-between gap-2">
        <span className="min-w-0 truncate text-xs font-semibold tabular-nums text-texto-2" data-testid="soma-coluna">
          {soma === null ? '…' : formatarBRL(soma)}
        </span>
        <span className="shrink-0 text-xs tabular-nums text-texto-3" aria-live="polite">
          {total === null ? (
            <span aria-label="Total carregando">– negócios</span>
          ) : (
            `${total} ${total === 1 ? 'negócio' : 'negócios'}`
          )}
        </span>
      </div>
    </header>
  )
}

const ROTULO_MARCAR: Record<EtapaTipo, { rotulo: string; icone: typeof Trophy }> = {
  ganho: { rotulo: 'Marcar como ganho', icone: Trophy },
  perdido: { rotulo: 'Marcar como perdido', icone: ThumbsDown },
  normal: { rotulo: 'Marcar como normal', icone: Circle },
}

/** Menu ⋯ da coluna (só `funis.gerenciar`). Travas do banco (primeira etapa normal etc.) voltam como 409 em toast. */
export function MenuColuna({ funilId, etapa, todas }: { funilId: string; etapa: EtapaComCor; todas: EtapaComCor[] }) {
  const editar = useEditarEtapa()
  const reordenar = useReordenarEtapas()
  const outras = todas.filter((x) => x.id !== etapa.id)
  const exclusao = useExclusaoEtapa(etapa, outras)
  const [editando, setEditando] = useState(false)
  const indice = todas.findIndex((x) => x.id === etapa.id)
  const primeira = indice === 0

  function mover(lado: -1 | 1) {
    const ids = todas.map((x) => x.id)
    const alvo = indice + lado
    if (indice < 0 || alvo < 0 || alvo >= ids.length) return
    reordenar.mutate({ funilId, etapaIds: arrayMove(ids, indice, alvo) })
  }

  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <Button
            variant="fantasma"
            tamanho="icone-sm"
            aria-label={`Ações da coluna ${etapa.nome}`}
            {...bloquear}
            className="-mr-1.5 shrink-0 data-[state=open]:bg-hover"
          >
            <MoreHorizontal />
          </Button>
        </MenuTrigger>
        <MenuContent {...bloquear} className="w-56">
          <MenuItem onSelect={() => setEditando(true)}>
            <Pencil /> Editar
          </MenuItem>
          <MenuItem disabled={indice <= 0} onSelect={() => mover(-1)}>
            <ArrowLeft /> Mover para a esquerda
          </MenuItem>
          <MenuItem disabled={indice < 0 || indice >= todas.length - 1} onSelect={() => mover(1)}>
            <ArrowRight /> Mover para a direita
          </MenuItem>
          <MenuSeparator />
          {(['ganho', 'perdido', 'normal'] as const).map((tipo) => {
            const { rotulo, icone: Icone } = ROTULO_MARCAR[tipo]
            const atual = etapa.tipo === tipo
            // A primeira etapa recebe os negócios novos e precisa ser Normal.
            const travada = primeira && tipo !== 'normal'
            return (
              <MenuItem
                key={tipo}
                disabled={atual || travada}
                title={travada ? 'A primeira etapa precisa ser Normal' : undefined}
                onSelect={() => editar.mutate({ id: etapa.id, tipo })}
              >
                <Icone /> <span className="flex-1">{rotulo}</span>
                {atual ? <Check className="text-primaria-traco!" aria-label="Atual" /> : null}
              </MenuItem>
            )
          })}
          <MenuSeparator />
          <MenuItem destrutivo disabled={outras.length === 0 || exclusao.verificando} onSelect={exclusao.pedir}>
            <Trash2 /> Excluir
          </MenuItem>
        </MenuContent>
      </Menu>
      {/* Os dialogs saem num portal, mas os eventos sobem pela árvore do React até o cabeçalho arrastável. */}
      <span {...bloquear} className="contents">
        <EditarColunaDialog etapa={etapa} aberto={editando} aoMudar={setEditando} />
        {exclusao.dialogo}
      </span>
    </>
  )
}

function EditarColunaDialog({ etapa, aberto, aoMudar }: { etapa: EtapaComCor; aberto: boolean; aoMudar: (v: boolean) => void }) {
  return (
    <Dialog open={aberto} onOpenChange={aoMudar}>
      {aberto ? <EditarColunaForm etapa={etapa} aoMudar={aoMudar} /> : null}
    </Dialog>
  )
}

function EditarColunaForm({ etapa, aoMudar }: { etapa: EtapaComCor; aoMudar: (v: boolean) => void }) {
  const editar = useEditarEtapa()
  const [nome, setNome] = useState(etapa.nome)
  const [cor, setCor] = useState<CorEtapa | null>(ehCorEtapa(etapa.cor) ? etapa.cor : null)
  const limpo = nome.trim()

  return (
    <DialogContent titulo="Editar coluna" largura="sm">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (!limpo) return
          const corpo: { id: string; nome?: string; cor?: CorEtapa } = { id: etapa.id }
          if (limpo !== etapa.nome) corpo.nome = limpo
          if (cor && cor !== etapa.cor) corpo.cor = cor
          if (!corpo.nome && !corpo.cor) return aoMudar(false)
          editar.mutate(corpo, { onSuccess: () => aoMudar(false) })
        }}
      >
        <Campo rotulo="Nome" htmlFor="coluna-nome">
          <Input id="coluna-nome" autoFocus required maxLength={60} value={nome} onChange={(e) => setNome(e.target.value)} />
        </Campo>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-[13px] font-medium">Cor</legend>
          <PaletaEtapa valor={cor} aoMudar={setCor} />
        </fieldset>
        <DialogRodape>
          <Button variant="secundaria" onClick={() => aoMudar(false)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!limpo} carregando={editar.isPending}>
            Salvar
          </Button>
        </DialogRodape>
      </form>
    </DialogContent>
  )
}

/** As 12 cores da paleta de etapas, como rádios redondos. */
export function PaletaEtapa({ valor, aoMudar }: { valor: CorEtapa | null; aoMudar: (c: CorEtapa) => void }) {
  return (
    <div role="radiogroup" aria-label="Cor da coluna" className="grid grid-cols-6 gap-2">
      {PALETA_ETAPA.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={valor === c}
          aria-label={ROTULO_COR_ETAPA[c]}
          title={ROTULO_COR_ETAPA[c]}
          onClick={() => aoMudar(c)}
          className={cn(
            'inline-flex size-8 items-center justify-center justify-self-center rounded-full text-sobre-primaria transition-shadow pointer-coarse:size-11',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco',
            valor === c && 'ring-2 ring-texto ring-offset-2 ring-offset-superficie',
          )}
          style={{ backgroundColor: tokenCorEtapa(c) } satisfies CSSProperties}
        >
          {valor === c ? <Check className="size-4" strokeWidth={2.5} aria-hidden /> : null}
        </button>
      ))}
    </div>
  )
}

/** "+ Nova coluna" no fim do quadro: vira campo; Enter cria, Esc cancela. */
export function NovaColuna({ funilId }: { funilId: string }) {
  const criar = useCriarEtapa()
  const [editando, setEditando] = useState(false)
  const [nome, setNome] = useState('')
  const campo = useRef<HTMLInputElement>(null)

  function cancelar() {
    setEditando(false)
    setNome('')
  }

  function salvar() {
    const limpo = nome.trim()
    if (!limpo || criar.isPending) return
    criar.mutate({ funilId, nome: limpo, tipo: 'normal' }, { onSuccess: cancelar })
  }

  return (
    <div className={LARGURA_COLUNA}>
      {editando ? (
        <div className="rounded-lg border border-borda bg-superficie p-2 shadow-ui">
          <Input
            ref={campo}
            autoFocus
            aria-label="Nome da nova coluna"
            placeholder="Nome da coluna"
            maxLength={60}
            value={nome}
            disabled={criar.isPending}
            onChange={(e) => setNome(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                salvar()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                cancelar()
              }
            }}
            onBlur={() => {
              if (!nome.trim() && !criar.isPending) cancelar()
            }}
          />
          <p className="mt-1.5 px-1 text-xs text-texto-3">Enter cria · Esc cancela</p>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setEditando(true)}
          className={cn(
            'flex h-11 w-full items-center justify-center gap-1.5 rounded-lg bg-selecionado/60 text-sm font-medium text-texto-2 transition-colors',
            'hover:bg-selecionado hover:text-texto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco',
          )}
        >
          <Plus className="size-4" aria-hidden /> Nova coluna
        </button>
      )}
    </div>
  )
}

function Coluna({
  funilId,
  etapa,
  todas,
  gerencia,
  filtros,
  ordem,
  arrastando,
  recente,
  aoTotal,
  contexto,
}: {
  funilId: string
  etapa: EtapaComCor
  todas: EtapaComCor[]
  gerencia: boolean
  filtros: FiltrosQuadro
  ordem: OrdemColuna
  arrastando: CardNegocio | null
  recente: string | null
  aoTotal: (etapaId: string, total: number | null) => void
  contexto: ContextoCards
}) {
  const consulta = useColuna(etapa.id, filtros, ordem, usePode('mensagens.ver'))
  const somaConsulta = useSomaColuna(etapa.id, filtros)
  const soma = somaConsulta.isError ? null : (somaConsulta.data ?? null)
  const { setNodeRef: refAlvo, isOver } = useDroppable({ id: idColuna(etapa.id) })
  const ordenavel = useSortable({ id: idOrdemColuna(etapa.id), data: { tipo: TIPO_COLUNA }, disabled: !gerencia })
  const cards = useMemo(() => deduplicarPorId(consulta.data?.pages.flatMap((p) => p.itens) ?? []), [consulta.data])
  const fotos = useFotosLeads(cards.map((c) => c.lead.foto_path))
  const total = totalDaColuna(consulta.data)
  const confirmado = consulta.isPlaceholderData || consulta.isError ? null : total
  const outraColuna = Boolean(arrastando && arrastando.etapa_id !== etapa.id)
  const destino = isOver && outraColuna
  const estilos = estilosDaEtapa(etapa.corCss)
  const restantes = total !== null ? Math.max(0, total - cards.length) : null

  useEffect(() => {
    aoTotal(etapa.id, confirmado)
  }, [aoTotal, etapa.id, confirmado])

  return (
    <section
      ref={(el) => {
        refAlvo(el)
        ordenavel.setNodeRef(el)
      }}
      aria-label={etapa.nome}
      className={cn(
        ESTILO_COLUNA,
        'transition-[border-color,box-shadow]',
        destino && 'border-dashed',
        ordenavel.isDragging && 'z-10 opacity-80 shadow-flutuante',
      )}
      style={{
        ...(destino ? estilos.destino : undefined),
        borderTopColor: etapa.corCss,
        borderTopStyle: 'solid',
        transform: CSS.Translate.toString(ordenavel.transform),
        transition: ordenavel.transition,
      }}
    >
      <CabecalhoColuna
        etapa={etapa}
        total={total}
        soma={soma}
        aoNovo={contexto.aoNovoNegocio ? () => contexto.aoNovoNegocio?.(etapa.id) : undefined}
        menu={gerencia ? <MenuColuna funilId={funilId} etapa={etapa} todas={todas} /> : undefined}
        alca={gerencia ? { ref: ordenavel.setActivatorNodeRef, listeners: ordenavel.listeners } : undefined}
      />
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
        {consulta.isPending ? (
          <CardsEsqueleto />
        ) : consulta.isError ? (
          <EstadoErro texto="Não foi possível carregar." aoTentar={() => void consulta.refetch()} className="px-2 py-6" />
        ) : cards.length === 0 ? (
          outraColuna ? (
            <div
              className="flex flex-col items-center gap-1.5 rounded-lg border-2 border-dashed py-8 text-xs font-medium"
              style={{ borderColor: etapa.corCss, color: estilos.contagem.color }}
            >
              <span aria-hidden className="text-base leading-none">
                ↓
              </span>
              Soltar aqui
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 py-8 text-xs text-texto-3">
              <span
                aria-hidden
                className="inline-flex size-7 items-center justify-center rounded-lg border border-dashed border-borda-forte text-base leading-none"
              >
                ·
              </span>
              Sem negócios
            </div>
          )
        ) : (
          <>
            {cards.map((c) => (
              <CardFunil
                key={c.id}
                card={c}
                tipoEtapa={etapa.tipo}
                membros={contexto.membros}
                tags={contexto.tags}
                fotoUrl={c.lead.foto_path ? (fotos.get(c.lead.foto_path) ?? null) : null}
                agora={contexto.agora}
                recente={recente === c.id}
                acoes={contexto.acoes}
              />
            ))}
            {consulta.hasNextPage ? (
              <Button
                variant="fantasma"
                tamanho="sm"
                className="w-full shrink-0 border border-dashed border-borda-forte hover:bg-superficie-2"
                carregando={consulta.isFetchingNextPage}
                onClick={() => void consulta.fetchNextPage()}
              >
                {restantes ? `Carregar mais (${restantes} restantes)` : 'Carregar mais'}
              </Button>
            ) : null}
          </>
        )}
      </div>
    </section>
  )
}

const ESTILO_ZONA: Record<Acao, { base: string; sobre: string; icone: typeof Trophy; rotulo: string; sem: string }> = {
  ganho: {
    base: 'border-sucesso-borda bg-sucesso-suave text-sucesso-texto',
    sobre: 'border-solid border-sucesso ring-2 ring-sucesso/30',
    icone: Trophy,
    rotulo: 'Ganho',
    sem: 'Este funil não tem etapa de ganho',
  },
  perdido: {
    base: 'border-perigo-borda bg-perigo-suave text-perigo-texto',
    sobre: 'border-solid border-perigo-traco ring-2 ring-perigo/30',
    icone: ThumbsDown,
    rotulo: 'Perdido',
    sem: 'Este funil não tem etapa de perda',
  },
}

function ZonasAcao({ card, zonas }: { card: CardNegocio; zonas: Record<Acao, Etapa | null> }) {
  return (
    <div className="absolute inset-x-4 bottom-2 z-20 flex gap-2 rounded-lg bg-fundo/95 p-2 shadow-lg">
      {(['ganho', 'perdido'] as const).map((acao) => (
        <Zona key={acao} acao={acao} etapa={zonas[acao]} habilitada={zonaHabilitada(zonas[acao], card)} />
      ))}
    </div>
  )
}

function Zona({ acao, etapa, habilitada }: { acao: Acao; etapa: Etapa | null; habilitada: boolean }) {
  const { setNodeRef, isOver } = useDroppable({ id: idZona(acao), disabled: !habilitada })
  const e = ESTILO_ZONA[acao]
  const Icone = e.icone
  const conteudo = (
    <div
      ref={setNodeRef}
      aria-disabled={!habilitada || undefined}
      data-zona={acao}
      className={cn(
        'flex h-14 min-w-0 flex-1 items-center justify-center gap-2 rounded-lg border-2 border-dashed px-3 text-[13px] font-semibold transition-all',
        e.base,
        habilitada && isOver && e.sobre,
        !habilitada && 'opacity-50',
      )}
    >
      <Icone className="size-4 shrink-0" aria-hidden />
      <span className="truncate">
        {etapa ? (habilitada ? `${e.rotulo} · ${etapa.nome}` : `Já está em ${etapa.nome}`) : e.sem}
      </span>
    </div>
  )
  return etapa ? conteudo : <Dica texto={e.sem} lado="top">{conteudo}</Dica>
}

function CardsEsqueleto() {
  return (
    <>
      {[0, 1, 2].map((i) => (
        <div key={i} aria-hidden className="flex shrink-0 flex-col gap-3 rounded-lg border border-borda bg-superficie p-4 shadow-card-funil">
          <div className="flex items-center gap-2.5">
            <Skeleton className="size-8 rounded-full" />
            <div className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-24" />
            </div>
          </div>
          <div className="flex flex-col gap-2.5">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-3.5 w-20" />
            <Skeleton className="h-3.5 w-36" />
          </div>
          <div className="flex items-center justify-between border-t border-borda pt-3">
            <Skeleton className="h-5 w-16 rounded-[5px]" />
            <Skeleton className="size-5 rounded-ui" />
          </div>
        </div>
      ))}
    </>
  )
}

/** Quadro no formato final enquanto os funis carregam. */
export function QuadroEsqueleto({ colunas = 4 }: { colunas?: number }) {
  return (
    <div className={ESTILO_QUADRO} role="status" aria-label="Carregando funil">
      {Array.from({ length: colunas }, (_, i) => (
        <div key={i} className={ESTILO_COLUNA} style={{ borderTopColor: 'var(--color-esqueleto)' }}>
          <div className="px-3 pb-2 pt-3">
            <div className="flex items-center gap-2">
              <Skeleton className="size-2.5 rounded-full" />
              <Skeleton className="h-4 w-28" />
            </div>
            <div className="mt-2 flex justify-end">
              <Skeleton className="h-3 w-14" />
            </div>
          </div>
          <div className="flex flex-col gap-2 px-2 pb-2">
            <CardsEsqueleto />
          </div>
        </div>
      ))}
    </div>
  )
}
