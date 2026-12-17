import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath, type EdgeProps } from '@xyflow/react'
import { X } from 'lucide-react'
import type { ArestaFlow } from '../grafo-flow'
import { useCanvas } from './contexto'

/** Ligação em degraus com seta; selecionada, ganha um botão para remover. */
export function ArestaFluxo({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  selected,
}: EdgeProps<ArestaFlow>) {
  const { removerAresta } = useCanvas()
  const [caminho, x, y] = getSmoothStepPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    borderRadius: 10,
  })
  return (
    <>
      <BaseEdge id={id} path={caminho} markerEnd={markerEnd} interactionWidth={18} />
      {selected ? (
        <EdgeLabelRenderer>
          <button
            type="button"
            onClick={() => removerAresta(id)}
            aria-label="Remover ligação"
            title="Remover ligação"
            style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
            className="nodrag nopan pointer-events-auto absolute inline-flex size-8 items-center justify-center rounded-full border border-borda bg-superficie text-texto-2 shadow-flutuante hover:border-perigo-borda hover:bg-perigo-suave hover:text-perigo-traco focus-visible:outline-2 focus-visible:outline-foco"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </EdgeLabelRenderer>
      ) : null}
    </>
  )
}
