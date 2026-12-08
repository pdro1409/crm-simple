import { iniciais } from '@/lib/formato'
import { cn } from '@/lib/utils'

export function Avatar({ nome, className }: { nome: string | null | undefined; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex size-9 shrink-0 select-none items-center justify-center rounded-full bg-zinc-200 text-xs font-semibold text-zinc-700',
        className,
      )}
    >
      {iniciais(nome)}
    </span>
  )
}
