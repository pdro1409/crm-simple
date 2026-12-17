import { DropdownMenu as M } from 'radix-ui'
import { Check, ChevronRight } from 'lucide-react'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export const Menu = M.Root
export const MenuTrigger = M.Trigger

export function MenuContent({
  className,
  align = 'end',
  sideOffset = 4,
  collisionPadding = 8,
  ...props
}: ComponentProps<typeof M.Content>) {
  return (
    <M.Portal>
      <M.Content
        align={align}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(
          'z-50 min-w-48 rounded-ui border border-borda bg-superficie p-1 shadow-flutuante data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
          className,
        )}
        {...props}
      />
    </M.Portal>
  )
}

export function MenuItem({ className, destrutivo, ...props }: ComponentProps<typeof M.Item> & { destrutivo?: boolean }) {
  return (
    <M.Item
      className={cn(
        'flex h-8 cursor-default select-none items-center gap-2 rounded-[6px] px-2 text-sm outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-hover pointer-coarse:h-11 [&_svg]:size-4 [&_svg]:text-texto-3',
        destrutivo && 'text-perigo-texto data-[highlighted]:bg-perigo-suave [&_svg]:text-perigo-traco',
        className,
      )}
      {...props}
    />
  )
}

/** Item liga/desliga (`menuitemcheckbox`), com o visto à direita quando ligado. */
export function MenuCheckboxItem({ className, children, ...props }: ComponentProps<typeof M.CheckboxItem>) {
  return (
    <M.CheckboxItem
      className={cn(
        'flex h-8 cursor-default select-none items-center gap-2 rounded-[6px] px-2 text-sm outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-hover pointer-coarse:h-11 [&_svg]:size-4 [&_svg]:text-texto-3',
        className,
      )}
      {...props}
    >
      {children}
      <M.ItemIndicator className="ml-auto">
        <Check className="text-primaria-traco!" aria-hidden />
      </M.ItemIndicator>
    </M.CheckboxItem>
  )
}

export function MenuLabel({ className, ...props }: ComponentProps<typeof M.Label>) {
  return <M.Label className={cn('px-2 py-1.5', className)} {...props} />
}

export function MenuSeparator() {
  return <M.Separator className="-mx-1 my-1 h-px bg-borda" />
}

export const MenuSub = M.Sub

export function MenuSubTrigger({ className, children, ...props }: ComponentProps<typeof M.SubTrigger>) {
  return (
    <M.SubTrigger
      className={cn(
        'flex h-8 cursor-default select-none items-center gap-2 rounded-[6px] px-2 text-sm outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-hover data-[state=open]:bg-hover pointer-coarse:h-11 [&_svg]:size-4 [&_svg]:text-texto-3',
        className,
      )}
      {...props}
    >
      {children}
      <ChevronRight className="ml-auto" aria-hidden />
    </M.SubTrigger>
  )
}

export function MenuSubContent({ className, ...props }: ComponentProps<typeof M.SubContent>) {
  return (
    <M.Portal>
      <M.SubContent
        className={cn(
          'z-50 max-h-80 min-w-48 overflow-y-auto rounded-ui border border-borda bg-superficie p-1 shadow-flutuante data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
          className,
        )}
        {...props}
      />
    </M.Portal>
  )
}
