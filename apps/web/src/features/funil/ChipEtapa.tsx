import { cn } from '@/lib/utils'
import { corEscura, corTransparente } from './cores-etapa'
import type { EtapaVisual } from './etapas-visuais'

/** Chip com a bolinha e o nome da etapa, no fundo suave da cor dela (texto escurecido para contraste). */
export function ChipEtapa({ etapa, className }: { etapa: EtapaVisual; className?: string }) {
  return (
    <span
      className={cn('inline-flex h-5 min-w-0 max-w-36 items-center gap-1 rounded-full px-2 text-[11px] font-medium', className)}
      style={{ backgroundColor: corTransparente(etapa.cor, 13), color: corEscura(etapa.cor) }}
      title={`Etapa: ${etapa.nome}`}
      data-testid="chip-etapa"
    >
      <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: etapa.cor }} />
      <span className="truncate">{etapa.nome}</span>
    </span>
  )
}
