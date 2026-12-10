import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LinhaLeadDados } from './hooks'
import { LeadsPagina } from './LeadsPagina'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/fotos-leads', () => ({ useFotosLeads: () => new Map() }))

const useLeads = vi.fn()
const ehAdmin = { valor: true }
const h = vi.hoisted(() => ({ chaves: new Set<string>(), excluir: vi.fn() }))

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('./hooks', () => ({
  useLeads: (...a: unknown[]) => useLeads(...a),
  useExcluirLead: () => ({ mutate: h.excluir, isPending: false }),
  useExclusaoLead: () => ({ isPending: false, isError: false, data: { podeExcluir: true, motivo: null, conversas: 1 } }),
}))
vi.mock('../auth/sessao', () => ({ useEhAdmin: () => ehAdmin.valor, usePode: (c: string) => h.chaves.has(c) }))
vi.mock('../config/hooks', () => ({ useMapaMembros: () => new Map() }))
vi.mock('../conexoes/hooks', () => ({ useMapaConexoes: () => new Map() }))
vi.mock('../funil/hooks-funis', () => ({
  useFunis: () => ({ data: [] }),
  useFunisDoAlcance: () => ({ data: [] }),
  useMapaEtapas: () => new Map(),
}))
vi.mock('../tags/hooks', () => ({ useTags: () => ({ data: [] }), useMapaTags: () => new Map() }))

function lead(i: number): LinhaLeadDados {
  return {
    id: `l${i}`,
    nome: `Lead de teste ${i}`,
    telefone: `55119876500${String(i).padStart(2, '0')}`,
    ultima_mensagem_em: null,
    criado_em: '2026-12-01T12:00:00Z',
    lead_tags: [],
    conversas: [],
    totais: { ganho: 0, em_aberto: 0 },
  }
}

function resultado(over: Record<string, unknown>) {
  return {
    data: undefined,
    isPending: false,
    isError: false,
    isFetching: false,
    isPlaceholderData: false,
    refetch: vi.fn(),
    ...over,
  }
}

function Local() {
  return <output data-testid="url">{useLocation().search}</output>
}
const url = () => screen.getByTestId('url').textContent

function renderizar(url = '/leads') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route
          path="/leads"
          element={
            <>
              <LeadsPagina />
              <Local />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  useLeads.mockReset()
  ehAdmin.valor = true
  h.chaves = new Set(['mensagens.ver'])
  h.excluir.mockReset()
})

describe('LeadsPagina', () => {
  it('carregando mostra esqueleto no layout da tabela', () => {
    useLeads.mockReturnValue(resultado({ isPending: true }))
    renderizar()
    expect(screen.getAllByRole('row')).toHaveLength(11)
  })

  it('vazio na primeira vez', () => {
    useLeads.mockReturnValue(resultado({ data: { itens: [], total: 0, foraDoFim: false } }))
    renderizar()
    expect(screen.getByText('Nenhum lead ainda.')).toBeInTheDocument()
    expect(screen.getByText('Leads são criados quando alguém manda mensagem para uma conexão.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Próxima' })).not.toBeInTheDocument()
  })

  it('vazio por filtro limpa os filtros e mantém a ordenação', async () => {
    useLeads.mockReturnValue(resultado({ data: { itens: [], total: 0, foraDoFim: false } }))
    renderizar('/leads?tag=t1&periodo=7d&ordem=cadastro&pagina=2')
    expect(screen.getByText('Nenhum lead encontrado.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }))
    expect(url()).toBe('?ordem=cadastro')
  })

  it('erro com Tentar de novo', async () => {
    const refetch = vi.fn()
    useLeads.mockReturnValue(resultado({ isError: true, refetch }))
    renderizar()
    expect(screen.getByText('Não foi possível carregar os leads.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(refetch).toHaveBeenCalled()
  })

  it('contagem e paginação', async () => {
    useLeads.mockReturnValue(
      resultado({ data: { itens: Array.from({ length: 50 }, (_, i) => lead(i)), total: 1284, foraDoFim: false } }),
    )
    renderizar()
    expect(screen.getByText('1.284 leads')).toBeInTheDocument()
    expect(screen.getByText('1–50 de 1.284')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Próxima' }))
    expect(url()).toBe('?pagina=2')
    expect(useLeads).toHaveBeenLastCalledWith(expect.objectContaining({ busca: '' }), 2)
    expect(screen.getByText('51–100 de 1.284')).toBeInTheDocument()
  })

  it('atendente vê "visíveis para você"', () => {
    ehAdmin.valor = false
    useLeads.mockReturnValue(resultado({ data: { itens: [lead(1)], total: 1284, foraDoFim: false } }))
    renderizar()
    expect(screen.getByText('1.284 leads visíveis para você')).toBeInTheDocument()
  })

  it('busca vai para a URL depois do debounce e volta para a página 1', async () => {
    useLeads.mockReturnValue(resultado({ data: { itens: [lead(1)], total: 120, foraDoFim: false } }))
    renderizar('/leads?pagina=3')
    await userEvent.type(screen.getByLabelText('Buscar por nome, telefone, e-mail ou CPF'), 'ana')
    expect(url()).toBe('?pagina=3')
    await vi.waitFor(() => expect(url()).toBe('?q=ana'))
  })

  it('"Excluir lead" só aparece com leads.excluir e pede confirmação', async () => {
    const dados = { data: { itens: [lead(1)], total: 1, foraDoFim: false } }
    useLeads.mockReturnValue(resultado(dados))
    const { unmount } = renderizar()
    expect(screen.queryByRole('button', { name: 'Ações de Lead de teste 1' })).not.toBeInTheDocument()
    unmount()

    h.chaves.add('leads.excluir')
    renderizar()
    await userEvent.click(screen.getByRole('button', { name: 'Ações de Lead de teste 1' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Excluir lead' }))
    expect(await screen.findByRole('alertdialog', { name: 'Excluir Lead de teste 1?' })).toBeInTheDocument()
    expect(screen.getByText('Isso apaga o lead, as conversas e as mensagens. Não dá para desfazer.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Excluir lead' }))
    expect(h.excluir).toHaveBeenCalledWith('l1', expect.anything())
  })
})
