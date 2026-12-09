import type { Etapa } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { corDaEtapa, corEscura, corTransparente } from './cores-etapa'

/** Nome da etapa numa pílula na cor dela (fundo suave, bolinha e texto escurecido para AA). */
export function PilulaEtapa({ etapa, className }: { etapa: Pick<Etapa, 'nome' | 'cor' | 'tipo'>; className?: string }) {
  const cor = corDaEtapa(etapa.cor, etapa.tipo)
  return (
    <span
      title={etapa.nome}
      className={cn('inline-flex h-6 max-w-full items-center gap-1.5 rounded-full px-2.5 text-xs font-medium', className)}
      style={{ backgroundColor: corTransparente(cor, 12), color: corEscura(cor) }}
    >
      <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: cor }} />
      <span className="truncate">{etapa.nome}</span>
    </span>
  )
}
