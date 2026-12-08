import { createBrowserRouter, Navigate, RouterProvider } from 'react-router'
import { QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { queryClient } from '@/lib/query-client'
import { CriarContaPagina, DefinirSenhaPagina, EntrarPagina } from '@/features/auth/paginas'
import { RotaAdmin, RotaProtegida, RotaPublica } from '@/features/auth/rotas'
import { SessaoProvider } from '@/features/auth/SessaoProvider'
import { ConfigLayout, FunisPagina, TagsPagina, UsuariosPagina } from '@/features/config/ConfigPaginas'
import { ConexoesPagina } from '@/features/conexoes/ConexoesPagina'
import { FunilPagina } from '@/features/funil/FunilPagina'
import { MensagensPagina } from '@/features/mensagens/MensagensPagina'
import { AppLayout } from './AppLayout'

const router = createBrowserRouter([
  {
    element: <RotaPublica />,
    children: [
      { path: '/entrar', element: <EntrarPagina /> },
      { path: '/criar-conta', element: <CriarContaPagina /> },
    ],
  },
  { path: '/definir-senha', element: <DefinirSenhaPagina /> },
  {
    element: <RotaProtegida />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <Navigate to="/mensagens" replace /> },
          { path: '/mensagens/:conversaId?', element: <MensagensPagina /> },
          { path: '/funil', element: <FunilPagina /> },
          {
            element: <RotaAdmin />,
            children: [
              { path: '/conexoes', element: <ConexoesPagina /> },
              {
                path: '/configuracoes',
                element: <ConfigLayout />,
                children: [
                  { index: true, element: <Navigate to="usuarios" replace /> },
                  { path: 'usuarios', element: <UsuariosPagina /> },
                  { path: 'tags', element: <TagsPagina /> },
                  { path: 'funis', element: <FunisPagina /> },
                ],
              },
            ],
          },
          { path: '*', element: <Navigate to="/mensagens" replace /> },
        ],
      },
    ],
  },
])

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <SessaoProvider>
        <TooltipProvider delayDuration={300}>
          <RouterProvider router={router} />
          <Toaster position="bottom-right" richColors closeButton />
        </TooltipProvider>
      </SessaoProvider>
    </QueryClientProvider>
  )
}
