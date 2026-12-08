import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Superfície das listas de Configurações. */
export function Cartao({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('overflow-hidden rounded-cartao border border-borda bg-superficie shadow-ui', className)}>{children}</div>
  )
}

/** Cabeçalho da seção: título, contagem opcional e ação à direita. */
export function TituloSecao({
  titulo,
  contagem,
  descricao,
  children,
}: {
  titulo: string
  contagem?: number
  descricao?: string
  children?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold leading-6">
          {titulo}
          {contagem !== undefined ? (
            <span className="rounded-full bg-hover px-1.5 text-xs font-medium tabular-nums leading-5 text-texto-2">{contagem}</span>
          ) : null}
        </h2>
        {descricao ? <p className="text-[13px] text-texto-2">{descricao}</p> : null}
      </div>
      {children ? <div className="flex items-center gap-2">{children}</div> : null}
    </div>
  )
}
