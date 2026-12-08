import { Tabs as T } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export const Tabs = T.Root
export const TabsContent = T.Content

export function TabsList({ className, ...props }: ComponentProps<typeof T.List>) {
  return <T.List className={cn('inline-flex h-9 items-center gap-0.5 rounded-ui bg-hover p-0.5 pointer-coarse:h-11', className)} {...props} />
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof T.Trigger>) {
  return (
    <T.Trigger
      className={cn(
        'inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-[6px] px-2.5 text-[13px] font-medium text-texto-2 transition-colors hover:text-texto data-[state=active]:bg-superficie data-[state=active]:text-texto data-[state=active]:shadow-cartao pointer-coarse:h-10',
        className,
      )}
      {...props}
    />
  )
}
