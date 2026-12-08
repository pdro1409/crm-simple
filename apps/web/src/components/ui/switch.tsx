import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

/** Interruptor liga/desliga (`role="switch"`). O nome acessível vem de `aria-label` ou `aria-labelledby`. */
export function Interruptor({
  ligado,
  aoMudar,
  className,
  ...props
}: Omit<ComponentProps<'button'>, 'onChange'> & { ligado: boolean; aoMudar: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={ligado}
      onClick={() => aoMudar(!ligado)}
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco disabled:opacity-50 pointer-coarse:h-6 pointer-coarse:w-11',
        ligado ? 'bg-primaria' : 'bg-borda-forte',
        className,
      )}
      {...props}
    >
      <span
        aria-hidden
        className={cn(
          'absolute top-0.5 size-4 rounded-full bg-superficie shadow-ui pointer-coarse:size-5',
          ligado ? 'left-[18px] pointer-coarse:left-[22px]' : 'left-0.5',
        )}
      />
    </button>
  )
}
