import type { ReactNode } from 'react'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Etapa } from '@/lib/tipos'

type Resposta = { data: unknown; error: null; count?: number }

const h = vi.hoisted(() => ({ respostas: [] as Resposta[], chamadas: [] as [string, unknown[]][] }))

/** Builder falso do supabase-js: registra as chamadas; cada `await` consome uma resposta. */
function construtor(): unknown {
  const b: Record<string | symbol, unknown> = new Proxy(
    {},
    {
      get(_alvo, prop) {
        if (prop === 'then') {
          const r = h.respostas.shift() ?? { data: [], error: null, count: 0 }
          return (ok: (v: Resposta) => unknown, falha: (e: unknown) => unknown) => Promise.resolve(r).then(ok, falha)
        }
        return (...args: unknown[]) => {
          h.chamadas.push([String(prop), args])
          return b
        }
      },
    },
  )
  return b
}

vi.mock('@/lib/supabase', () => ({ supabase: { from: (t: string) => (h.chamadas.push(['from', [t]]), construtor()) } }))
vi.mock('@/lib/realtime', () => ({ useRealtime: vi.fn() }))

import { SEM_FILTROS, useNegociosTabela, type FiltrosQuadro } from './hooks-quadro'

const etapas = [
  { id: 'a', tipo: 'normal' },
  { id: 'b', tipo: 'normal' },
  { id: 'g', tipo: 'ganho' },
  { id: 'p', tipo: 'perdido' },
] as Pick<Etapa, 'id' | 'tipo'>[]

function montar(filtros: FiltrosQuadro = SEM_FILTROS) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  const r = renderHook(() => useNegociosTabela('f1', etapas, filtros, 'contato_recente'), { wrapper })
  return Object.assign(r, { qc })
}

beforeEach(() => {
  h.respostas = []
  h.chamadas = []
})

describe('useNegociosTabela', () => {
  it('lê os negócios do funil, sem filtrar etapa quando não há situação', async () => {
    h.respostas = [{ data: [], error: null, count: 0 }]
    const r = montar()
    await waitFor(() => expect(r.result.current.isSuccess).toBe(true))
    expect(h.chamadas).toContainEqual(['from', ['negocios']])
    expect(h.chamadas).toContainEqual(['eq', ['funil_id', 'f1']])
    expect(h.chamadas.some(([m, a]) => m === 'in' && a[0] === 'etapa_id')).toBe(false)
    expect(r.result.current.data?.pages[0]?.total).toBe(0)
  })

  it('situação filtra a consulta pelas etapas daquele tipo e entra na chave', async () => {
    h.respostas = [{ data: [], error: null, count: 3 }]
    const r = montar({ ...SEM_FILTROS, situacao: 'abertos' })
    await waitFor(() => expect(r.result.current.isSuccess).toBe(true))
    expect(h.chamadas).toContainEqual(['eq', ['funil_id', 'f1']])
    expect(h.chamadas).toContainEqual(['in', ['etapa_id', ['a', 'b']]])
    expect(r.result.current.data?.pages[0]?.total).toBe(3)
    const chave = r.qc.getQueryCache().findAll({ queryKey: ['funil-leads'] })[0]!.queryKey
    expect(chave).toContain('abertos')

    h.chamadas = []
    h.respostas = [{ data: [], error: null, count: 1 }]
    const g = montar({ ...SEM_FILTROS, situacao: 'ganhos' })
    await waitFor(() => expect(g.result.current.isSuccess).toBe(true))
    expect(h.chamadas).toContainEqual(['in', ['etapa_id', ['g']]])
  })
})
