import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider, type InfiniteData, type QueryKey } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Assinatura = { filtro: Record<string, unknown>; handler: (p: unknown) => void }

const h = vi.hoisted(() => ({ assinaturas: [] as Assinatura[], post: vi.fn() }))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    channel: () => {
      const canal = {
        on: (_t: string, filtro: Record<string, unknown>, handler: (p: unknown) => void) => {
          h.assinaturas.push({ filtro, handler })
          return canal
        },
        subscribe: () => canal,
      }
      return canal
    },
    removeChannel: () => Promise.resolve('ok'),
  },
}))

vi.mock('@/lib/api', () => ({
  api: { post: h.post },
  mensagemDeErro: (e: unknown) => String(e),
}))

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { chaveColuna, SEM_FILTROS, useMoverCard, useQuadroTempoReal, type CardLead, type PaginaColuna } from './hooks-quadro'

type Dados = InfiniteData<PaginaColuna, number>

const card = (id: string, etapa: string): CardLead => ({
  id,
  nome: id,
  telefone: '5511999999999',
  etapa_id: etapa,
  funil_id: 'f',
  ultima_mensagem_em: null,
  lead_tags: [],
  foto_path: null,
  conversas: [],
})

const coluna = (etapa: string, ids: string[]): Dados => ({
  pages: [{ itens: ids.map((id) => card(id, etapa)), total: ids.length }],
  pageParams: [0],
})

const K1 = chaveColuna('e1', SEM_FILTROS)
const K2 = chaveColuna('e2', SEM_FILTROS)
const K3 = chaveColuna('e3', SEM_FILTROS)
const KTAG = chaveColuna('e1', { ...SEM_FILTROS, tagId: 'tag-vip' })

/** Promessa controlada de fora (resolve/reject quando o teste quiser). */
function adiada() {
  let resolver!: (v: unknown) => void
  let rejeitar!: (e: unknown) => void
  const promessa = new Promise((res, rej) => {
    resolver = res
    rejeitar = rej
  })
  return { promessa, resolver, rejeitar }
}

function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  qc.setQueryData(K1, coluna('e1', ['a', 'b', 'c']))
  qc.setQueryData(K2, coluna('e2', ['x']))
  qc.setQueryData(K3, coluna('e3', ['z']))
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  const r = renderHook(
    () => {
      useQuadroTempoReal()
      return useMoverCard()
    },
    { wrapper },
  )
  const ids = (k: QueryKey) => qc.getQueryData<Dados>(k)!.pages.flatMap((p) => p.itens).map((l) => l.id)
  const total = (k: QueryKey) => qc.getQueryData<Dados>(k)!.pages[0]!.total
  const invalida = (k: QueryKey) => qc.getQueryState(k)?.isInvalidated ?? false
  const emitir = (tabela: string, p: Record<string, unknown>) => {
    for (const a of h.assinaturas) if (a.filtro.table === tabela) a.handler(p)
  }
  return { qc, r, ids, total, invalida, emitir }
}

const mover = (leadId: string) => ({ leadId, de: 'e1', para: 'e2', funilId: 'f', funilNome: 'Vendas', etapaNome: 'E2' })

beforeEach(() => {
  h.assinaturas = []
  h.post.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useMoverCard', () => {
  it('API falhando: desfaz só o card deste movimento, sem apagar o movimento de outro card', async () => {
    const { r, ids, total } = montar()
    const falha = adiada()
    const sucesso = adiada()
    h.post.mockImplementation((rota: string) => (rota.includes('/a/') ? falha.promessa : sucesso.promessa))

    await act(async () => {
      r.result.current.mutate(mover('a'))
    })
    await act(async () => {
      r.result.current.mutate(mover('b'))
    })
    expect(ids(K1)).toEqual(['c'])
    // Sem contato nenhum, a ordem padrão desempata pelo id.
    expect(ids(K2)).toEqual(['a', 'b', 'x'])

    await act(async () => {
      falha.rejeitar(new Error('500'))
      await falha.promessa.catch(() => {})
    })
    // "a" volta para a posição de origem; "b" continua movido.
    expect(ids(K1)).toEqual(['a', 'c'])
    expect(total(K1)).toBe(2)
    expect(ids(K2)).toEqual(['b', 'x'])
    expect(total(K2)).toBe(2)

    await act(async () => {
      sucesso.resolver({})
      await sucesso.promessa
    })
    expect(ids(K1)).toEqual(['a', 'c'])
    expect(ids(K2)).toEqual(['b', 'x'])
  })

  it('coluna ordenada por nome: o card movido entra no lugar pelo nome (a ordem vem da chave)', async () => {
    const { qc, r, ids } = montar()
    const KNOME = chaveColuna('e2', SEM_FILTROS, 'nome')
    const comNome = (id: string, etapa: string, nome: string): CardLead => ({ ...card(id, etapa), nome })
    qc.setQueryData<Dados>(K1, {
      pages: [{ itens: [comNome('z9', 'e1', 'Bruno')], total: 1 }],
      pageParams: [0],
    })
    qc.setQueryData<Dados>(KNOME, {
      pages: [{ itens: [comNome('x1', 'e2', 'Ana'), comNome('x2', 'e2', 'Carla')], total: 2 }],
      pageParams: [0],
    })
    h.post.mockReturnValue(new Promise(() => {}))

    await act(async () => {
      r.result.current.mutate(mover('z9'))
    })
    // Pelo id (ordem padrão) "z9" iria para o fim; pelo nome, Bruno fica entre Ana e Carla.
    expect(ids(KNOME)).toEqual(['x1', 'z9', 'x2'])
  })

  it('ao terminar, invalida as colunas de origem e de destino (e só elas)', async () => {
    const { r, invalida } = montar()
    h.post.mockRejectedValue(new Error('500'))
    await act(async () => {
      await r.result.current.mutateAsync(mover('a')).catch(() => {})
    })
    expect(invalida(K1)).toBe(true)
    expect(invalida(K2)).toBe(true)
    expect(invalida(K3)).toBe(false)
  })
})

describe('useQuadroTempoReal', () => {
  it('não recarrega as colunas enquanto um card está sendo movido; recarrega depois', async () => {
    vi.useFakeTimers()
    const { qc, r, emitir, invalida } = montar()
    const pendente = adiada()
    h.post.mockReturnValue(pendente.promessa)
    await act(async () => {
      r.result.current.mutate({ ...mover('a'), de: 'e3', para: 'e3' })
    })
    // Nenhuma coluna invalidada pelo próprio movimento ainda (ele não terminou).
    expect(invalida(K1)).toBe(false)

    emitir('leads', { eventType: 'UPDATE', new: { id: 'a' }, old: {} })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000)
    })
    expect(invalida(K1)).toBe(false)
    expect(qc.isMutating()).toBe(1)

    await act(async () => {
      pendente.resolver({})
      await pendente.promessa
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    expect(invalida(K1)).toBe(true)
  })

  it('tag nova num lead fora do cache invalida só as colunas filtradas por aquela tag', async () => {
    vi.useFakeTimers()
    const { qc, emitir, invalida } = montar()
    qc.setQueryData(KTAG, coluna('e1', ['a']))

    // Tag de outra variante que não existe no cache: nada acontece.
    emitir('lead_tags', { eventType: 'INSERT', new: { lead_id: 'novo', tag_id: 'outra' }, old: {} })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    expect(invalida(KTAG)).toBe(false)
    expect(invalida(K1)).toBe(false)

    emitir('lead_tags', { eventType: 'INSERT', new: { lead_id: 'novo', tag_id: 'tag-vip' }, old: {} })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    expect(invalida(KTAG)).toBe(true)
    expect(invalida(K1)).toBe(false)
    expect(invalida(K2)).toBe(false)
  })
})
