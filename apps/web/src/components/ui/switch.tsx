import { Switch as S } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

/**
 * Interruptor liga/desliga (`role="switch"`). O nome acessível vem de `aria-label` ou `aria-labelledby`.
 * No toque, o botão tem 44 × 44 px de área (padding invisível) e o trilho visível continua com 24 px.
 */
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
        'relative inline-flex h-5 w-9 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco disabled:opacity-50 pointer-coarse:size-11',
        className,
      )}
      {...props}
    >
      <span
        aria-hidden
        className={cn(
          'relative h-5 w-9 shrink-0 rounded-full transition-colors pointer-coarse:h-6 pointer-coarse:w-11',
          ligado ? 'bg-primaria' : 'bg-borda-forte',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 size-4 rounded-full bg-superficie shadow-ui pointer-coarse:size-5',
            ligado ? 'left-[18px] pointer-coarse:left-[22px]' : 'left-0.5',
          )}
        />
      </span>
    </button>
  )
}

/** Interruptor liga/desliga (mesmas cores do Checkbox). Alvo de toque maior que o visual. */
export function Switch({ className, ...props }: ComponentProps<typeof S.Root>) {
  return (
    <S.Root
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent bg-borda-forte transition-colors',
        'after:absolute after:-inset-2 data-[state=checked]:bg-primaria disabled:cursor-not-allowed disabled:opacity-50',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco',
        className,
      )}
      {...props}
    >
      <S.Thumb className="pointer-events-none block size-4 translate-x-0.5 rounded-full bg-superficie shadow-ui transition-transform data-[state=checked]:translate-x-[17px]" />
    </S.Root>
  )
}
