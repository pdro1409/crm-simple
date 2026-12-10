import { Navigate, type RouteObject } from 'react-router'
import { DefinirSenhaPagina, EntrarPagina, EsqueciSenhaPagina } from '@/features/auth/paginas'
import { RotaProtegida, RotaPublica } from '@/features/auth/rotas'
import { CargosPagina, ConfigIndice, ConfigLayout, FunisPagina, HorarioPagina, ProdutosPagina, TagsPagina, UsuariosPagina } from '@/features/config/ConfigPaginas'
import { EmpresaPagina, PerfilPagina } from '@/features/perfil/PerfilPagina'
import { CAMINHO_CONEXOES } from '@/features/config/secoes'
import { ConexoesPagina } from '@/features/conexoes/ConexoesPagina'
import { FunilPagina } from '@/features/funil/FunilPagina'
import { LeadsPagina } from '@/features/leads/LeadsPagina'
import { AutomacoesPagina } from '@/features/automacoes/AutomacoesPagina'
import { DashboardPagina } from '@/features/dashboard/DashboardPagina'
import { MensagensPagina } from '@/features/mensagens/MensagensPagina'
import { AppLayout } from './AppLayout'
import { ExigePermissao, Inicio } from './guardas'

/**
 * Árvore de rotas. Cada tela exige a chave `ver` dela (sem ela: primeira tela permitida, com aviso).
 * Quem vê cada seção de Configurações é decidido em `ConfigLayout` (ver `features/config/secoes.ts`).
 */
export const rotas: RouteObject[] = [
  {
    element: <RotaPublica />,
    children: [
      { path: '/entrar', element: <EntrarPagina /> },
      { path: '/esqueci-senha', element: <EsqueciSenhaPagina /> },
    ],
  },
  { path: '/definir-senha', element: <DefinirSenhaPagina /> },
  {
    element: <RotaProtegida />,
    // Primeira carga direto numa rota lazy (o editor): tela vazia até o pedaço chegar.
    hydrateFallbackElement: <div className="h-dvh bg-superficie-2" aria-busy="true" />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <Inicio /> },
          {
            path: '/dashboard',
            element: (
              <ExigePermissao chave="dashboard.ver">
                <DashboardPagina />
              </ExigePermissao>
            ),
          },
          {
            path: '/mensagens/:conversaId?',
            element: (
              <ExigePermissao chave="mensagens.ver">
                <MensagensPagina />
              </ExigePermissao>
            ),
          },
          {
            path: '/funil',
            element: (
              <ExigePermissao chave="funil.ver">
                <FunilPagina />
              </ExigePermissao>
            ),
          },
          {
            path: '/leads',
            element: (
              <ExigePermissao chave="leads.ver">
                <LeadsPagina />
              </ExigePermissao>
            ),
          },
          {
            path: '/automacoes',
            element: (
              <ExigePermissao chave="automacoes.ver">
                <AutomacoesPagina />
              </ExigePermissao>
            ),
          },
          // O editor (React Flow) vem num pedaço separado: só quem abre um fluxo no computador baixa.
          // `automacoes.ver` aqui; o próprio editor exige `automacoes.editar` (sem ela, volta para a lista).
          {
            path: '/automacoes/:id',
            lazy: async () => {
              const { EditorPagina } = await import('@/features/automacoes/EditorPagina')
              return {
                Component: () => (
                  <ExigePermissao chave="automacoes.ver">
                    <EditorPagina />
                  </ExigePermissao>
                ),
              }
            },
          },
          { path: '/conexoes', element: <Navigate to={CAMINHO_CONEXOES} replace /> },
          {
            path: '/configuracoes',
            element: <ConfigLayout />,
            children: [
              { index: true, element: <ConfigIndice /> },
              { path: 'perfil', element: <PerfilPagina /> },
              { path: 'conexoes', element: <ConexoesPagina /> },
              { path: 'usuarios', element: <UsuariosPagina /> },
              { path: 'cargos', element: <CargosPagina /> },
              { path: 'funis', element: <FunisPagina /> },
              { path: 'tags', element: <TagsPagina /> },
              { path: 'produtos', element: <ProdutosPagina /> },
              { path: 'horario', element: <HorarioPagina /> },
              { path: 'empresa', element: <EmpresaPagina /> },
              { path: '*', element: <Navigate to="/configuracoes" replace /> },
            ],
          },
          { path: '*', element: <Navigate to="/" replace /> },
        ],
      },
    ],
  },
]
