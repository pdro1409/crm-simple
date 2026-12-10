import { cleanup, render, screen, within } from '@testing-library/react'
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { rotas } from './rotas'

const h = vi.hoisted(() => ({
  acessoTotal: true,
  permissoes: [] as string[],
  conexoes: [] as { status: string }[],
  aviso: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/features/auth/rotas', () => ({ RotaProtegida: () => <Outlet />, RotaPublica: () => <Outlet /> }))
vi.mock('@/features/auth/paginas', () => ({
  EntrarPagina: () => null,
  EsqueciSenhaPagina: () => null,
  DefinirSenhaPagina: () => null,
}))
vi.mock('sonner', () => ({ toast: { warning: h.aviso, error: vi.fn(), success: vi.fn() } }))
vi.mock('@/features/auth/sessao', () => ({
  useEuObrigatorio: () => ({
    usuarioId: 'u1',
    contaId: 'ct',
    nome: 'Fernanda Oliveira',
    cargo: { id: 'cg', nome: h.acessoTotal ? 'Administrador' : 'Atendente', acessoTotal: h.acessoTotal },
    permissoes: h.permissoes,
  }),
}))
vi.mock('@/features/conexoes/hooks', () => ({ useConexoes: () => ({ data: h.conexoes }) }))
vi.mock('./AppLayout', () => ({ AppLayout: () => <Outlet /> }))
vi.mock('@/features/dashboard/DashboardPagina', () => ({ DashboardPagina: () => <p>Página Dashboard</p> }))
vi.mock('@/features/mensagens/MensagensPagina', () => ({ MensagensPagina: () => <p>Página Mensagens</p> }))
vi.mock('@/features/funil/FunilPagina', () => ({ FunilPagina: () => <p>Página Funil</p> }))
vi.mock('@/features/leads/LeadsPagina', () => ({ LeadsPagina: () => <p>Página Leads</p> }))
vi.mock('@/features/conexoes/ConexoesPagina', () => ({ ConexoesPagina: () => <p>Página Conexões</p> }))
vi.mock('@/features/config/UsuariosPagina', () => ({ UsuariosPagina: () => <p>Página Usuários</p> }))
vi.mock('@/features/config/FunisPagina', () => ({ FunisPagina: () => <p>Página Funis</p> }))
vi.mock('@/features/config/TagsPagina', () => ({ TagsPagina: () => <p>Página Tags</p> }))
vi.mock('@/features/config/ProdutosPagina', () => ({ ProdutosPagina: () => <p>Página Produtos</p> }))
vi.mock('@/features/perfil/PerfilPagina', () => ({
  PerfilPagina: () => <p>Página Meu perfil</p>,
  EmpresaPagina: () => <p>Página Empresa</p>,
}))
vi.mock('@/features/cargos/CargosPagina', () => ({ CargosPagina: () => <p>Página Cargos</p> }))
vi.mock('@/features/config/HorarioPagina', () => ({ HorarioPagina: () => <p>Página Horário</p> }))
vi.mock('@/features/automacoes/AutomacoesPagina', () => ({ AutomacoesPagina: () => <p>Página Automações</p> }))
vi.mock('@/features/automacoes/EditorPagina', () => ({ EditorPagina: () => <p>Página Editor</p> }))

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

/** Cargo sem acesso total, só com as chaves dadas. */
function cargo(...chaves: string[]) {
  h.acessoTotal = false
  h.permissoes = chaves
}

beforeEach(() => {
  h.acessoTotal = true
  h.permissoes = []
  h.conexoes = []
  h.aviso.mockReset()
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

  it('coluna na ordem Meu perfil, Conexões, Usuários, Cargos, Funis, Tags, Produtos, Horário comercial, Empresa, com o item ativo marcado', async () => {
    montar('/configuracoes/funis')
    expect(await screen.findByText('Página Funis')).toBeInTheDocument()
    const links = within(colunaConfig()).getAllByRole('link')
    expect(links.map((l) => l.textContent)).toEqual(['Meu perfil', 'Conexões', 'Usuários', 'Cargos', 'Funis', 'Tags', 'Produtos', 'Horário comercial', 'Empresa'])
    expect(within(colunaConfig()).getByRole('link', { name: 'Funis' })).toHaveAttribute('aria-current', 'page')
    expect(within(colunaConfig()).getByRole('link', { name: 'Usuários' })).not.toHaveAttribute('aria-current')
  })

  it('admin: /configuracoes no desktop abre em Conexões (Meu perfil segue no topo da coluna)', async () => {
    const router = montar('/configuracoes')
    expect(await screen.findByText('Página Conexões')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/configuracoes/conexoes')
    expect(within(colunaConfig()).getAllByRole('link')[0]).toHaveTextContent('Meu perfil')
  })

  it('/configuracoes no celular mostra só a lista de seções', async () => {
    tela(false)
    const router = montar('/configuracoes')
    expect(await screen.findByRole('heading', { name: 'Configurações' })).toBeInTheDocument()
    expect(within(colunaConfig()).getAllByRole('link')).toHaveLength(9)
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

  it('cargo sem seção nenhuma vê Configurações só com "Meu perfil"', async () => {
    cargo('mensagens.ver')
    montar('/configuracoes/perfil')
    expect(await screen.findByText('Página Meu perfil')).toBeInTheDocument()
    expect(within(colunaConfig()).getAllByRole('link').map((l) => l.textContent)).toEqual(['Meu perfil'])
  })

  it('/configuracoes leva a Meu perfil, sem aviso, quando o cargo não tem seção', async () => {
    cargo('mensagens.ver')
    const router = montar('/configuracoes')
    expect(await screen.findByText('Página Meu perfil')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/configuracoes/perfil')
    expect(h.aviso).not.toHaveBeenCalled()
  })

  it.each(['/configuracoes/conexoes', '/configuracoes/usuarios', '/configuracoes/empresa', '/conexoes'])(
    'cargo sem seção nenhuma: %s leva a Meu perfil, com aviso',
    async (caminho) => {
      cargo('mensagens.ver')
      const router = montar(caminho)
      expect(await screen.findByText('Página Meu perfil')).toBeInTheDocument()
      expect(router.state.location.pathname).toBe('/configuracoes/perfil')
      expect(h.aviso).toHaveBeenCalledWith('Seu cargo não dá acesso a essa tela.', expect.anything())
    },
  )

  it('seção pela chave: só Tags aparece; Usuários (só acesso total) volta com aviso', async () => {
    cargo('tags.gerenciar')
    const router = montar('/configuracoes/usuarios')
    expect(await screen.findByText('Página Tags')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/configuracoes/tags')
    expect(within(colunaConfig()).getAllByRole('link').map((l) => l.textContent)).toEqual(['Meu perfil', 'Tags'])
    expect(h.aviso).toHaveBeenCalled()
  })

  it('Produtos com produtos.gerenciar; sem a chave volta com aviso', async () => {
    cargo('produtos.gerenciar')
    montar('/configuracoes/produtos')
    expect(await screen.findByText('Página Produtos')).toBeInTheDocument()
    expect(within(colunaConfig()).getAllByRole('link').map((l) => l.textContent)).toEqual(['Meu perfil', 'Produtos'])
    cleanup()
    cargo('tags.gerenciar')
    const router = montar('/configuracoes/produtos')
    expect(await screen.findByText('Página Tags')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/configuracoes/tags')
    expect(h.aviso).toHaveBeenCalledWith('Seu cargo não dá acesso a essa tela.', expect.anything())
  })

  it('Horário comercial com automacoes.editar; só automacoes.ver não abre', async () => {
    cargo('automacoes.ver', 'automacoes.editar')
    montar('/configuracoes/horario')
    expect(await screen.findByText('Página Horário')).toBeInTheDocument()
    expect(within(colunaConfig()).getAllByRole('link').map((l) => l.textContent)).toEqual(['Meu perfil', 'Horário comercial'])
  })

  it('sem automacoes.editar, /configuracoes/horario volta com aviso', async () => {
    cargo('automacoes.ver', 'tags.gerenciar')
    const router = montar('/configuracoes/horario')
    expect(await screen.findByText('Página Tags')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/configuracoes/tags')
    expect(h.aviso).toHaveBeenCalled()
  })

  it('Cargos só com acesso total', async () => {
    cargo('conexoes.gerenciar', 'funis.gerenciar', 'tags.gerenciar')
    const router = montar('/configuracoes/cargos')
    expect(await screen.findByText('Página Conexões')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/configuracoes/conexoes')
  })
})

describe('telas por permissão', () => {
  it('admin: / abre o Dashboard', async () => {
    const router = montar('/')
    expect(await screen.findByText('Página Dashboard')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/dashboard')
  })

  it('com dashboard.ver, / abre o Dashboard', async () => {
    cargo('mensagens.ver', 'dashboard.ver')
    const router = montar('/')
    expect(await screen.findByText('Página Dashboard')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/dashboard')
  })

  it('sem dashboard.ver, /dashboard volta para a primeira tela, com aviso', async () => {
    cargo('mensagens.ver')
    const router = montar('/dashboard')
    expect(await screen.findByText('Página Mensagens')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/mensagens')
    expect(h.aviso).toHaveBeenCalled()
  })

  it('/ vai para a primeira tela permitida', async () => {
    cargo('leads.ver', 'funil.ver')
    const router = montar('/')
    expect(await screen.findByText('Página Funil')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/funil')
    expect(h.aviso).not.toHaveBeenCalled()
  })

  it('tela sem a chave ver redireciona para a primeira permitida, com aviso', async () => {
    cargo('leads.ver')
    const router = montar('/mensagens/c1')
    expect(await screen.findByText('Página Leads')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/leads')
    expect(h.aviso).toHaveBeenCalledTimes(1)
  })

  it.each(['/funil', '/leads'])('com a chave, %s abre', async (caminho) => {
    cargo('funil.ver', 'leads.ver')
    montar(caminho)
    expect(await screen.findByText(caminho === '/funil' ? 'Página Funil' : 'Página Leads')).toBeInTheDocument()
  })

  it.each([
    ['/automacoes', 'Página Automações'],
    ['/automacoes/a1', 'Página Editor'],
  ])('com automacoes.ver, %s abre', async (caminho, texto) => {
    cargo('automacoes.ver')
    montar(caminho)
    expect(await screen.findByText(texto)).toBeInTheDocument()
  })

  it.each(['/automacoes', '/automacoes/a1'])('sem automacoes.ver, %s volta para a primeira tela, com aviso', async (caminho) => {
    cargo('mensagens.ver')
    const router = montar(caminho)
    expect(await screen.findByText('Página Mensagens')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/mensagens')
    expect(h.aviso).toHaveBeenCalled()
  })

  it.each(['/', '/mensagens', '/qualquer'])('nenhuma tela permitida: %s mostra o aviso fixo', async (caminho) => {
    cargo('funil.mover')
    montar(caminho)
    expect(await screen.findByText('Seu cargo não dá acesso a nenhuma tela.')).toBeInTheDocument()
    expect(screen.getByText('Fale com o administrador.')).toBeInTheDocument()
    expect(screen.queryByText(/^Página/)).not.toBeInTheDocument()
  })
})
