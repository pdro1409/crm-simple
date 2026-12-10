import type { ReactNode } from 'react'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'

type Resposta = { data: unknown; error: null }

const h = vi.hoisted(() => ({ respostas: [] as Resposta[], chamadas: [] as [string, unknown[]][] }))

/** Builder falso do supabase-js: registra as chamadas; cada `await` consome uma resposta. */
function construtor(): unknown {
  const b: Record<string | symbol, unknown> = new Proxy(
    {},
    {
      get(_alvo, prop) {
        if (prop === 'then') {
          const r = h.respostas.shift() ?? { data: [], error: null }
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

import { SEM_FILTROS, useSomaColuna } from './hooks-quadro'

function montar(filtros = SEM_FILTROS) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  return renderHook(() => useSomaColuna('e1', filtros), { wrapper })
}

describe('useSomaColuna (soma em R$ da coluna)', () => {
  it('lê os valores dos negócios da etapa (com valor) e soma em centavos', async () => {
    h.respostas = [{ data: [{ valor: 0.1 }, { valor: 0.2 }, { valor: 1500 }], error: null }]
    h.chamadas = []
    const r = montar()
    await waitFor(() => expect(r.result.current.data).toBe(1500.3))
    expect(h.chamadas).toContainEqual(['from', ['negocios']])
    expect(h.chamadas).toContainEqual(['eq', ['etapa_id', 'e1']])
    expect(h.chamadas).toContainEqual(['not', ['valor', 'is', null]])
    expect(h.chamadas).toContainEqual(['select', ['valor, lead:leads!inner(id)']])
  })

  it('pagina de 1000 em 1000 até acabar', async () => {
    h.respostas = [
      { data: Array.from({ length: 1000 }, () => ({ valor: 1 })), error: null },
      { data: [{ valor: 2.5 }], error: null },
    ]
    h.chamadas = []
    const r = montar()
    await waitFor(() => expect(r.result.current.data).toBe(1002.5))
    expect(h.chamadas.filter(([m]) => m === 'range').map(([, a]) => a)).toEqual([
      [0, 999],
      [1000, 1999],
    ])
  })

  it('os filtros do lead valem na soma', async () => {
    h.respostas = [{ data: [], error: null }]
    h.chamadas = []
    const r = montar({ ...SEM_FILTROS, tagId: 't1' })
    await waitFor(() => expect(r.result.current.data).toBe(0))
    expect(h.chamadas).toContainEqual(['eq', ['lead.filtro_tag.tag_id', 't1']])
  })
})
