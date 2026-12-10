import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider, type InfiniteData, type QueryKey } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Assinatura = { filtro: Record<string, unknown>; handler: (p: unknown) => void }

const h = vi.hoisted(() => ({ assinaturas: [] as Assinatura[], post: vi.fn(), leads: 'todos' as 'todos' | 'meus' }))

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

vi.mock('../auth/sessao', async (original) => ({
  ...(await original<typeof import('../auth/sessao')>()),
  useAlcanceLeads: () => ({ alcance: { leads: h.leads, funilIds: null }, usuarioId: 'u1', chave: h.leads }),
}))

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import {
  chaveColuna,
  chaveSoma,
  SEM_FILTROS,
  updateMudaSoma,
  useMoverCard,
  useQuadroTempoReal,
  type CardNegocio,
  type PaginaColuna,
} from './hooks-quadro'
import { chaveFiltros } from './filtros-funil'

type Dados = InfiniteData<PaginaColuna, number>

const card = (id: string, etapa: string, extra: Partial<CardNegocio> = {}): CardNegocio => ({
  id,
  lead_id: id,
  etapa_id: etapa,
  funil_id: 'f',
  titulo: null,
  valor: null,
  ultima_mensagem_em: null,
  lead: { id, nome: id, telefone: '5511999999999', ultima_mensagem_em: null, lead_tags: [], foto_path: null, conversas: [] },
  ...extra,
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

const mover = (negocioId: string) => ({ negocioId, leadId: negocioId, de: 'e1', para: 'e2', funilId: 'f', funilNome: 'Vendas', etapaNome: 'E2' })

beforeEach(() => {
  h.assinaturas = []
  h.post.mockReset()
  h.leads = 'todos'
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

  it('move pela rota do negócio', async () => {
    const { r } = montar()
    h.post.mockResolvedValue({})
    await act(async () => {
      await r.result.current.mutateAsync(mover('a'))
    })
    expect(h.post).toHaveBeenCalledWith('/api/negocios/a/mover', { etapaId: 'e2' })
  })

  it('coluna ordenada por nome: o card movido entra no lugar pelo nome (a ordem vem da chave)', async () => {
    const { qc, r, ids } = montar()
    const KNOME = chaveColuna('e2', SEM_FILTROS, 'nome')
    // O nome é o do lead do negócio.
    const comNome = (id: string, etapa: string, nome: string): CardNegocio => {
      const c = card(id, etapa)
      return { ...c, lead: { ...c.lead, nome } }
    }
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

  it('negócio novo ou movido por outra pessoa recarrega as colunas; DELETE de negócio desconhecido não', async () => {
    vi.useFakeTimers()
    const { emitir, invalida } = montar()
    emitir('negocios', { eventType: 'DELETE', new: {}, old: { id: 'fora-do-quadro' } })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    expect(invalida(K1)).toBe(false)

    emitir('negocios', { eventType: 'INSERT', new: { id: 'novo', etapa_id: 'e1' }, old: {} })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
    expect(invalida(K1)).toBe(true)
    expect(invalida(K2)).toBe(true)
  })

  it.each(['leads', 'conversas'])(
    'UPDATE em %s fora do cache: ignora com leads "todos"; com "meus leads" recarrega tudo',
    async (tabela) => {
      vi.useFakeTimers()
      const fora = { eventType: 'UPDATE', new: { id: 'fora-do-quadro', responsavel_id: 'u1' }, old: {} }
      const todos = montar()
      todos.emitir(tabela, fora)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(600)
      })
      expect(todos.invalida(K1)).toBe(false)

      h.assinaturas = []
      h.leads = 'meus'
      const meus = montar()
      meus.emitir(tabela, fora)
      await act(async () => {
        await vi.advanceTimersByTimeAsync(600)
      })
      expect(meus.invalida(K1)).toBe(true)
      expect(meus.invalida(K2)).toBe(true)
    },
  )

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

describe('somas da coluna no Realtime', () => {
  const S1 = chaveSoma('e1', SEM_FILTROS)
  const S1_PARADOS = chaveSoma('e1', { ...SEM_FILTROS, semInteracaoDias: 7 })
  const S1_BUSCA = chaveSoma('e1', { ...SEM_FILTROS, busca: 'ana' })
  const C = ['funil-contagens', ['f']]

  function comSomas() {
    const m = montar()
    for (const k of [S1, S1_PARADOS, S1_BUSCA, C]) m.qc.setQueryData(k, 0)
    return m
  }
  const esperar = async () => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600)
    })
  }

  it('UPDATE que só muda a última mensagem: recarrega as colunas, não as somas (fora "sem interação")', async () => {
    vi.useFakeTimers()
    const { emitir, invalida } = comSomas()
    emitir('negocios', {
      eventType: 'UPDATE',
      new: { id: 'a', etapa_id: 'e1', valor: null, ultima_mensagem_em: '2026-12-09T10:00:00Z' },
      old: { id: 'a' },
    })
    await esperar()
    expect(invalida(K1)).toBe(true)
    expect(invalida(S1)).toBe(false)
    expect(invalida(S1_BUSCA)).toBe(false)
    expect(invalida(C)).toBe(false)
    expect(invalida(S1_PARADOS)).toBe(true)
  })

  it('UPDATE de valor ou de etapa recarrega as somas e as contagens', async () => {
    vi.useFakeTimers()
    const { emitir, invalida } = comSomas()
    emitir('negocios', { eventType: 'UPDATE', new: { id: 'a', etapa_id: 'e1', valor: 1500 }, old: { id: 'a' } })
    await esperar()
    expect(invalida(S1)).toBe(true)
    expect(invalida(C)).toBe(true)
  })

  it('UPDATE de negócio fora do cache recarrega as somas (por segurança)', async () => {
    vi.useFakeTimers()
    const { emitir, invalida } = comSomas()
    emitir('negocios', { eventType: 'UPDATE', new: { id: 'desconhecido', etapa_id: 'e1', valor: null }, old: {} })
    await esperar()
    expect(invalida(S1)).toBe(true)
  })

  it('INSERT e DELETE de negócio conhecido recarregam as somas', async () => {
    vi.useFakeTimers()
    const um = comSomas()
    um.emitir('negocios', { eventType: 'INSERT', new: { id: 'novo', etapa_id: 'e1', valor: 10 }, old: {} })
    await esperar()
    expect(um.invalida(S1)).toBe(true)

    h.assinaturas = []
    const dois = comSomas()
    dois.emitir('negocios', { eventType: 'DELETE', new: {}, old: { id: 'a' } })
    await esperar()
    expect(dois.invalida(S1)).toBe(true)
  })

  it('DELETE de negócio fora do cache recarrega as somas e as contagens, não as colunas', async () => {
    vi.useFakeTimers()
    const { emitir, invalida } = comSomas()
    emitir('negocios', { eventType: 'DELETE', new: {}, old: { id: 'fora-do-quadro' } })
    await esperar()
    expect(invalida(K1)).toBe(false)
    expect(invalida(S1)).toBe(true)
    expect(invalida(C)).toBe(true)
  })

  it('tag de lead fora do cache recarrega as contagens filtradas por ela', async () => {
    vi.useFakeTimers()
    const { qc, emitir, invalida } = comSomas()
    const CTAG = ['funil-contagens', 'etapas', ['e1'], ...chaveFiltros({ ...SEM_FILTROS, tagId: 'tag-vip' })]
    const COUTRA = ['funil-contagens', 'etapas', ['e1'], ...chaveFiltros({ ...SEM_FILTROS, tagId: 'outra' })]
    qc.setQueryData(CTAG, {})
    qc.setQueryData(COUTRA, {})
    emitir('lead_tags', { eventType: 'DELETE', new: {}, old: { lead_id: 'novo', tag_id: 'tag-vip' } })
    await esperar()
    expect(invalida(CTAG)).toBe(true)
    expect(invalida(COUTRA)).toBe(false)
    expect(invalida(C)).toBe(false)
    expect(invalida(K1)).toBe(false)
  })

  it('mudança no lead de um card só recarrega as somas com busca', async () => {
    vi.useFakeTimers()
    const { emitir, invalida } = comSomas()
    emitir('leads', { eventType: 'UPDATE', new: { id: 'a', nome: 'Ana' }, old: {} })
    await esperar()
    expect(invalida(K1)).toBe(true)
    expect(invalida(S1)).toBe(false)
    expect(invalida(S1_BUSCA)).toBe(true)
  })
})

describe('updateMudaSoma', () => {
  it('compara valor (número ou texto) e etapa com as cópias do cache', () => {
    const c = [card('a', 'e1', { valor: 100 })]
    expect(updateMudaSoma(c, { etapa_id: 'e1', valor: 100 })).toBe(false)
    expect(updateMudaSoma(c, { etapa_id: 'e1', valor: '100.00' })).toBe(false)
    expect(updateMudaSoma(c, { etapa_id: 'e1', valor: 100.5 })).toBe(true)
    expect(updateMudaSoma(c, { etapa_id: 'e1', valor: null })).toBe(true)
    expect(updateMudaSoma(c, { etapa_id: 'e2', valor: 100 })).toBe(true)
    expect(updateMudaSoma([card('a', 'e1')], { etapa_id: 'e1', valor: null })).toBe(false)
    expect(updateMudaSoma([], { etapa_id: 'e1', valor: null })).toBe(true)
  })
})
