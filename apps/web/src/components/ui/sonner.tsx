import { CircleCheck, Info, Loader2, OctagonX, TriangleAlert } from 'lucide-react'
import type { CSSProperties } from 'react'
import { Toaster as Sonner, type ToasterProps } from 'sonner'

/** Toaster do shadcn/ui, só tema claro, com as cores dos tokens. */
export function Toaster(props: ToasterProps) {
  return (
    <Sonner
      theme="light"
      className="toaster group"
      icons={{
        success: <CircleCheck className="size-4 text-sucesso" />,
        info: <Info className="size-4 text-primaria" />,
        warning: <TriangleAlert className="size-4 text-aviso" />,
        error: <OctagonX className="size-4 text-perigo" />,
        loading: <Loader2 className="size-4 animate-spin text-texto-3" />,
      }}
      toastOptions={{ classNames: { toast: 'font-sans text-[13px] shadow-flutuante', description: 'text-texto-2' } }}
      style={
        {
          '--normal-bg': 'var(--color-superficie)',
          '--normal-text': 'var(--color-texto)',
          '--normal-border': 'var(--color-borda)',
          '--border-radius': 'var(--radius-ui)',
        } as CSSProperties
      }
      {...props}
    />
  )
}
