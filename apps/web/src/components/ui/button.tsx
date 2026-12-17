import { Slot } from 'radix-ui'
import { cva, type VariantProps } from 'class-variance-authority'
import { Loader2 } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

export const buttonVariants = cva(
  'relative inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-ui text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco disabled:pointer-events-none disabled:opacity-50 aria-busy:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primaria: 'bg-primaria text-sobre-primaria shadow-ui hover:bg-primaria-hover',
        secundaria: 'border border-borda bg-superficie text-texto shadow-ui hover:border-borda-forte hover:bg-superficie-2',
        fantasma: 'text-texto-2 hover:bg-hover hover:text-texto',
        perigo: 'bg-perigo text-sobre-primaria shadow-ui hover:bg-perigo-hover',
        'perigo-fantasma': 'text-perigo-traco hover:bg-perigo-suave',
        link: 'h-auto px-0 text-primaria-texto underline-offset-4 hover:underline',
      },
      tamanho: {
        md: 'h-9 px-3.5 pointer-coarse:h-11',
        sm: 'h-8 px-2.5 text-[13px] pointer-coarse:h-11',
        lg: 'h-10 px-4 pointer-coarse:h-11',
        icone: 'size-9 pointer-coarse:size-11',
        'icone-sm': 'size-8 pointer-coarse:size-11',
      },
    },
    compoundVariants: [{ variant: 'link', className: 'h-auto px-0 pointer-coarse:h-auto' }],
    defaultVariants: { variant: 'primaria', tamanho: 'md' },
  },
)

export type ButtonProps = ComponentProps<'button'> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
    /** Mostra spinner (e `textoCarregando`) no lugar do conteúdo, sem mudar a largura do botão. */
    carregando?: boolean
    textoCarregando?: ReactNode
  }

export function Button({
  className,
  variant,
  tamanho,
  asChild,
  type,
  carregando,
  textoCarregando,
  children,
  disabled,
  ...props
}: ButtonProps) {
  if (asChild) {
    return (
      <Slot.Root className={cn(buttonVariants({ variant, tamanho }), className)} {...props}>
        {children}
      </Slot.Root>
    )
  }
  return (
    <button
      type={type ?? 'button'}
      className={cn(buttonVariants({ variant, tamanho }), className)}
      disabled={disabled}
      aria-busy={carregando || undefined}
      {...props}
    >
      {carregando === undefined ? (
        children
      ) : (
        // As duas camadas ocupam a mesma célula: a largura é a da maior, então nada pula.
        <span className="grid place-items-center">
          <span className={cn('col-start-1 row-start-1 inline-flex items-center gap-1.5', carregando && 'invisible')}>
            {children}
          </span>
          <span
            aria-hidden={!carregando}
            className={cn('col-start-1 row-start-1 inline-flex items-center gap-1.5', !carregando && 'invisible')}
          >
            <Loader2 className="animate-spin" aria-hidden />
            {textoCarregando}
          </span>
        </span>
      )}
    </button>
  )
}
