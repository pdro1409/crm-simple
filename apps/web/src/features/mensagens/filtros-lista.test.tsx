import type { ReactNode } from 'react'
import { act, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { TooltipProvider } from '@/components/ui/tooltip'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FILTROS_INICIAIS, type FiltrosInbox } from './filtros'
import { useFiltrosInbox } from './filtros-url'
import { ListaConversas } from './ListaConversas'
import { idsDaAba } from './hooks-conversas'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/fotos-leads', () => ({ useFotosLeads: () => new Map(), useFotoMembro: () => null }))

const h = vi.hoisted(() => ({
  conversas: [] as unknown[],
  contadores: undefined as undefined | Record<string, number>,
  finalizar: vi.fn(),
}))
vi.mock('./hooks-conversas', () => ({
  useContadoresAbas: () => ({ data: h.contadores }),
  useMarcarTodasLidas: () => ({ mutate: vi.fn(), isPending: false }),
  idsDaAba: vi.fn(),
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
vi.mock('../atendimento/hooks', () => ({ MAX_FINALIZAR_EM_MASSA: 1000, useFinalizarEmMassa: () => ({ mutate: h.finalizar, isPending: false }) }))

const ZERADOS = { em_atendimento: 0, na_fila: 0, em_espera: 0, em_automacao: 0, finalizadas: 0, com_falha: 0, arquivadas: 0 }

function renderizar(filtros: FiltrosInbox, aoMudar = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <MemoryRouter>
          <ListaConversas usuarioId="u1" podeConectar={false} podeVerTodas filtros={filtros} aoMudarFiltros={aoMudar} />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  )
  return aoMudar
}

describe('ListaConversas: vazio', () => {
  beforeEach(() => {
    h.conversas = []
    h.contadores = ZERADOS
  })

  it('com filtros: "Nenhuma conversa com esses filtros" e "Limpar filtros" mantém aba e escopo', async () => {
    const aoMudar = renderizar({ ...FILTROS_INICIAIS, aba: 'em_espera', escopo: 'minhas', busca: 'ana', status: 'nao_lidas' })
    expect(screen.getByText('Nenhuma conversa com esses filtros')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Limpar filtros' }))
    expect(aoMudar).toHaveBeenLastCalledWith({ ...FILTROS_INICIAIS, aba: 'em_espera', escopo: 'minhas' })
  })

  it('escopo Minhas: "Nenhuma conversa com você" com "Ver todas"', async () => {
    const aoMudar = renderizar({ ...FILTROS_INICIAIS, escopo: 'minhas' })
    expect(screen.getByText('Nenhuma conversa com você')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Ver todas' }))
    expect(aoMudar).toHaveBeenLastCalledWith({ ...FILTROS_INICIAIS, escopo: 'todas' })
  })

  it('sem filtro nenhum e nenhuma conversa em aba nenhuma: vazio da primeira vez', () => {
    renderizar(FILTROS_INICIAIS)
    expect(screen.getByText('Nenhuma conversa ainda.')).toBeInTheDocument()
  })

  it('aba vazia com conversas em outras abas: vazio da aba', () => {
    h.contadores = { ...ZERADOS, finalizadas: 3 }
    renderizar({ ...FILTROS_INICIAIS, aba: 'na_fila' })
    expect(screen.getByText('Nenhuma conversa na fila')).toBeInTheDocument()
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

describe('ListaConversas: "Finalizar todas desta aba"', () => {
  beforeEach(() => {
    h.conversas = []
    h.finalizar.mockReset()
    vi.mocked(idsDaAba).mockReset()
  })

  function renderizarAdmin(filtros: FiltrosInbox) {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <TooltipProvider>
          <MemoryRouter>
            <ListaConversas usuarioId="u1" podeConectar={false} podeVerTodas admin filtros={filtros} aoMudarFiltros={vi.fn()} />
          </MemoryRouter>
        </TooltipProvider>
      </QueryClientProvider>,
    )
  }

  it('Com falha: conta e envia só as abertas ou em espera da aba', async () => {
    // O contador de Com falha inclui finalizadas (5); só 2 estão abertas ou em espera.
    h.contadores = { ...ZERADOS, com_falha: 5 }
    vi.mocked(idsDaAba).mockResolvedValue(['c1', 'c2'])
    renderizarAdmin({ ...FILTROS_INICIAIS, aba: 'com_falha' })
    await userEvent.click(screen.getByRole('button', { name: 'Mais ações da lista' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Finalizar todas desta aba' }))
    expect(await screen.findByText('Finalizar 2 conversas?')).toBeInTheDocument()
    expect(vi.mocked(idsDaAba).mock.calls[0]?.[3]).toEqual({ limite: 1001, soFinalizaveis: true })
    await userEvent.click(screen.getByRole('button', { name: 'Finalizar' }))
    expect(h.finalizar).toHaveBeenCalledWith(['c1', 'c2'], expect.anything())
  })

  it('nenhuma aberta ou em espera: não abre a confirmação', async () => {
    h.contadores = { ...ZERADOS, com_falha: 3 }
    vi.mocked(idsDaAba).mockResolvedValue([])
    renderizarAdmin({ ...FILTROS_INICIAIS, aba: 'com_falha' })
    await userEvent.click(screen.getByRole('button', { name: 'Mais ações da lista' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Finalizar todas desta aba' }))
    await vi.waitFor(() => expect(idsDaAba).toHaveBeenCalled())
    expect(screen.queryByText(/Finalizar \d+ conversa/)).not.toBeInTheDocument()
    expect(h.finalizar).not.toHaveBeenCalled()
  })
})
