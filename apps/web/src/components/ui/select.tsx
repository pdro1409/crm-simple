import { Select as S } from 'radix-ui'
import { Check, ChevronDown } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

export const Select = S.Root
export const SelectGroup = S.Group
export const SelectValue = S.Value

export function SelectTrigger({ className, children, ...props }: ComponentProps<typeof S.Trigger>) {
  return (
    <S.Trigger
      className={cn(
        'flex h-9 w-full items-center justify-between gap-2 rounded-ui border border-borda bg-superficie px-3 text-left text-sm shadow-ui transition-[border-color,box-shadow] hover:border-borda-forte focus-visible:border-primaria-traco focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-primaria/15 disabled:opacity-60 data-[placeholder]:text-texto-3 pointer-coarse:h-11 [&>span]:truncate',
        className,
      )}
      {...props}
    >
      {children}
      <S.Icon asChild>
        <ChevronDown className="size-4 shrink-0 text-texto-3" />
      </S.Icon>
    </S.Trigger>
  )
}

export function SelectContent({ className, children, ...props }: ComponentProps<typeof S.Content>) {
  return (
    <S.Portal>
      <S.Content
        position="popper"
        sideOffset={4}
        className={cn(
          'z-50 max-h-[min(24rem,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] overflow-y-auto rounded-ui border border-borda bg-superficie shadow-flutuante data-[state=open]:animate-in data-[state=open]:fade-in-0',
          className,
        )}
        {...props}
      >
        <S.Viewport className="p-1">{children}</S.Viewport>
      </S.Content>
    </S.Portal>
  )
}

export function SelectItem({ className, children, ...props }: ComponentProps<typeof S.Item>) {
  return (
    <S.Item
      className={cn(
        'relative flex min-h-8 cursor-default select-none items-center rounded-[6px] py-1.5 pl-2 pr-8 text-sm outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-hover data-[state=checked]:font-medium pointer-coarse:min-h-11',
        className,
      )}
      {...props}
    >
      <S.ItemText>{children}</S.ItemText>
      <S.ItemIndicator className="absolute right-2 inline-flex items-center">
        <Check className="size-4 text-primaria-traco" aria-hidden />
      </S.ItemIndicator>
    </S.Item>
  )
}

export function SelectLabel({ children }: { children: ReactNode }) {
  return <S.Label className="px-2 pb-1 pt-2 text-xs font-semibold text-texto-3">{children}</S.Label>
}

export function SelectSeparator() {
  return <S.Separator className="my-1 h-px bg-borda" />
}
