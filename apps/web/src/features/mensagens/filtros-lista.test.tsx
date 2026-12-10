import type { ReactNode } from 'react'
import { act, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FILTROS_INICIAIS, type FiltrosInbox } from './filtros'
import { useFiltrosInbox } from './filtros-url'
import { ListaConversas } from './ListaConversas'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/fotos-leads', () => ({ useFotosLeads: () => new Map(), useFotoMembro: () => null }))

const h = vi.hoisted(() => ({ conversas: [] as unknown[] }))
vi.mock('./hooks-conversas', () => ({
  useConversas: () => ({
    isPending: false,
    isError: false,
    data: { pages: [h.conversas] },
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
    refetch: vi.fn(),
  }),
  useConversasTempoReal: () => {},
}))
vi.mock('../conexoes/hooks', () => ({ useConexoes: () => ({ data: [] }) }))
vi.mock('../tags/hooks', () => ({ useTags: () => ({ data: [] }), useMapaTags: () => new Map() }))
vi.mock('../funil/hooks-funis', () => ({ useFunis: () => ({ data: [] }) }))
vi.mock('../funil/etapas-visuais', () => ({ useEtapasVisuais: () => new Map() }))
vi.mock('../config/hooks', () => ({ useMembros: () => ({ data: [] }), useMapaMembros: () => new Map() }))

function renderizar(filtros: FiltrosInbox, aoMudar = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <ListaConversas usuarioId="u1" podeConectar={false} podeVerTodas filtros={filtros} aoMudarFiltros={aoMudar} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return aoMudar
}

describe('ListaConversas: vazio', () => {
  beforeEach(() => {
    h.conversas = []
  })

  it('com filtros: "Nenhuma conversa com esses filtros" e "Limpar filtros" mantém a aba', async () => {
    const aoMudar = renderizar({ ...FILTROS_INICIAIS, aba: 'minhas', busca: 'ana', status: 'nao_lidas' })
    expect(screen.getByText('Nenhuma conversa com esses filtros')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }))
    expect(aoMudar).toHaveBeenLastCalledWith({ ...FILTROS_INICIAIS, aba: 'minhas' })
  })

  it('só a aba Minhas: "Nenhuma conversa com você" com "Ver todas"', async () => {
    const aoMudar = renderizar({ ...FILTROS_INICIAIS, aba: 'minhas' })
    expect(screen.getByText('Nenhuma conversa com você')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ver todas' }))
    expect(aoMudar).toHaveBeenLastCalledWith({ ...FILTROS_INICIAIS, aba: 'todas' })
  })

  it('sem filtro nenhum: vazio da primeira vez', () => {
    renderizar(FILTROS_INICIAIS)
    expect(screen.getByText('Nenhuma conversa ainda.')).toBeInTheDocument()
  })
})

describe('useFiltrosInbox', () => {
  const U1 = '00000000-0000-4000-8000-000000000001'
  let local = ''
  function Local() {
    local = useLocation().search
    return null
  }
  const embrulho =
    (url: string) =>
    ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route
            path="/mensagens/:conversaId?"
            element={
              <>
                {children}
                <Local />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    )

  it('lê da URL e grava nela', () => {
    const { result } = renderHook(() => useFiltrosInbox(true), { wrapper: embrulho(`/mensagens?resp=sem,${U1}&status=aguardando`) })
    expect(result.current[0]).toMatchObject({ atendentes: ['sem', U1], status: 'aguardando' })
    act(() => result.current[1]({ ...result.current[0], status: null, tags: [U1] }))
    expect(local).toBe(`?resp=sem%2C${U1}&tag=${U1}`)
  })

  it('sem conversas.ver_todas, atendentes da URL ficam só com "Sem responsável"', () => {
    const { result } = renderHook(() => useFiltrosInbox(false), { wrapper: embrulho(`/mensagens?resp=sem,${U1}`) })
    expect(result.current[0].atendentes).toEqual(['sem'])
  })

  it('busca por CPF fica fora da URL, mas vale no filtro', () => {
    const { result } = renderHook(() => useFiltrosInbox(true), { wrapper: embrulho('/mensagens?status=nao_lidas') })
    act(() => result.current[1]({ ...result.current[0], busca: '384.719.265-55' }))
    expect(result.current[0].busca).toBe('384.719.265-55')
    expect(local).toBe('?status=nao_lidas')
  })
})
