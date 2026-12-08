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
  texto?: string
  acao?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-2 px-6 py-10 text-center', className)}>
      {icone ? <div className="mb-1 text-texto-3 [&_svg]:size-7">{icone}</div> : null}
      <p className="text-sm font-semibold">{titulo}</p>
      {texto ? <p className="max-w-xs text-[13px] text-texto-2">{texto}</p> : null}
      {acao ? <div className="mt-2">{acao}</div> : null}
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
    <div className={cn('flex flex-col items-center justify-center gap-2 px-6 py-10 text-center', className)} role="alert">
      <AlertCircle className="size-6 text-perigo" aria-hidden />
      <p className="text-[13px] text-texto-2">{texto}</p>
      {aoTentar ? (
        <Button variant="secundaria" tamanho="sm" onClick={aoTentar}>
          Tentar de novo
        </Button>
      ) : null}
    </div>
  )
}

export function Cabecalho({ titulo, children }: { titulo: string; children?: ReactNode }) {
  return (
    <header className="flex min-h-14 flex-wrap items-center justify-between gap-3 border-b border-borda bg-superficie px-5 py-2.5">
      <h1 className="text-base font-semibold">{titulo}</h1>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </header>
  )
}
