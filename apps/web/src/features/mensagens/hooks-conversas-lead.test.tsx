import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api'
import { useConvidar } from '../config/hooks'
import { conversaMudouNoServidor, useAssumir, useTransferir } from './hooks-conversas'
import { removerTagDoCache, type LeadDetalhe } from './hooks-lead'
import { leadDeTeste } from '../ficha/lead-de-teste'

const h = vi.hoisted(() => ({ post: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, post: h.post } }
})

const lead: LeadDetalhe = leadDeTeste({
  nome: null,
  telefone: '5511999999999',
  funil_id: 'f',
  etapa_id: 'e',
  criado_em: '2026-01-10T12:00:00Z',
  lead_tags: [{ tag_id: 't1' }, { tag_id: 't2' }],
})

describe('removerTagDoCache (DELETE de lead_tags sem filtro)', () => {
  it('tira a tag do lead em cache', () => {
    expect(removerTagDoCache(lead, 'l1', 't1')?.lead_tags).toEqual([{ tag_id: 't2' }])
  })
  it('ignora outro lead, tag desconhecida e cache vazio', () => {
    expect(removerTagDoCache(lead, 'l2', 't1')).toBe(lead)
    expect(removerTagDoCache(lead, 'l1', 'tx')).toBe(lead)
    expect(removerTagDoCache(null, 'l1', 't1')).toBeNull()
  })
})

function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const invalidar = vi.spyOn(qc, 'invalidateQueries')
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  return { invalidar, wrapper }
}

const chaves = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.map((c) => JSON.stringify((c[0] as { queryKey: unknown }).queryKey))

describe('Assumir/Transferir com conflito', () => {
  it('409 e 404 recarregam a conversa e a lista; outros erros não', () => {
    expect(conversaMudouNoServidor(new ApiError(409, 'x', 'y'))).toBe(true)
    expect(conversaMudouNoServidor(new ApiError(404, 'x', 'y'))).toBe(true)
    expect(conversaMudouNoServidor(new ApiError(500, 'x', 'y'))).toBe(false)
    expect(conversaMudouNoServidor(new Error('x'))).toBe(false)
  })

  it('assumir com 409 invalida conversa e conversas', async () => {
    h.post.mockRejectedValueOnce(new ApiError(409, 'ja_assumida', 'Outro atendente já assumiu.'))
    const { invalidar, wrapper } = montar()
    const { result } = renderHook(() => useAssumir(), { wrapper })
    await act(async () => {
      await result.current.mutateAsync('cv1').catch(() => {})
    })
    expect(chaves(invalidar)).toEqual(expect.arrayContaining(['["conversa","cv1"]', '["conversas"]']))
  })

  it('transferir com 404 invalida conversa e conversas', async () => {
    h.post.mockRejectedValueOnce(new ApiError(404, 'nao_encontrado', 'Não encontrado.'))
    const { invalidar, wrapper } = montar()
    const { result } = renderHook(() => useTransferir(), { wrapper })
    await act(async () => {
      await result.current.mutateAsync({ conversaId: 'cv2', usuarioId: 'u2' }).catch(() => {})
    })
    expect(chaves(invalidar)).toEqual(expect.arrayContaining(['["conversa","cv2"]', '["conversas"]']))
  })
})

describe('useConvidar', () => {
  it('recarrega os membros no sucesso', async () => {
    h.post.mockResolvedValueOnce({})
    const { invalidar, wrapper } = montar()
    const { result } = renderHook(() => useConvidar(), { wrapper })
    await act(async () => {
      await result.current.mutateAsync({ email: 'contato@example.test', nome: 'Ana', papel: 'atendente' })
    })
    expect(chaves(invalidar)).toContain('["membros"]')
  })
})
