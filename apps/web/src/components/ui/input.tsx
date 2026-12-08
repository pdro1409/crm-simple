import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export const estiloCampo =
  'w-full rounded-ui border border-borda bg-superficie px-3 text-sm text-texto shadow-ui placeholder:text-texto-3 focus-visible:border-primaria focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primaria/20 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-perigo'

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn(estiloCampo, 'h-9', className)} {...props} />
}

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return <textarea className={cn(estiloCampo, 'min-h-9 py-2', className)} {...props} />
}

export function Label({ className, ...props }: ComponentProps<'label'>) {
  return <label className={cn('text-[13px] font-medium text-texto', className)} {...props} />
}

export function Campo({
  rotulo,
  htmlFor,
  erro,
  dica,
  children,
  className,
}: {
  rotulo: string
  htmlFor?: string
  erro?: string | null
  dica?: string
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <Label htmlFor={htmlFor}>{rotulo}</Label>
      {children}
      {erro ? (
        <p className="text-xs text-perigo" role="alert">
          {erro}
        </p>
      ) : dica ? (
        <p className="text-xs text-texto-3">{dica}</p>
      ) : null}
    </div>
  )
}
