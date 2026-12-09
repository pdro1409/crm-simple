import { Dialog as D } from 'radix-ui'
import { X } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

export const Dialog = D.Root
export const DialogTrigger = D.Trigger
export const DialogClose = D.Close

export function DialogContent({
  className,
  children,
  titulo,
  descricao,
  largura = 'md',
  ...props
}: ComponentProps<typeof D.Content> & {
  titulo: ReactNode
  descricao?: ReactNode
  largura?: 'sm' | 'md' | 'lg' | 'xl'
}) {
  const larguras = { sm: 'max-w-sm', md: 'max-w-md', lg: 'max-w-xl', xl: 'max-w-3xl' }
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-sobreposicao data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0" />
      <D.Content
        className={cn(
          'fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-cartao border border-borda bg-superficie shadow-flutuante focus:outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.97] data-[state=closed]:animate-out data-[state=closed]:fade-out-0',
          larguras[largura],
          className,
        )}
        {...props}
      >
        <div className="flex items-start justify-between gap-4 px-5 pb-2 pt-4">
          <div className="min-w-0">
            <D.Title className="text-base font-semibold leading-6">{titulo}</D.Title>
            {descricao ? (
              <D.Description className="mt-0.5 text-[13px] text-texto-2">{descricao}</D.Description>
            ) : (
              <D.Description className="sr-only">{typeof titulo === 'string' ? titulo : ''}</D.Description>
            )}
          </div>
          <D.Close
            className="-mr-2 -mt-1 inline-flex size-8 shrink-0 items-center justify-center rounded-ui text-texto-3 hover:bg-hover hover:text-texto pointer-coarse:size-11"
            aria-label="Fechar"
          >
            <X className="size-4" />
          </D.Close>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4 pt-2">{children}</div>
      </D.Content>
    </D.Portal>
  )
}

export function DialogRodape({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn('-mx-5 -mb-4 mt-5 flex justify-end gap-2 rounded-b-cartao border-t border-borda bg-superficie-2 px-5 py-3', className)}
      {...props}
    />
  )
}
