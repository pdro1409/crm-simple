import type { ReactNode } from 'react'
import { renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useEuTempoReal } from './sessao'

type Assinatura = { tabela: string; aoMudar: () => void; opcoes: { filtro?: string; aoReconectar?: () => void } }

const h = vi.hoisted(() => ({
  assinaturas: [] as Assinatura[],
  ouvinte: null as ((caminho: string) => void) | null,
  cancelar: vi.fn(),
}))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/realtime', () => ({
  useRealtime: (tabela: string, aoMudar: () => void, opcoes: Assinatura['opcoes']) => {
    h.assinaturas.push({ tabela, aoMudar, opcoes })
  },
}))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return {
    ...real,
    aoProibido: (o: (caminho: string) => void) => {
      h.ouvinte = o
      return h.cancelar
    },
  }
})

function montar() {
  const qc = new QueryClient()
  const invalidar = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue()
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  const r = renderHook(() => useEuTempoReal({ cargo: { id: 'cg-1', nome: 'Atendente', acessoTotal: false } }), { wrapper })
  const chaves = () => invalidar.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey))
  return { ...r, invalidar, chaves }
}

const REVALIDADAS = ['["eu"]', '["eu-permissoes"]', '["conversas"]', '["funil-leads"]', '["leads"]']

beforeEach(() => {
  h.assinaturas = []
  h.ouvinte = null
  h.cancelar.mockReset()
})

describe('useEuTempoReal', () => {
  it('assina só `cargos`, filtrado pelo meu cargo (nunca `membros`)', () => {
    montar()
    const tabelas = new Set(h.assinaturas.map((a) => a.tabela))
    expect([...tabelas]).toEqual(['cargos'])
    expect(h.assinaturas[0]?.opcoes.filtro).toBe('id=eq.cg-1')
  })

  it('mudança no meu cargo revalida eu, permissões e as listas que dependem delas', () => {
    const { chaves } = montar()
    h.assinaturas[0]?.aoMudar()
    expect(chaves()).toEqual(REVALIDADAS)
  })

  it('403 em outra rota revalida', () => {
    const { chaves } = montar()
    h.ouvinte?.('/api/leads/l1/mover')
    expect(chaves()).toEqual(REVALIDADAS)
  })

  it.each(['/api/eu', '/api/eu/permissoes'])('403 em %s não revalida (evita laço)', (caminho) => {
    const { invalidar } = montar()
    h.ouvinte?.(caminho)
    expect(invalidar).not.toHaveBeenCalled()
  })

  it('para de ouvir ao desmontar', () => {
    const { unmount } = montar()
    unmount()
    expect(h.cancelar).toHaveBeenCalled()
  })
})
