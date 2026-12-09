import { Navigate, type RouteObject } from 'react-router'
import { DefinirSenhaPagina, EntrarPagina, EsqueciSenhaPagina } from '@/features/auth/paginas'
import { RotaProtegida, RotaPublica } from '@/features/auth/rotas'
import { CargosPagina, ConfigIndice, ConfigLayout, FunisPagina, TagsPagina, UsuariosPagina } from '@/features/config/ConfigPaginas'
import { EmpresaPagina, PerfilPagina } from '@/features/perfil/PerfilPagina'
import { CAMINHO_CONEXOES } from '@/features/config/secoes'
import { ConexoesPagina } from '@/features/conexoes/ConexoesPagina'
import { FunilPagina } from '@/features/funil/FunilPagina'
import { LeadsPagina } from '@/features/leads/LeadsPagina'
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
    children: [
      {
        element: <AppLayout />,
        children: [
          { index: true, element: <Inicio /> },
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
