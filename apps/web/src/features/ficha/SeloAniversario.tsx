import { cn } from '@/lib/utils'
import { aniversarioHoje } from './aniversario'

/** 🎂 ao lado do nome no dia do aniversário (data de São Paulo; 29/02 conta em 28/02 nos anos não bissextos). */
export function SeloAniversario({
  dia,
  mes,
  agora,
  className,
}: {
  dia: number | null | undefined
  mes: number | null | undefined
  agora?: Date
  className?: string
}) {
  if (!aniversarioHoje(dia, mes, agora)) return null
  return (
    <span role="img" aria-label="Aniversário hoje" title="Aniversário hoje" className={cn('shrink-0 leading-none', className)}>
      🎂
    </span>
  )
}
