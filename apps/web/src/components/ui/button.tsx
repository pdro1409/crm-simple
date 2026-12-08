import { Slot } from 'radix-ui'
import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-ui text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primaria: 'bg-primaria text-sobre-primaria shadow-ui hover:bg-primaria-hover',
        secundaria: 'border border-borda bg-superficie text-texto shadow-ui hover:bg-hover',
        fantasma: 'text-texto-2 hover:bg-hover hover:text-texto',
        perigo: 'bg-perigo text-white shadow-ui hover:bg-perigo-hover',
        'perigo-fantasma': 'text-perigo hover:bg-perigo-suave',
        link: 'h-auto px-0 text-primaria-texto underline-offset-4 hover:underline',
      },
      tamanho: {
        md: 'h-9 px-3.5',
        sm: 'h-8 px-2.5 text-[13px]',
        icone: 'size-9',
        'icone-sm': 'size-8',
      },
    },
    defaultVariants: { variant: 'primaria', tamanho: 'md' },
  },
)

export type ButtonProps = ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean }

export function Button({ className, variant, tamanho, asChild, type, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : 'button'
  return (
    <Comp
      type={asChild ? undefined : (type ?? 'button')}
      className={cn(buttonVariants({ variant, tamanho }), className)}
      {...props}
    />
  )
}
