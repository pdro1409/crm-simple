import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { leadIdPorDocumento, useAtualizarLead } from './hooks'

const h = vi.hoisted(() => ({ post: vi.fn(), patch: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/realtime', () => ({ useRealtime: vi.fn() }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, post: h.post, patch: h.patch } }
})

const CPF = '38471926555'
const OUTRO_CPF = '11144477735'

function novoQc() {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
}

describe('leadIdPorDocumento (cache por termo na sessão)', () => {
  beforeEach(() => {
    h.post.mockReset()
    h.patch.mockReset()
    h.post.mockResolvedValue({ leadId: 'l1' })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('o refetch das listas (Realtime) não chama a API de novo, nem horas depois: o evento sai uma vez por termo', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const qc = novoQc()
    expect(await leadIdPorDocumento(qc, CPF)).toBe('l1')
    // Refetch pelo Realtime, bem depois: as listas são invalidadas e o queryFn delas chama de novo.
    vi.advanceTimersByTime(3 * 60 * 60_000)
    await qc.invalidateQueries({ queryKey: ['leads'] })
    expect(await leadIdPorDocumento(qc, CPF)).toBe('l1')
    // O mesmo documento com máscara é o mesmo termo.
    expect(await leadIdPorDocumento(qc, '384.719.265-55')).toBe('l1')
    expect(h.post).toHaveBeenCalledTimes(1)
    expect(h.post).toHaveBeenCalledWith('/api/leads/busca-documento', { documento: CPF })
  })

  it('termo novo chama a API (e registra a busca) uma vez', async () => {
    const qc = novoQc()
    await leadIdPorDocumento(qc, CPF)
    h.post.mockResolvedValue({ leadId: null })
    expect(await leadIdPorDocumento(qc, OUTRO_CPF)).toBeNull()
    expect(await leadIdPorDocumento(qc, OUTRO_CPF)).toBeNull()
    expect(h.post).toHaveBeenCalledTimes(2)
    expect(h.post).toHaveBeenLastCalledWith('/api/leads/busca-documento', { documento: OUTRO_CPF })
  })

  it('texto que não é documento não chama a API', async () => {
    const qc = novoQc()
    expect(await leadIdPorDocumento(qc, 'Maria')).toBeNull()
    expect(await leadIdPorDocumento(qc, '11987654321')).toBeNull()
    expect(h.post).not.toHaveBeenCalled()
  })

  it('erro vira null e não fica em cache', async () => {
    const qc = novoQc()
    h.post.mockRejectedValueOnce(new Error('429'))
    expect(await leadIdPorDocumento(qc, CPF)).toBeNull()
    expect(await leadIdPorDocumento(qc, CPF)).toBe('l1')
    expect(h.post).toHaveBeenCalledTimes(2)
  })

  it('salvar um documento na ficha limpa o cache; salvar outro campo não', async () => {
    const qc = novoQc()
    const envolver = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useAtualizarLead(), { wrapper: envolver })
    await leadIdPorDocumento(qc, CPF)

    h.patch.mockResolvedValue({ id: 'l2' })
    await act(() => result.current.mutateAsync({ leadId: 'l2', dados: { email: 'a@example.test' } }))
    await leadIdPorDocumento(qc, CPF)
    expect(h.post).toHaveBeenCalledTimes(1)

    await act(() => result.current.mutateAsync({ leadId: 'l2', dados: { documento: CPF } }))
    await leadIdPorDocumento(qc, CPF)
    expect(h.post).toHaveBeenCalledTimes(2)
  })
})
