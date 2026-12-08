import { Tooltip as T } from 'radix-ui'
import type { ReactNode } from 'react'

export const TooltipProvider = T.Provider

export function Dica({ texto, children, lado = 'right' }: { texto: string; children: ReactNode; lado?: 'top' | 'right' | 'bottom' | 'left' }) {
  return (
    <T.Root>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content
          side={lado}
          sideOffset={6}
          className="z-50 rounded-[6px] bg-dica px-2 py-1 text-xs font-medium text-sobre-dica shadow-flutuante animate-in fade-in-0 zoom-in-95"
        >
          {texto}
        </T.Content>
      </T.Portal>
    </T.Root>
  )
}
