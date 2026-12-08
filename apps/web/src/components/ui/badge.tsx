import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export const badgeVariants = cva(
  'inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs font-medium [&_svg]:size-3',
  {
    variants: {
      tom: {
        neutro: 'bg-hover text-texto-2',
        primaria: 'bg-primaria-suave text-primaria-texto',
        sucesso: 'bg-sucesso-suave text-sucesso-texto',
        aviso: 'bg-aviso-suave text-aviso-texto',
        perigo: 'bg-perigo-suave text-perigo-texto',
        contorno: 'border border-borda bg-superficie text-texto-2',
      },
    },
    defaultVariants: { tom: 'neutro' },
  },
)

export function Badge({ className, tom, ...props }: ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return <span data-slot="badge" className={cn(badgeVariants({ tom }), className)} {...props} />
}

/** Contador redondo (não lidas). Acima de 99 mostra "99+". */
export function Contador({ valor, className, rotulo }: { valor: number; className?: string; rotulo?: string }) {
  if (valor <= 0) return null
  return (
    <span
      aria-label={rotulo ?? `${valor} não lidas`}
      className={cn(
        'inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primaria px-1.5 text-[11px] font-semibold leading-none tabular-nums text-sobre-primaria',
        className,
      )}
    >
      {formatarContador(valor)}
    </span>
  )
}

export function formatarContador(valor: number): string {
  return valor > 99 ? '99+' : String(valor)
}
