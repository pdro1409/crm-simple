import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

type Assinatura = { tabela: string; aoMudar: (p: { old?: unknown; new?: unknown }) => void; eventos?: string[] }

const h = vi.hoisted(() => ({
  assinaturas: [] as Assinatura[],
  respostas: [] as { data: unknown; error: null }[],
}))

function construtor(): unknown {
  const b: Record<string | symbol, unknown> = new Proxy(
    {},
    {
      get(_alvo, prop) {
        if (prop === 'then') {
          const r = h.respostas.shift() ?? { data: null, error: null }
          return (ok: (v: unknown) => unknown, falha: (e: unknown) => unknown) => Promise.resolve(r).then(ok, falha)
        }
        return () => b
      },
    },
  )
  return b
}

vi.mock('@/lib/supabase', () => ({ supabase: { from: () => construtor() } }))
vi.mock('@/lib/realtime', () => ({
  useRealtime: (tabela: string, aoMudar: Assinatura['aoMudar'], opcoes: { eventos?: string[] } = {}) => {
    h.assinaturas.push({ tabela, aoMudar, eventos: opcoes.eventos })
  },
}))

import { useNegocio } from './hooks'

describe('useNegocio', () => {
  it('DELETE do negócio aberto recarrega o detalhe (vira "não encontrado"); DELETE de outro não', async () => {
    h.respostas = [{ data: { id: 'n1' }, error: null }]
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useNegocio('n1'), { wrapper })
    await waitFor(() => expect(result.current.data).toEqual({ id: 'n1' }))

    const exclusao = h.assinaturas.find((a) => a.tabela === 'negocios' && a.eventos?.includes('DELETE'))
    expect(exclusao).toBeDefined()

    const invalidar = vi.spyOn(qc, 'invalidateQueries')
    exclusao!.aoMudar({ old: { id: 'outro' } })
    expect(invalidar).not.toHaveBeenCalled()

    h.respostas = [{ data: null, error: null }]
    exclusao!.aoMudar({ old: { id: 'n1' } })
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['negocio', 'n1'] })
    await waitFor(() => expect(result.current.data).toBeNull())
  })
})
