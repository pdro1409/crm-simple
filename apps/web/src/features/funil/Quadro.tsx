import { memo, useState } from 'react'
import { useNavigate } from 'react-router'
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { EstadoErro } from '@/components/estado'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { formatarTelefone, nomeOuTelefone, tempoRelativo } from '@/lib/formato'
import type { Etapa, Tag } from '@/lib/tipos'
import { cn, deduplicarPorId } from '@/lib/utils'
import { ListaTags } from '../tags/componentes'
import { useMapaTags } from '../tags/hooks'
import { conversaMaisRecente, totalDaColuna, useColuna, useMoverCard, type CardLead } from './hooks-quadro'

export function Quadro({ etapas, tagId }: { etapas: Etapa[]; tagId: string | null }) {
  const mover = useMoverCard(tagId)
  const [arrastando, setArrastando] = useState<CardLead | null>(null)
  const sensores = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor),
  )

  function aoComecar(e: DragStartEvent) {
    setArrastando((e.active.data.current as { card: CardLead } | undefined)?.card ?? null)
  }

  function aoSoltar(e: DragEndEvent) {
    setArrastando(null)
    const card = (e.active.data.current as { card: CardLead } | undefined)?.card
    const para = e.over?.id
    if (!card || typeof para !== 'string' || para === card.etapa_id) return
    mover.mutate({ leadId: card.id, de: card.etapa_id, para })
  }

  return (
    <DndContext sensors={sensores} onDragStart={aoComecar} onDragEnd={aoSoltar} onDragCancel={() => setArrastando(null)}>
      <div className="flex h-full min-h-0 gap-3 overflow-x-auto p-4">
        {etapas.map((e) => (
          <Coluna key={e.id} etapa={e} tagId={tagId} />
        ))}
      </div>
      <DragOverlay dropAnimation={null}>{arrastando ? <CardVisual card={arrastando} flutuando /> : null}</DragOverlay>
    </DndContext>
  )
}

const MARCA_TIPO = { ganho: 'bg-etapa-ganho', perdido: 'bg-etapa-perdido' } as const

function Coluna({ etapa, tagId }: { etapa: Etapa; tagId: string | null }) {
  const consulta = useColuna(etapa.id, tagId)
  const { setNodeRef, isOver } = useDroppable({ id: etapa.id })
  const cards = deduplicarPorId(consulta.data?.pages.flatMap((p) => p.itens) ?? [])
  const total = totalDaColuna(consulta.data)

  return (
    <section
      aria-label={etapa.nome}
      className={cn(
        'flex h-full w-72 shrink-0 flex-col rounded-ui border border-borda bg-superficie-2',
        isOver && 'border-primaria bg-primaria-suave/50',
      )}
    >
      <header className="flex h-11 items-center gap-2 border-b border-borda px-3">
        {etapa.tipo !== 'normal' ? (
          <span aria-label={etapa.tipo === 'ganho' ? 'Etapa de ganho' : 'Etapa de perda'} className={cn('size-2 rounded-full', MARCA_TIPO[etapa.tipo])} />
        ) : null}
        <h2 className="flex-1 truncate font-semibold">{etapa.nome}</h2>
        <span className="rounded-full bg-hover px-1.5 text-xs font-medium tabular-nums text-texto-2">{total ?? '–'}</span>
      </header>
      <div ref={setNodeRef} className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2">
        {consulta.isPending ? (
          [0, 1, 2].map((i) => <Skeleton key={i} className="h-20 shrink-0 bg-zinc-200/60" />)
        ) : consulta.isError ? (
          <EstadoErro texto="Erro ao carregar." aoTentar={() => void consulta.refetch()} className="py-4" />
        ) : cards.length === 0 ? (
          <p className="py-6 text-center text-xs text-texto-3">Vazio</p>
        ) : (
          <>
            {cards.map((c) => (
              <CardArrastavel key={c.id} card={c} />
            ))}
            {consulta.hasNextPage ? (
              <Button
                variant="fantasma"
                tamanho="sm"
                className="shrink-0"
                disabled={consulta.isFetchingNextPage}
                onClick={() => void consulta.fetchNextPage()}
              >
                {consulta.isFetchingNextPage ? <Spinner /> : null}
                Carregar mais
              </Button>
            ) : null}
          </>
        )}
      </div>
    </section>
  )
}

const CardArrastavel = memo(function CardArrastavel({ card }: { card: CardLead }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: card.id, data: { card } })
  return (
    <div ref={setNodeRef} {...attributes} {...listeners} className={cn('shrink-0 touch-none', isDragging && 'opacity-40')}>
      <CardVisual card={card} />
    </div>
  )
})

function CardVisual({ card, flutuando }: { card: CardLead; flutuando?: boolean }) {
  const navigate = useNavigate()
  const mapaTags = useMapaTags()
  const conversa = conversaMaisRecente(card)
  const tags = card.lead_tags.map((t) => mapaTags.get(t.tag_id)).filter((t): t is Tag => Boolean(t))
  const nome = nomeOuTelefone(card.nome, card.telefone)

  return (
    <article
      onClick={() => conversa && navigate(`/mensagens/${conversa.id}`)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && conversa) navigate(`/mensagens/${conversa.id}`)
      }}
      className={cn(
        'cursor-pointer rounded-ui border border-borda bg-superficie p-2.5 shadow-ui hover:border-borda-forte',
        flutuando && 'rotate-1 cursor-grabbing shadow-flutuante',
      )}
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="truncate font-medium">{nome}</h3>
        <span className="shrink-0 text-[11px] tabular-nums text-texto-3">
          {tempoRelativo(conversa?.ultima_mensagem_em ?? card.ultima_mensagem_em)}
        </span>
      </div>
      {card.nome ? <p className="text-xs tabular-nums text-texto-3">{formatarTelefone(card.telefone)}</p> : null}
      {conversa?.ultima_mensagem_previa ? (
        <p className="mt-1 line-clamp-2 text-[13px] text-texto-2">{conversa.ultima_mensagem_previa}</p>
      ) : null}
      {tags.length > 0 ? (
        <div className="mt-2">
          <ListaTags tags={tags} max={3} />
        </div>
      ) : null}
    </article>
  )
}
