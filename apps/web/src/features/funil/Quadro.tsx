import { useEffect, useMemo } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { Check, ChevronLeft, ChevronRight, KanbanSquare, MoreHorizontal, SearchX, ThumbsDown, Trophy } from 'lucide-react'
import { EstadoErro, EstadoVazio } from '@/components/estado'
import { Button } from '@/components/ui/button'
import { Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { Dica } from '@/components/ui/tooltip'
import { useFotosLeads } from '@/lib/fotos-leads'
import type { Etapa, Membro, Tag } from '@/lib/tipos'
import { cn, deduplicarPorId } from '@/lib/utils'
import { CardFunil, type AcoesCard } from './CardFunil'
import { estilosDaEtapa } from './cores-etapa'
import { idColuna, idZona, zonaHabilitada, type Acao } from './destinos'
import type { FiltrosQuadro } from './filtros-funil'
import { usePode } from '../auth/sessao'
import { totalDaColuna, useColuna, type CardLead, type EstadoQuadro, type OrdemColuna } from './hooks-quadro'
import { useArrastoParaRolar, useRolagemHorizontal } from './rolagem'

export type EtapaComCor = Etapa & { cor: string }

const ESTILO_COLUNA =
  'flex h-full w-[288px] shrink-0 flex-col overflow-hidden rounded-[5px] border bg-superficie-2/80 shadow-ui lg:w-[300px]'
const ESTILO_QUADRO =
  'flex h-full min-h-0 gap-3 overflow-x-auto overscroll-x-contain px-3 pb-3 pt-3 [scrollbar-width:none] lg:gap-4 lg:px-4 [&::-webkit-scrollbar]:hidden'

export type ContextoCards = {
  membros: Map<string, Membro>
  tags: Map<string, Tag>
  nomeConexao: (id: string | null) => string | undefined
  agora: Date
  acoes: AcoesCard
}

export function Quadro({
  etapas,
  filtros,
  estado,
  arrastando,
  recente,
  ordens,
  aoOrdem,
  aoTotal,
  aoLimparFiltros,
  contexto,
  zonas,
}: {
  etapas: EtapaComCor[]
  filtros: FiltrosQuadro
  estado: EstadoQuadro
  arrastando: CardLead | null
  recente: string | null
  ordens: Record<string, OrdemColuna>
  aoOrdem: (etapaId: string, ordem: OrdemColuna) => void
  aoTotal: (etapaId: string, total: number | null) => void
  aoLimparFiltros: () => void
  contexto: ContextoCards
  zonas: Record<Acao, Etapa | null>
}) {
  const { ref, pontas, rolar } = useRolagemHorizontal<HTMLDivElement>()
  const arrastoRolagem = useArrastoParaRolar(ref)

  return (
    <div className="relative h-full min-h-0">
      <div ref={ref} className={ESTILO_QUADRO} {...arrastoRolagem}>
        {etapas.map((e) => (
          <Coluna
            key={e.id}
            etapa={e}
            filtros={filtros}
            ordem={ordens[e.id] ?? 'recentes'}
            aoOrdem={aoOrdem}
            arrastando={arrastando}
            recente={recente}
            aoTotal={aoTotal}
            contexto={contexto}
          />
        ))}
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
          <div className="pointer-events-auto w-full max-w-sm rounded-[5px] border border-borda bg-superficie shadow-flutuante">
            {estado === 'funil-vazio' ? (
              <EstadoVazio
                icone={<KanbanSquare />}
                titulo="Nenhum lead neste funil ainda"
                texto="Leads entram aqui quando mandam mensagem para uma conexão ligada a este funil."
                className="py-8"
              />
            ) : (
              <EstadoVazio
                icone={<SearchX />}
                titulo="Nenhum lead encontrado"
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

const ROTULO_ORDEM: Record<OrdemColuna, string> = {
  antigos: 'Mais antigos primeiro',
  recentes: 'Mais recentes primeiro',
}

function CabecalhoColuna({
  etapa,
  total,
  ordem,
  aoOrdem,
}: {
  etapa: EtapaComCor
  total: number | null
  ordem: OrdemColuna
  aoOrdem: (etapaId: string, ordem: OrdemColuna) => void
}) {
  const estilos = estilosDaEtapa(etapa.cor)
  return (
    <header className="flex shrink-0 items-center gap-2.5 border-b border-borda bg-superficie/90 px-3.5 py-3 backdrop-blur-sm">
      <span aria-hidden className="size-2 shrink-0 rounded-full" style={estilos.bolinha} />
      <h2 className="min-w-0 flex-1 truncate text-[13px] font-semibold" title={etapa.nome}>
        {etapa.nome}
      </h2>
      <span
        aria-label={total === null ? 'Total carregando' : `${total} ${total === 1 ? 'lead' : 'leads'}`}
        className="inline-flex h-5 min-w-[22px] shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums"
        style={estilos.contagem}
      >
        {total ?? '–'}
      </span>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="fantasma" tamanho="icone-sm" aria-label={`Opções da etapa ${etapa.nome}`} className="-mr-1.5 size-7">
            <MoreHorizontal />
          </Button>
        </MenuTrigger>
        <MenuContent>
          <MenuLabel className="text-xs font-medium text-texto-3">Ordenar por último contato</MenuLabel>
          {(['antigos', 'recentes'] as const).map((o) => (
            <MenuItem key={o} onSelect={() => aoOrdem(etapa.id, o)}>
              <Check className={cn(ordem !== o && 'invisible')} />
              {ROTULO_ORDEM[o]}
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
    </header>
  )
}

function Coluna({
  etapa,
  filtros,
  ordem,
  aoOrdem,
  arrastando,
  recente,
  aoTotal,
  contexto,
}: {
  etapa: EtapaComCor
  filtros: FiltrosQuadro
  ordem: OrdemColuna
  aoOrdem: (etapaId: string, ordem: OrdemColuna) => void
  arrastando: CardLead | null
  recente: string | null
  aoTotal: (etapaId: string, total: number | null) => void
  contexto: ContextoCards
}) {
  const consulta = useColuna(etapa.id, filtros, ordem, usePode('mensagens.ver'))
  const { setNodeRef, isOver } = useDroppable({ id: idColuna(etapa.id) })
  const cards = useMemo(() => deduplicarPorId(consulta.data?.pages.flatMap((p) => p.itens) ?? []), [consulta.data])
  const fotos = useFotosLeads(cards.map((c) => c.foto_path))
  const total = totalDaColuna(consulta.data)
  const confirmado = consulta.isPlaceholderData || consulta.isError ? null : total
  const outraColuna = Boolean(arrastando && arrastando.etapa_id !== etapa.id)
  const destino = isOver && outraColuna
  const estilos = estilosDaEtapa(etapa.cor)
  const restantes = total !== null ? Math.max(0, total - cards.length) : null

  useEffect(() => {
    aoTotal(etapa.id, confirmado)
  }, [aoTotal, etapa.id, confirmado])

  return (
    <section
      ref={setNodeRef}
      aria-label={etapa.nome}
      className={cn(ESTILO_COLUNA, 'transition-[border-color,box-shadow]', destino ? 'border-2 border-dashed' : 'border-borda')}
      style={destino ? estilos.destino : undefined}
    >
      <CabecalhoColuna etapa={etapa} total={total} ordem={ordem} aoOrdem={aoOrdem} />
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2">
        {consulta.isPending ? (
          <CardsEsqueleto />
        ) : consulta.isError ? (
          <EstadoErro texto="Não foi possível carregar." aoTentar={() => void consulta.refetch()} className="px-2 py-6" />
        ) : cards.length === 0 ? (
          outraColuna ? (
            <div
              className="flex flex-col items-center gap-1.5 rounded-[5px] border-2 border-dashed py-8 text-xs font-medium"
              style={{ borderColor: etapa.cor, color: estilos.contagem.color }}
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
                className="inline-flex size-7 items-center justify-center rounded-[5px] border border-dashed border-borda-forte text-base leading-none"
              >
                ·
              </span>
              Sem leads
            </div>
          )
        ) : (
          <>
            {cards.map((c) => (
              <CardFunil
                key={c.id}
                card={c}
                cor={etapa.cor}
                membros={contexto.membros}
                tags={contexto.tags}
                nomeConexao={contexto.nomeConexao}
                fotoUrl={c.foto_path ? (fotos.get(c.foto_path) ?? null) : null}
                agora={contexto.agora}
                recente={recente === c.id}
                acoes={contexto.acoes}
              />
            ))}
            {consulta.hasNextPage ? (
              <Button
                variant="fantasma"
                tamanho="sm"
                className="w-full shrink-0 border border-dashed border-borda-forte hover:bg-superficie"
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
    sobre: 'border-solid border-perigo ring-2 ring-perigo/30',
    icone: ThumbsDown,
    rotulo: 'Perdido',
    sem: 'Este funil não tem etapa de perda',
  },
}

function ZonasAcao({ card, zonas }: { card: CardLead; zonas: Record<Acao, Etapa | null> }) {
  return (
    <div className="absolute inset-x-4 bottom-2 z-20 flex gap-2 rounded-[5px] bg-fundo/95 p-2 shadow-lg">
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
        'flex h-14 min-w-0 flex-1 items-center justify-center gap-2 rounded-[5px] border-2 border-dashed px-3 text-[13px] font-semibold transition-all',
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
        <div
          key={i}
          aria-hidden
          className="relative shrink-0 overflow-hidden rounded-[5px] border border-borda bg-superficie pb-2.5 pl-4 pr-3 pt-3 shadow-card-funil"
        >
          <span className="absolute inset-y-0 left-0 w-1 bg-esqueleto" />
          <div className="flex items-center gap-2.5">
            <Skeleton className="size-[34px] rounded-[10px]" />
            <div className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="h-3 w-24" />
            </div>
          </div>
          <Skeleton className="mt-2.5 h-3 w-full" />
          <div className="mt-2.5 flex gap-1">
            <Skeleton className="h-5 w-14 rounded-[5px]" />
            <Skeleton className="h-5 w-10 rounded-[5px]" />
          </div>
          <div className="mt-2.5 flex items-center justify-between border-t border-borda pt-2">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="size-7 rounded-[5px]" />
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
        <div key={i} className={cn(ESTILO_COLUNA, 'border-borda')}>
          <div className="flex items-center gap-2.5 border-b border-borda bg-superficie/90 px-3.5 py-3">
            <Skeleton className="size-2 rounded-full" />
            <Skeleton className="h-4 w-28" />
            <Skeleton className="ml-auto h-5 w-6 rounded-full" />
          </div>
          <div className="flex flex-col gap-2 p-2">
            <CardsEsqueleto />
          </div>
        </div>
      ))}
    </div>
  )
}
