import type { ReactNode } from 'react'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider, type QueryKey } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ALCANCE_TOTAL, chaveAlcance, type Alcance } from '@/lib/alcance'
import type { Etapa } from '@/lib/tipos'

/**
 * Cada listagem do Funil, da tela de Leads e do Dashboard aplica o alcance do cargo na consulta e o põe na chave
 * (mudou o alcance, a consulta é outra).
 */

type Resposta = { data: unknown; error: null; count?: number }

const h = vi.hoisted(() => ({
  chamadas: [] as [string, unknown[]][],
  alcance: { leads: 'todos', funilIds: null } as Alcance,
  respostaFunis: [] as { id: string; nome: string }[],
}))

/** Builder falso do supabase-js: registra as chamadas; o `await` devolve lista vazia (ou os funis). */
function construtor(tabela: string): unknown {
  const b: Record<string | symbol, unknown> = new Proxy(
    {},
    {
      get(_alvo, prop) {
        if (prop === 'then') {
          const r: Resposta = { data: tabela === 'funis' ? h.respostaFunis : [], error: null, count: 0 }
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

vi.mock('@/lib/supabase', () => ({
  supabase: { from: (t: string) => (h.chamadas.push(['from', [t]]), construtor(t)) },
}))
vi.mock('@/lib/realtime', () => ({ useRealtime: vi.fn() }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, get: vi.fn(async () => ({})) } }
})
vi.mock('../auth/sessao', async (original) => {
  const real = await original<typeof import('../auth/sessao')>()
  return {
    ...real,
    useAlcance: () => h.alcance,
    useAlcanceLeads: () => ({ alcance: h.alcance, usuarioId: 'u1', chave: chaveAlcance(h.alcance) }),
  }
})

import { FILTROS_INICIAIS } from '../leads/filtros'
import { useLeads } from '../leads/hooks'
import { useDashboard, useFunisDashboard } from '../dashboard/dados'
import { useBuscaLeads } from '../negocios/busca-leads'
import {
  SEM_FILTROS,
  useColuna,
  useContagensEtapas,
  useContagensFunis,
  useNegociosTabela,
  useSomaColuna,
} from './hooks-quadro'

const ETAPAS = [{ id: 'e1', tipo: 'normal' }] as Pick<Etapa, 'id' | 'tipo'>[]
const RESTRITO_MEUS: Alcance = { leads: 'meus', funilIds: ['f1', 'f2'] }
const DOS_FUNIS: Alcance = { leads: 'funis', funilIds: ['f1'] }

function rodar<T>(hook: () => T) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  const r = renderHook(hook, { wrapper })
  const chaves = (): QueryKey[] => qc.getQueryCache().findAll().map((q) => q.queryKey)
  return { ...r, chaves }
}

const chamou = (metodo: string, ...args: unknown[]) =>
  h.chamadas.some(([m, a]) => m === metodo && JSON.stringify(a) === JSON.stringify(args))

/** As consultas que partem de `negocios`, com o nome para a mensagem do teste. */
const LISTAGENS_NEGOCIOS: [string, () => unknown][] = [
  ['coluna do quadro', () => useColuna('e1', SEM_FILTROS)],
  ['soma da coluna', () => useSomaColuna('e1', SEM_FILTROS)],
  ['contagens por funil', () => useContagensFunis(['f1'])],
  ['contagens por etapa (gráfico)', () => useContagensEtapas(['e1'], SEM_FILTROS)],
  ['tabela do funil', () => useNegociosTabela('f1', ETAPAS, SEM_FILTROS, 'contato_recente')],
]

beforeEach(() => {
  h.chamadas = []
  h.alcance = ALCANCE_TOTAL
  h.respostaFunis = []
})

describe('alcance nas listagens de negócios do Funil', () => {
  it.each(LISTAGENS_NEGOCIOS)('%s: funis do alcance e "meus leads" na consulta e na chave', async (_nome, hook) => {
    h.alcance = RESTRITO_MEUS
    const r = rodar(hook)
    await waitFor(() => expect(chamou('in', 'funil_id', ['f1', 'f2'])).toBe(true))
    expect(chamou('eq', 'lead.responsavel_id', 'u1')).toBe(true)
    expect(r.chaves().every((k) => k.includes('meus:f1,f2'))).toBe(true)
  })

  it.each(LISTAGENS_NEGOCIOS)('%s: alcance sem funil nenhum não lista nada', async (_nome, hook) => {
    h.alcance = { leads: 'todos', funilIds: [] }
    rodar(hook)
    await waitFor(() => expect(chamou('in', 'funil_id', ['00000000-0000-0000-0000-000000000000'])).toBe(true))
    expect(h.chamadas.some(([m, a]) => m === 'eq' && a[0] === 'lead.responsavel_id')).toBe(false)
  })

  it.each(LISTAGENS_NEGOCIOS)('%s: alcance total não filtra', async (_nome, hook) => {
    const r = rodar(hook)
    await waitFor(() => expect(h.chamadas.some(([m]) => m === 'from')).toBe(true))
    await waitFor(() => expect(h.chamadas.some(([m]) => m === 'range' || m === 'order' || m === 'eq')).toBe(true))
    expect(h.chamadas.some(([m, a]) => m === 'in' && a[0] === 'funil_id')).toBe(false)
    expect(h.chamadas.some(([m, a]) => m === 'eq' && a[0] === 'lead.responsavel_id')).toBe(false)
    expect(r.chaves().every((k) => k.includes('todos:*'))).toBe(true)
  })

  it('contagens por funil em "meus leads" trazem o embed do lead para filtrar', async () => {
    h.alcance = RESTRITO_MEUS
    rodar(() => useContagensFunis(['f1']))
    await waitFor(() => expect(chamou('eq', 'lead.responsavel_id', 'u1')).toBe(true))
    expect(h.chamadas.find(([m]) => m === 'select')?.[1][0]).toBe('id, lead:leads!inner(id)')
  })
})

describe('alcance na tela de Leads', () => {
  it('"dos funis": lead com algum negócio num funil do alcance; alcance na chave', async () => {
    h.alcance = DOS_FUNIS
    const r = rodar(() => useLeads(FILTROS_INICIAIS, 1))
    await waitFor(() => expect(chamou('in', 'alcance_negocio.funil_id', ['f1'])).toBe(true))
    expect(String(h.chamadas.find(([m]) => m === 'select')?.[1][0])).toContain('alcance_negocio:negocios!inner(funil_id)')
    expect(r.chaves()[0]).toContain('funis:f1')
  })

  it('"meus": atendente principal = o usuário, sem o embed de negócios', async () => {
    h.alcance = { leads: 'meus', funilIds: null }
    rodar(() => useLeads(FILTROS_INICIAIS, 1))
    await waitFor(() => expect(chamou('eq', 'responsavel_id', 'u1')).toBe(true))
    expect(String(h.chamadas.find(([m]) => m === 'select')?.[1][0])).not.toContain('alcance_negocio')
  })

  it('"dos funis" vendo todos os funis: só o embed (lead com algum negócio), sem lista de funis', async () => {
    h.alcance = { leads: 'funis', funilIds: null }
    rodar(() => useLeads(FILTROS_INICIAIS, 1))
    await waitFor(() => expect(h.chamadas.some(([m]) => m === 'range')).toBe(true))
    expect(String(h.chamadas.find(([m]) => m === 'select')?.[1][0])).toContain('alcance_negocio:negocios!inner(funil_id)')
    expect(h.chamadas.some(([m]) => m === 'in')).toBe(false)
  })

  it('alcance de funis com leads "todos": a tela de Leads não filtra', async () => {
    h.alcance = { leads: 'todos', funilIds: ['f1'] }
    const r = rodar(() => useLeads(FILTROS_INICIAIS, 1))
    await waitFor(() => expect(h.chamadas.some(([m]) => m === 'range')).toBe(true))
    expect(h.chamadas.some(([m, a]) => m === 'in' || (m === 'eq' && a[0] === 'responsavel_id'))).toBe(false)
    expect(r.chaves()[0]).toContain('todos:f1')
  })
})

describe('alcance na busca de lead do "Novo negócio"', () => {
  it('"dos funis": embed e funis do alcance na consulta; alcance na chave', async () => {
    h.alcance = DOS_FUNIS
    const r = rodar(() => useBuscaLeads('', true))
    await waitFor(() => expect(chamou('in', 'alcance_negocio.funil_id', ['f1'])).toBe(true))
    expect(h.chamadas.find(([m]) => m === 'select')?.[1][0]).toBe('id, nome, telefone, alcance_negocio:negocios!inner(funil_id)')
    expect(r.chaves()[0]).toEqual(['busca-leads-negocio', '', 'funis:f1'])
  })

  it('"meus": atendente principal; total: sem filtro', async () => {
    h.alcance = { leads: 'meus', funilIds: null }
    rodar(() => useBuscaLeads('', true))
    await waitFor(() => expect(chamou('eq', 'responsavel_id', 'u1')).toBe(true))

    h.chamadas = []
    h.alcance = ALCANCE_TOTAL
    const r = rodar(() => useBuscaLeads('', true))
    await waitFor(() => expect(h.chamadas.some(([m]) => m === 'limit')).toBe(true))
    expect(h.chamadas.find(([m]) => m === 'select')?.[1][0]).toBe('id, nome, telefone')
    expect(h.chamadas.some(([m]) => m === 'in' || m === 'eq')).toBe(false)
    expect(r.chaves()[0]).toEqual(['busca-leads-negocio', '', 'todos:*'])
  })
})

describe('alcance no Dashboard', () => {
  it('o filtro de funis mostra só os do alcance; o alcance entra nas chaves', async () => {
    h.alcance = { leads: 'todos', funilIds: ['f2'] }
    h.respostaFunis = [
      { id: 'f1', nome: 'Vendas' },
      { id: 'f2', nome: 'Pós-venda' },
    ]
    const funis = rodar(() => useFunisDashboard())
    await waitFor(() => expect(funis.result.current.data).toEqual([{ id: 'f2', nome: 'Pós-venda' }]))
    expect(funis.chaves()[0]).toEqual(['dashboard', 'funis', 'todos:f2'])

    const periodo = { inicio: new Date('2026-12-01T03:00:00Z'), fim: new Date('2026-12-10T03:00:00Z') }
    const dash = rodar(() => useDashboard(periodo as never, null))
    await waitFor(() => expect(dash.chaves()).toHaveLength(1))
    expect(dash.chaves()[0]?.at(-1)).toBe('todos:f2')
  })
})
