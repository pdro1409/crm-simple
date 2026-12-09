import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  aoMudar: null as null | ((evento: string, sessao: unknown) => void),
  get: vi.fn(),
}))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: (f: (evento: string, sessao: unknown) => void) => {
        h.aoMudar = f
        return { data: { subscription: { unsubscribe: () => {} } } }
      },
    },
  },
}))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, get: h.get } }
})

import { escolherAssinar, useAssinar } from '../perfil/hooks'
import { SessaoProvider } from './SessaoProvider'

describe('SessaoProvider', () => {
  it('SIGNED_OUT esquece a escolha de assinar', async () => {
    h.get.mockResolvedValue({
      usuarioId: 'u1',
      contaId: 'ct',
      cargo: { id: 'cg', nome: 'Atendente', acessoTotal: false },
      nome: 'Ana',
      nomeAssinatura: null,
      assinatura: 'Ana',
      assinaturaPadrao: true,
    })
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>
        <SessaoProvider>{children}</SessaoProvider>
      </QueryClientProvider>
    )
    const { result } = renderHook(() => useAssinar(), { wrapper })
    await waitFor(() => expect(result.current.ligado).toBe(true))
    act(() => escolherAssinar('u1', false))
    expect(result.current.ligado).toBe(false)

    act(() => h.aoMudar!('SIGNED_OUT', null))
    await waitFor(() => expect(result.current.ligado).toBe(true))
  })
})
