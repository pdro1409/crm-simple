import { render, screen, within } from '@testing-library/react'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { rotas } from './rotas'

const h = vi.hoisted(() => ({ papel: 'admin' as 'admin' | 'atendente', conexoes: [] as { status: string }[] }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/features/auth/rotas', () => ({ RotaProtegida: () => <Outlet />, RotaPublica: () => <Outlet /> }))
vi.mock('@/features/auth/paginas', () => ({
  EntrarPagina: () => null,
  EsqueciSenhaPagina: () => null,
  DefinirSenhaPagina: () => null,
}))
vi.mock('@/features/auth/sessao', () => ({
  useEuObrigatorio: () => ({ usuarioId: 'u1', contaId: 'ct', papel: h.papel, nome: 'Fernanda Oliveira' }),
}))
vi.mock('@/features/conexoes/hooks', () => ({ useConexoes: () => ({ data: h.conexoes }) }))
vi.mock('./AppLayout', () => ({ AppLayout: () => <Outlet /> }))
vi.mock('@/features/mensagens/MensagensPagina', () => ({ MensagensPagina: () => <p>Página Mensagens</p> }))
vi.mock('@/features/funil/FunilPagina', () => ({ FunilPagina: () => <p>Página Funil</p> }))
vi.mock('@/features/leads/LeadsPagina', () => ({ LeadsPagina: () => <p>Página Leads</p> }))
vi.mock('@/features/conexoes/ConexoesPagina', () => ({ ConexoesPagina: () => <p>Página Conexões</p> }))
vi.mock('@/features/config/UsuariosPagina', () => ({ UsuariosPagina: () => <p>Página Usuários</p> }))
vi.mock('@/features/config/FunisPagina', () => ({ FunisPagina: () => <p>Página Funis</p> }))
vi.mock('@/features/config/TagsPagina', () => ({ TagsPagina: () => <p>Página Tags</p> }))
vi.mock('@/features/perfil/PerfilPagina', () => ({
  PerfilPagina: () => <p>Página Meu perfil</p>,
  EmpresaPagina: () => <p>Página Empresa</p>,
}))

/** `useMidiaQuery` lê `matchMedia`; `true` simula tela md+ (desktop). */
function tela(desktop: boolean) {
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({ matches: desktop, media: query, addEventListener: () => {}, removeEventListener: () => {} }) as unknown as MediaQueryList,
  )
}

function montar(caminho: string) {
  const router = createMemoryRouter(rotas, { initialEntries: [caminho] })
  render(<RouterProvider router={router} />)
  return router
}

const colunaConfig = () => screen.getByRole('navigation', { name: 'Configurações' })

beforeEach(() => {
  h.papel = 'admin'
  h.conexoes = []
  tela(true)
})
afterEach(() => vi.unstubAllGlobals())

describe('rotas de Configurações', () => {
  it('/conexoes redireciona (replace) para /configuracoes/conexoes', async () => {
    const router = montar('/conexoes')
    expect(await screen.findByText('Página Conexões')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/configuracoes/conexoes')
    expect(router.state.historyAction).toBe('REPLACE')
  })

  it('coluna na ordem Meu perfil, Conexões, Usuários, Funis, Tags, Empresa, com o item ativo marcado', async () => {
    montar('/configuracoes/funis')
    expect(await screen.findByText('Página Funis')).toBeInTheDocument()
    const links = within(colunaConfig()).getAllByRole('link')
    expect(links.map((l) => l.textContent)).toEqual(['Meu perfil', 'Conexões', 'Usuários', 'Funis', 'Tags', 'Empresa'])
    expect(within(colunaConfig()).getByRole('link', { name: 'Funis' })).toHaveAttribute('aria-current', 'page')
    expect(within(colunaConfig()).getByRole('link', { name: 'Usuários' })).not.toHaveAttribute('aria-current')
  })

  it('admin: /configuracoes no desktop abre em Conexões (Meu perfil segue no topo da coluna)', async () => {
    const router = montar('/configuracoes')
    expect(await screen.findByText('Página Conexões')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/configuracoes/conexoes')
    expect(within(colunaConfig()).getAllByRole('link')[0]).toHaveTextContent('Meu perfil')
  })

  it('atendente: /configuracoes no desktop abre em Meu perfil', async () => {
    h.papel = 'atendente'
    const router = montar('/configuracoes')
    expect(await screen.findByText('Página Meu perfil')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/configuracoes/perfil')
  })

  it('/configuracoes no celular mostra só a lista de seções', async () => {
    tela(false)
    const router = montar('/configuracoes')
    expect(await screen.findByRole('heading', { name: 'Configurações' })).toBeInTheDocument()
    expect(within(colunaConfig()).getAllByRole('link')).toHaveLength(6)
    expect(router.state.location.pathname).toBe('/configuracoes')
    expect(screen.queryByText('Página Conexões')).not.toBeInTheDocument()
  })

  it('seção aberta tem o botão de voltar para a lista', async () => {
    tela(false)
    montar('/configuracoes/tags')
    expect(await screen.findByText('Página Tags')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Configurações' })).toHaveAttribute('href', '/configuracoes')
  })

  it('seção desconhecida volta para /configuracoes', async () => {
    const router = montar('/configuracoes/xyz')
    expect(await screen.findByText('Página Conexões')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/configuracoes/conexoes')
  })

  it('alerta de conexão caída no item Conexões', async () => {
    h.conexoes = [{ status: 'desconectado' }]
    montar('/configuracoes/usuarios')
    expect(
      await within(colunaConfig()).findByRole('link', { name: 'Conexões, alguma conexão não está conectada' }),
    ).toBeInTheDocument()
  })

  it('atendente vê Configurações só com "Meu perfil"', async () => {
    h.papel = 'atendente'
    montar('/configuracoes/perfil')
    expect(await screen.findByText('Página Meu perfil')).toBeInTheDocument()
    expect(within(colunaConfig()).getAllByRole('link').map((l) => l.textContent)).toEqual(['Meu perfil'])
  })

  it.each(['/configuracoes', '/configuracoes/conexoes', '/configuracoes/usuarios', '/configuracoes/empresa', '/conexoes'])(
    'atendente: %s leva a Meu perfil',
    async (caminho) => {
      h.papel = 'atendente'
      const router = montar(caminho)
      expect(await screen.findByText('Página Meu perfil')).toBeInTheDocument()
      expect(router.state.location.pathname).toBe('/configuracoes/perfil')
    },
  )
})
