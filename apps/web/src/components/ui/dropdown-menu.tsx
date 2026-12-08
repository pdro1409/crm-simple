import { DropdownMenu as M } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export const Menu = M.Root
export const MenuTrigger = M.Trigger

export function MenuContent({ className, align = 'end', sideOffset = 4, ...props }: ComponentProps<typeof M.Content>) {
  return (
    <M.Portal>
      <M.Content
        align={align}
        sideOffset={sideOffset}
        className={cn('z-50 min-w-44 rounded-ui border border-borda bg-superficie p-1 shadow-flutuante', className)}
        {...props}
      />
    </M.Portal>
  )
}

export function MenuItem({ className, destrutivo, ...props }: ComponentProps<typeof M.Item> & { destrutivo?: boolean }) {
  return (
    <M.Item
      className={cn(
        'flex h-8 cursor-default select-none items-center gap-2 rounded-[6px] px-2 text-sm outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-hover [&_svg]:size-4 [&_svg]:text-texto-3',
        destrutivo && 'text-perigo data-[highlighted]:bg-perigo-suave [&_svg]:text-perigo',
        className,
      )}
      {...props}
    />
  )
}

export function MenuSeparator() {
  return <M.Separator className="my-1 h-px bg-borda" />
}
