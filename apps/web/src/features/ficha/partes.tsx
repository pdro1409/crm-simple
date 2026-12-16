import { forwardRef, type ComponentProps, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * Linha "rótulo à esquerda / valor à direita" da ficha. O rótulo fica com 45% da largura (quebra linha se não
 * couber); o valor alinha à direita e trunca (quem monta o valor põe o `title`). Cabe em 320 px sem rolagem horizontal.
 */
export function LinhaFicha({
  rotulo,
  children,
  alinhar = 'centro',
}: {
  rotulo: string
  children: ReactNode
  /** `topo` para valores de várias linhas (lista de telefones, endereço). */
  alinhar?: 'centro' | 'topo'
}) {
  return (
    <div
      className={cn(
        'grid min-h-9 grid-cols-[minmax(0,9fr)_minmax(0,11fr)] gap-3 py-0.5 pointer-coarse:min-h-11',
        alinhar === 'centro' ? 'items-center' : 'items-start',
      )}
    >
      <span className={cn('break-words text-[13px] leading-4 text-texto', alinhar === 'topo' && 'pt-2')}>{rotulo}</span>
      <div className="flex min-w-0 justify-end text-right">{children}</div>
    </div>
  )
}

/** Botão em pílula "+ Ação" das Ações da ficha: fundo `primaria-suave`, texto `primaria-texto`. */
export const BotaoPilula = forwardRef<HTMLButtonElement, ComponentProps<'button'>>(function BotaoPilula(
  { className, type = 'button', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-primaria-suave px-3 text-[13px] font-medium text-primaria-texto transition-colors hover:bg-primaria-suave-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco disabled:pointer-events-none disabled:opacity-50 pointer-coarse:h-11 pointer-coarse:px-4 [&_svg]:size-4 [&_svg]:shrink-0',
        className,
      )}
      {...props}
    />
  )
})
