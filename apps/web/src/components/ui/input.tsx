import { useState, type ComponentProps, type ReactNode } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Label as LabelBase } from './label'

export const estiloCampo =
  'w-full rounded-ui border border-borda bg-superficie px-3 text-sm text-texto shadow-ui pointer-coarse:text-base transition-[border-color,box-shadow] placeholder:text-texto-3 hover:border-borda-forte focus-visible:border-primaria-traco focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-primaria/15 disabled:cursor-not-allowed disabled:bg-superficie-2 disabled:opacity-70 aria-invalid:border-perigo-traco aria-invalid:focus-visible:ring-perigo/15'

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn(estiloCampo, 'h-9 pointer-coarse:h-11', className)} {...props} />
}

/** Campo de senha com botão de mostrar/ocultar. */
export function InputSenha({ className, ...props }: Omit<ComponentProps<'input'>, 'type'>) {
  const [visivel, setVisivel] = useState(false)
  return (
    <div className="relative">
      <input
        type={visivel ? 'text' : 'password'}
        className={cn(estiloCampo, 'h-9 pr-11 pointer-coarse:h-11', className)}
        {...props}
      />
      <button
        type="button"
        onClick={() => setVisivel((v) => !v)}
        aria-label={visivel ? 'Ocultar senha' : 'Mostrar senha'}
        aria-pressed={visivel}
        disabled={props.disabled}
        className="absolute inset-y-0 right-0 inline-flex w-10 items-center justify-center rounded-r-ui text-texto-3 hover:text-texto disabled:opacity-50 pointer-coarse:w-11"
      >
        {visivel ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  )
}

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return <textarea className={cn(estiloCampo, 'min-h-9 py-2', className)} {...props} />
}

export function Label({ className, ...props }: ComponentProps<typeof LabelBase>) {
  return <LabelBase className={cn('text-[13px] font-medium leading-5 text-texto', className)} {...props} />
}

export function Campo({
  rotulo,
  htmlFor,
  erro,
  dica,
  extra,
  children,
  className,
}: {
  rotulo: string
  htmlFor?: string
  erro?: string | null
  dica?: string
  /** Conteúdo à direita do rótulo (ex.: link "Esqueci minha senha"). */
  extra?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={htmlFor}>{rotulo}</Label>
        {extra}
      </div>
      {children}
      {erro ? (
        <p className="text-xs text-perigo-texto" role="alert" id={htmlFor ? `${htmlFor}-erro` : undefined}>
          {erro}
        </p>
      ) : dica ? (
        <p className="text-xs text-texto-3" id={htmlFor ? `${htmlFor}-dica` : undefined}>
          {dica}
        </p>
      ) : null}
    </div>
  )
}

/** Aviso inline de erro (formulários e dialogs). */
export function AvisoErro({ texto, children }: { texto?: string | null; children?: ReactNode }) {
  if (!texto && !children) return null
  return (
    <div role="alert" className="rounded-ui border border-perigo-borda bg-perigo-suave px-3 py-2 text-[13px] text-perigo-texto">
      {texto}
      {children}
    </div>
  )
}
