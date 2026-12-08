import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

const badgeVariants = cva('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap', {
  variants: {
    tom: {
      neutro: 'bg-hover text-texto-2',
      sucesso: 'bg-primaria-suave text-primaria-texto',
      aviso: 'bg-aviso-suave text-aviso-texto',
      perigo: 'bg-perigo-suave text-perigo-texto',
    },
  },
  defaultVariants: { tom: 'neutro' },
})

export function Badge({ className, tom, ...props }: ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tom }), className)} {...props} />
}
