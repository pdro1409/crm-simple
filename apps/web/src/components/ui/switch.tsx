import { Switch as S } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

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
