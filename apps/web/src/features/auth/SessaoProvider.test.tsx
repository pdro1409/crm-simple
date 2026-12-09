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

import { SessaoProvider } from './SessaoProvider'

describe('SessaoProvider', () => {
  function montar() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>
        <SessaoProvider>{children}</SessaoProvider>
      </QueryClientProvider>
    )
    renderHook(() => null, { wrapper })
    return qc
  }

  it('USER_UPDATED (troca de e-mail confirmada) relê o usuário do Auth', async () => {
    const qc = montar()
    qc.setQueryData(['auth-usuario'], { email: 'ana@example.test', novoEmail: 'nova@example.test' })
    await waitFor(() => expect(h.aoMudar).toBeTruthy())
    act(() => h.aoMudar!('USER_UPDATED', { user: { id: 'u1' } }))
    expect(qc.getQueryState(['auth-usuario'])?.isInvalidated).toBe(true)
  })

  it('SIGNED_OUT limpa o cache', async () => {
    const qc = montar()
    qc.setQueryData(['eu', 'u1'], { usuarioId: 'u1' })
    await waitFor(() => expect(h.aoMudar).toBeTruthy())
    act(() => h.aoMudar!('SIGNED_OUT', null))
    expect(qc.getQueryData(['eu', 'u1'])).toBeUndefined()
  })
})
