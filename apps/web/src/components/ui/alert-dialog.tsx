import { AlertDialog as A } from 'radix-ui'
import type { ReactNode } from 'react'
import { Button } from './button'

export function ConfirmarDialog({
  aberto,
  aoMudar,
  titulo,
  descricao,
  rotuloConfirmar = 'Confirmar',
  destrutivo = false,
  carregando = false,
  aoConfirmar,
  children,
}: {
  aberto: boolean
  aoMudar: (aberto: boolean) => void
  titulo: string
  descricao?: ReactNode
  rotuloConfirmar?: string
  destrutivo?: boolean
  carregando?: boolean
  aoConfirmar: () => void
  children?: ReactNode
}) {
  return (
    <A.Root open={aberto} onOpenChange={aoMudar}>
      <A.Portal>
        <A.Overlay className="fixed inset-0 z-50 bg-zinc-950/40" />
        <A.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-ui border border-borda bg-superficie p-5 shadow-flutuante focus:outline-none">
          <A.Title className="text-[15px] font-semibold">{titulo}</A.Title>
          {descricao ? (
            <A.Description className="mt-1.5 text-[13px] text-texto-2">{descricao}</A.Description>
          ) : (
            <A.Description className="sr-only">{titulo}</A.Description>
          )}
          {children ? <div className="mt-4">{children}</div> : null}
          <div className="mt-5 flex justify-end gap-2">
            <A.Cancel asChild>
              <Button variant="secundaria">Cancelar</Button>
            </A.Cancel>
            <Button
              variant={destrutivo ? 'perigo' : 'primaria'}
              disabled={carregando}
              onClick={(e) => {
                e.preventDefault()
                aoConfirmar()
              }}
            >
              {rotuloConfirmar}
            </Button>
          </div>
        </A.Content>
      </A.Portal>
    </A.Root>
  )
}
