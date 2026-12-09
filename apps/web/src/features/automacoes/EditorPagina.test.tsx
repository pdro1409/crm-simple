import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { EditorPagina } from './EditorPagina'
import { chaveAutomacao } from './hooks'
import type { CorpoSalvar } from './salvador'
import type { Grafo } from './tipos'

const h = vi.hoisted(() => ({
  servidor: null as null | { grafo: unknown; atualizado_em: string },
  falharLeitura: false,
  leituras: 0,
  salvar: vi.fn(),
  erro: vi.fn(),
  podeEditar: true,
}))

const grafoInicial: Grafo = {
  nos: [{ id: 'gatilho', tipo: 'gatilho', config: { tipo: 'mensagem_recebida' }, posicao: { x: 0, y: 0 } }],
  arestas: [],
}

function linha() {
  return {
    id: 'auto-1',
    conta_id: 'ct',
    nome: 'Boas-vindas',
    grupo_id: null,
    status: 'rascunho',
    precisa_revisao: false,
    versao_publicada_id: null,
    excluido_em: null,
    criado_em: '2026-12-08T10:00:00Z',
    atualizado_em: '2026-12-08T10:00:00Z',
    versao: null,
    rascunho: {
      automacao_id: 'auto-1',
      conta_id: 'ct',
      grafo: h.servidor!.grafo,
      gatilho_tipo: 'mensagem_recebida',
      reentrada: 'apos_terminar',
      saida: {},
      atualizado_em: h.servidor!.atualizado_em,
      atualizado_por: 'u1',
    },
  }
}

vi.mock('@/lib/supabase', () => {
  const consulta = {
    select: () => consulta,
    eq: () => consulta,
    is: () => consulta,
    maybeSingle: async () => {
      h.leituras += 1
      if (h.falharLeitura) return { data: null, error: { code: 'XX000', message: 'falhou' } }
      return { data: linha(), error: null }
    },
  }
  return { supabase: { from: () => consulta } }
})
vi.mock('@/lib/realtime', () => ({ useRealtime: () => {} }))
vi.mock('@/lib/midia-query', () => ({ useMidiaQuery: () => true }))
vi.mock('@/lib/online', () => ({ useRede: () => ({ online: true }) }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: h.erro } }))
vi.mock('../auth/sessao', () => ({
  usePode: (chave: string) => chave === 'automacoes.editar' && h.podeEditar,
}))
vi.mock('../config/hooks', () => ({ useMembros: () => ({ data: [] }) }))
vi.mock('../conexoes/hooks', () => ({ useConexoes: () => ({ data: [] }) }))
vi.mock('../funil/hooks-funis', () => ({ useFunis: () => ({ data: [] }) }))
vi.mock('../tags/hooks', () => ({ useTags: () => ({ data: [] }) }))
vi.mock('./hooks', async (original) => {
  const real = await original<typeof import('./hooks')>()
  const mutacao = () => ({ mutate: vi.fn(), isPending: false })
  return {
    ...real,
    salvarRascunho: (_id: string, corpo: CorpoSalvar) => h.salvar(corpo),
    useGruposAutomacao: () => ({ data: [] }),
    useMoverParaGrupo: mutacao,
    usePausarAtivar: mutacao,
  }
})

let qc: QueryClient

function abrir() {
  const router = createMemoryRouter(
    [
      { path: '/automacoes/:id', element: <EditorPagina /> },
      { path: '/automacoes', element: <p>Lista de automações</p> },
    ],
    { initialEntries: ['/automacoes/auto-1'] },
  )
  render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>,
  )
  return router
}

const palavra = () => screen.getByLabelText('Palavra-chave') as HTMLInputElement

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal(
    'DOMMatrixReadOnly',
    class {
      m22 = 1
    },
  )
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  h.servidor = { grafo: grafoInicial, atualizado_em: '2026-12-08T13:54:12.123456+00:00' }
  h.falharLeitura = false
  h.leituras = 0
  h.podeEditar = true
  h.erro.mockReset()
  h.salvar.mockReset()
  let n = 0
  h.salvar.mockImplementation(async (corpo: CorpoSalvar) => {
    h.servidor = { grafo: corpo.grafo, atualizado_em: `2026-12-08T14:00:0${++n}.000001+00:00` }
    return { atualizadoEm: h.servidor.atualizado_em }
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('EditorPagina', () => {
  it('sem automacoes.editar volta para a lista', async () => {
    h.podeEditar = false
    const router = abrir()
    expect(await screen.findByText('Lista de automações')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/automacoes')
    expect(h.leituras).toBe(0)
  })

  it('reabrir com o mesmo cache relê do servidor: mostra o que foi salvo e usa a base nova', async () => {
    const router = abrir()
    await userEvent.type(await screen.findByLabelText('Palavra-chave'), 'oi')
    await waitFor(() => expect(h.salvar).toHaveBeenCalledTimes(1), { timeout: 2000 })
    const base1 = h.servidor!.atualizado_em

    await act(() => router.navigate('/automacoes'))
    expect(await screen.findByText('Lista de automações')).toBeInTheDocument()
    await act(() => router.navigate('/automacoes/auto-1'))

    await waitFor(() => expect(palavra().value).toBe('oi'))
    await userEvent.type(palavra(), '!')
    await waitFor(() => expect(h.salvar).toHaveBeenCalledTimes(2), { timeout: 2000 })
    expect((h.salvar.mock.calls[1]![0] as CorpoSalvar).baseAtualizadoEm).toBe(base1)
  })

  it('carga que falha e depois dá certo não avisa; releitura que falha com o editor aberto avisa uma vez', async () => {
    h.falharLeitura = true
    abrir()
    const tentar = await screen.findByRole('button', { name: 'Tentar de novo' })
    h.falharLeitura = false
    await userEvent.click(tentar)
    await screen.findByLabelText('Palavra-chave')
    expect(h.erro).not.toHaveBeenCalled()

    h.falharLeitura = true
    await act(() => qc.refetchQueries({ queryKey: chaveAutomacao('auto-1') }))
    await waitFor(() => expect(h.erro).toHaveBeenCalledTimes(1))
    expect(screen.getByLabelText('Palavra-chave')).toBeInTheDocument()
  })
})
