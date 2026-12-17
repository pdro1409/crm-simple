import { createBrowserRouter, RouterProvider } from 'react-router'
import { QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { queryClient } from '@/lib/query-client'
import { SessaoProvider } from '@/features/auth/SessaoProvider'
import { useAplicarTema } from '@/features/tema/useTema'
import { rotas } from './rotas'

const router = createBrowserRouter(rotas)

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <SessaoProvider>
        <TooltipProvider delayDuration={300}>
          <RouterProvider router={router} />
          <ToasterComTema />
        </TooltipProvider>
      </SessaoProvider>
    </QueryClientProvider>
  )
}

/** Mantém o `<html>` no tema do usuário e passa o tema efetivo aos toasts. */
function ToasterComTema() {
  const efetivo = useAplicarTema()
  return <Toaster position="bottom-right" closeButton theme={efetivo === 'escuro' ? 'dark' : 'light'} />
}
