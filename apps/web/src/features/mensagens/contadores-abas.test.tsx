import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

type Chamada = [string, ...unknown[]]
const h = vi.hoisted(() => ({ consultas: [] as { chamadas: [string, ...unknown[]][] }[] }))

/** Builder falso do supabase-js: grava as chamadas e devolve uma contagem que depende da aba. */
function construtor() {
  const registro = { chamadas: [] as Chamada[] }
  h.consultas.push(registro)
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'neq', 'is', 'not', 'in', 'gt', 'gte', 'lt', 'or', 'abortSignal', 'order', 'range', 'limit']) {
    q[m] = (...args: unknown[]) => {
      registro.chamadas.push([m, ...args])
      return q
    }
  }
  q.then = (ok: (r: unknown) => unknown) => {
    const situacao = registro.chamadas.find((c) => c[0] === 'eq' && c[1] === 'situacao')?.[2]
    const falha = registro.chamadas.some((c) => c[0] === 'eq' && c[1] === 'com_falha')
    const count = falha ? 2 : situacao === 'arquivada' ? 9 : situacao === 'finalizada' ? 5 : 1
    return Promise.resolve({ count, error: null }).then(ok)
  }
  return q
}

vi.mock('@/lib/supabase', () => ({ supabase: { from: () => construtor() } }))
vi.mock('../ficha/hooks', () => ({ leadIdPorDocumento: async () => null }))

import { FILTROS_INICIAIS } from './filtros'
import { CHAVE_CONTADORES, useContadoresAbas } from './hooks-conversas'

function embrulho(qc: QueryClient) {
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
}

describe('useContadoresAbas', () => {
  it('um count exato (head) por aba, em paralelo, com os mesmos filtros e o escopo', async () => {
    h.consultas = []
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const filtros = { ...FILTROS_INICIAIS, escopo: 'minhas' as const, status: 'nao_lidas' as const }
    const { result } = renderHook(() => useContadoresAbas(filtros, 'u1'), { wrapper: embrulho(qc) })
    await waitFor(() => expect(result.current.isError ? result.current.error : result.current.data).toBeDefined())
    expect(result.current.error).toBeNull()
    expect(result.current.data).toEqual({
      em_atendimento: 1,
      na_fila: 1,
      em_espera: 1,
      em_automacao: 1,
      finalizadas: 5,
      com_falha: 2,
      arquivadas: 9,
    })
    expect(h.consultas).toHaveLength(7)
    for (const c of h.consultas) {
      const select = c.chamadas.find((x) => x[0] === 'select')!
      expect(select[2]).toEqual({ count: 'exact', head: true })
      // O filtro do painel vale em todas as abas.
      expect(c.chamadas).toContainEqual(['gt', 'nao_lidas', 0])
    }
    const minhas = h.consultas.filter((c) =>
      c.chamadas.some(
        (x) =>
          (x[0] === 'eq' && (x[1] === 'responsavel_id' || x[1] === 'ultimo_responsavel_id') && x[2] === 'u1') ||
          (x[0] === 'or' && String(x[1]).startsWith('responsavel_id.eq.u1,')),
      ),
    )
    // Minhas em todas menos Na fila e Em automação, o mesmo da lista (Finalizadas e Arquivadas: último responsável).
    expect(minhas).toHaveLength(5)
    const espera = h.consultas.find((c) => c.chamadas.some((x) => x[0] === 'eq' && x[1] === 'situacao' && x[2] === 'em_espera'))!
    expect(espera.chamadas).toContainEqual(['or', 'responsavel_id.eq.u1,responsavel_id.is.null'])
    expect(qc.getQueryCache().findAll({ queryKey: [CHAVE_CONTADORES] })).toHaveLength(1)
  })

  it('a aba atual não muda a chave (trocar de aba não reconta)', () => {
    const qc = new QueryClient()
    renderHook(() => useContadoresAbas({ ...FILTROS_INICIAIS, aba: 'na_fila' }, 'u1'), { wrapper: embrulho(qc) })
    renderHook(() => useContadoresAbas({ ...FILTROS_INICIAIS, aba: 'arquivadas' }, 'u1'), { wrapper: embrulho(qc) })
    expect(qc.getQueryCache().findAll({ queryKey: [CHAVE_CONTADORES] })).toHaveLength(1)
  })
})
