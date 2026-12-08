import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

export function Spinner({ className, rotulo }: { className?: string; rotulo?: string }) {
  return (
    <Loader2
      aria-hidden={rotulo ? undefined : true}
      aria-label={rotulo}
      role={rotulo ? 'status' : undefined}
      className={cn('size-4 animate-spin text-texto-3', className)}
    />
  )
}
