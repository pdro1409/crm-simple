import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, type InfiniteData } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/api', () => ({
  api: { post: h.post, get: h.get },
  ApiError: class extends Error {},
  avisarErro: vi.fn(),
}))

import { useMarcarLida, type ConversaDetalhe, type ConversaItem } from './hooks-conversas'
import { CHAVE_NAO_LIDAS } from './hooks-nao-lidas'

const LISTA = ['conversas', 'filtros'] as const

function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  qc.setQueryData(['conversa', 'cv1'], { id: 'cv1', nao_lidas: 3 } as unknown as ConversaDetalhe)
  qc.setQueryData<InfiniteData<ConversaItem[]>>(LISTA, {
    pageParams: [null],
    pages: [[{ id: 'cv1', nao_lidas: 3 } as ConversaItem, { id: 'cv2', nao_lidas: 1 } as ConversaItem]],
  })
  qc.setQueryData(CHAVE_NAO_LIDAS, 2)
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  const r = renderHook(() => useMarcarLida(), { wrapper })
  const naoLidas = () => ({
    conversa: qc.getQueryData<ConversaDetalhe>(['conversa', 'cv1'])?.nao_lidas,
    lista: qc.getQueryData<InfiniteData<ConversaItem[]>>(LISTA)?.pages[0]!.map((c) => c.nao_lidas),
    contador: qc.getQueryData<number>(CHAVE_NAO_LIDAS),
  })
  return { qc, r, naoLidas }
}

beforeEach(() => {
  h.post.mockReset()
})

describe('useMarcarLida (otimista)', () => {
  it('zera a conversa, a lista e tira uma do contador antes da resposta da API', async () => {
    let responder: () => void = () => {}
    h.post.mockReturnValue(new Promise<void>((ok) => (responder = ok)))
    const { qc, r, naoLidas } = montar()
    const invalidar = vi.spyOn(qc, 'invalidateQueries')

    act(() => r.result.current.mutate('cv1'))
    await waitFor(() => expect(naoLidas()).toEqual({ conversa: 0, lista: [0, 1], contador: 1 }))
    expect(h.post).toHaveBeenCalledWith('/api/conversas/cv1/lida')
    expect(invalidar).not.toHaveBeenCalled()

    responder()
    await waitFor(() => expect(r.result.current.isSuccess).toBe(true))
    expect(invalidar).toHaveBeenCalledWith({ queryKey: CHAVE_NAO_LIDAS })
    expect(naoLidas()).toMatchObject({ conversa: 0, lista: [0, 1] })
  })

  it('conversa já lida: o contador não muda', async () => {
    h.post.mockReturnValue(new Promise(() => {}))
    const { qc, r, naoLidas } = montar()
    qc.setQueryData(['conversa', 'cv1'], { id: 'cv1', nao_lidas: 0 } as unknown as ConversaDetalhe)
    qc.setQueryData<InfiniteData<ConversaItem[]>>(LISTA, { pageParams: [null], pages: [[{ id: 'cv1', nao_lidas: 0 } as ConversaItem]] })
    act(() => r.result.current.mutate('cv1'))
    await waitFor(() => expect(h.post).toHaveBeenCalled())
    expect(naoLidas().contador).toBe(2)
  })

  it('erro na API: invalida conversa, lista e contador para voltar ao valor real', async () => {
    h.post.mockRejectedValue(new Error('falhou'))
    const { qc, r, naoLidas } = montar()
    const invalidar = vi.spyOn(qc, 'invalidateQueries')

    act(() => r.result.current.mutate('cv1'))
    await waitFor(() => expect(r.result.current.isError).toBe(true))
    expect(naoLidas()).toEqual({ conversa: 0, lista: [0, 1], contador: 1 })
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['conversa', 'cv1'] })
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['conversas'] })
    expect(invalidar).toHaveBeenCalledWith({ queryKey: CHAVE_NAO_LIDAS })
  })
})
