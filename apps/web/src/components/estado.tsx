import { AlertCircle } from 'lucide-react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Button } from './ui/button'

export function EstadoVazio({
  icone,
  titulo,
  texto,
  acao,
  className,
}: {
  icone?: ReactNode
  titulo: string
  texto?: ReactNode
  acao?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-1.5 px-6 py-12 text-center', className)}>
      {icone ? (
        <div className="mb-2 inline-flex size-11 items-center justify-center rounded-full bg-hover text-texto-3 [&_svg]:size-5">
          {icone}
        </div>
      ) : null}
      <p className="text-sm font-semibold">{titulo}</p>
      {texto ? <p className="max-w-sm text-[13px] text-texto-2">{texto}</p> : null}
      {acao ? <div className="mt-3 flex flex-wrap justify-center gap-2">{acao}</div> : null}
    </div>
  )
}

export function EstadoErro({
  texto = 'Não foi possível carregar.',
  aoTentar,
  className,
}: {
  texto?: string
  aoTentar?: () => void
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-2 px-6 py-12 text-center', className)} role="alert">
      <div className="mb-1 inline-flex size-11 items-center justify-center rounded-full bg-perigo-suave">
        <AlertCircle className="size-5 text-perigo-traco" aria-hidden />
      </div>
      <p className="text-[13px] text-texto-2">{texto}</p>
      {aoTentar ? (
        <Button variant="secundaria" tamanho="sm" onClick={aoTentar} className="mt-1">
          Tentar de novo
        </Button>
      ) : null}
    </div>
  )
}

/** Cabeçalho de página: título, descrição curta opcional e ações à direita. */
export function Cabecalho({
  titulo,
  descricao,
  children,
  className,
}: {
  titulo: string
  descricao?: ReactNode
  children?: ReactNode
  className?: string
}) {
  return (
    <header
      className={cn(
        'flex min-h-16 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-borda bg-superficie px-5 py-3',
        className,
      )}
    >
      <div className="min-w-0">
        <h1 className="text-lg font-semibold leading-7 tracking-tight">{titulo}</h1>
        {descricao ? <p className="text-[13px] text-texto-2">{descricao}</p> : null}
      </div>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </header>
  )
}
