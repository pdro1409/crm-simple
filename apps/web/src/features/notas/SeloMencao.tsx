import { cn } from '@/lib/utils'

/** "@" em pílula: menção não lida nesta conversa (para o item da lista). */
export function SeloMencao({ className }: { className?: string }) {
  return (
    <span
      role="img"
      aria-label="Você foi mencionado"
      title="Você foi mencionado"
      className={cn(
        'inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full border border-nota-borda bg-nota px-1 text-[11px] font-bold leading-none text-nota-texto',
        className,
      )}
    >
      <span aria-hidden>@</span>
    </span>
  )
}
