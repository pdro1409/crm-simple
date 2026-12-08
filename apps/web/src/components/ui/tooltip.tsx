import { Tooltip as T } from 'radix-ui'
import type { ReactNode } from 'react'

export const TooltipProvider = T.Provider

export function Dica({ texto, children, lado = 'right' }: { texto: string; children: ReactNode; lado?: 'top' | 'right' | 'bottom' | 'left' }) {
  return (
    <T.Root>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content side={lado} sideOffset={6} className="z-50 rounded-[6px] bg-zinc-900 px-2 py-1 text-xs text-white">
          {texto}
        </T.Content>
      </T.Portal>
    </T.Root>
  )
}
