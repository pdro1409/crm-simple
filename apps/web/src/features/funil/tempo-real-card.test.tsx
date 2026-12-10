import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { invalidarDetalhesNegocio, useCardNegocioTempoReal } from './tempo-real-card'

type Assinatura = { tabela: string; aoMudar: (p: unknown) => void; opcoes: { aoReconectar?: () => void } }

const h = vi.hoisted(() => ({ assinaturas: [] as Assinatura[] }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/realtime', () => ({
  useRealtime: (tabela: string, aoMudar: (p: unknown) => void, opcoes: Assinatura['opcoes'] = {}) => {
    h.assinaturas.push({ tabela, aoMudar, opcoes })
  },
}))

/** Última assinatura da tabela (o hook re-renderiza e assina de novo). */
const disparar = (tabela: string, payload: unknown) => {
  const a = h.assinaturas.filter((x) => x.tabela === tabela).at(-1)
  if (!a) throw new Error(`sem assinatura de ${tabela}`)
  act(() => a.aoMudar(payload))
}

function montar(opcoes?: Parameters<typeof useCardNegocioTempoReal>[0]) {
  const qc = new QueryClient()
  // Quadro com o negócio n1; painel de n1 e de n2; campos do funil f1; catálogo.
  qc.setQueryData(['funil-leads', 'e1'], { pages: [{ itens: [{ id: 'n1' }] }], pageParams: [0] })
  for (const k of [['negocio', 'n1'], ['negocio-itens', 'n1'], ['negocio', 'n2'], ['funil-campos', 'f1'], ['produtos'], ['tags']]) {
    qc.setQueryData(k, {})
  }
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  renderHook(() => useCardNegocioTempoReal(opcoes), { wrapper })
  const invalidadas = () =>
    qc
      .getQueryCache()
      .findAll()
      .filter((q) => q.state.isInvalidated)
      .map((q) => JSON.stringify(q.queryKey))
      .sort()
  return { qc, invalidadas }
}

beforeEach(() => {
  vi.useFakeTimers()
  h.assinaturas = []
})
afterEach(() => vi.useRealTimers())

describe('useCardNegocioTempoReal', () => {
  it('assina as cinco tabelas novas', () => {
    montar()
    expect(new Set(h.assinaturas.map((a) => a.tabela))).toEqual(
      new Set(['negocio_itens', 'negocio_atividades', 'negocio_campo_valores', 'produtos', 'funil_campos']),
    )
  })

  it('item de negócio no quadro: recarrega as colunas e só o painel daquele negócio, depois de 500 ms', () => {
    const { invalidadas } = montar()
    disparar('negocio_itens', { eventType: 'INSERT', new: { id: 'i1', negocio_id: 'n1' }, old: {} })
    expect(invalidadas()).toEqual([])
    act(() => vi.advanceTimersByTime(500))
    expect(invalidadas()).toEqual(['["funil-leads","e1"]', '["negocio","n1"]', '["negocio-itens","n1"]'])
  })

  it('atividade de negócio fora do quadro: só o painel dele', () => {
    const { invalidadas } = montar()
    disparar('negocio_atividades', { eventType: 'UPDATE', new: { id: 'a1', negocio_id: 'n2' }, old: {} })
    act(() => vi.advanceTimersByTime(500))
    expect(invalidadas()).toEqual(['["negocio","n2"]'])
  })

  it('DELETE só com o id que não está em cache (outra conta): não recarrega nada', () => {
    const { invalidadas } = montar()
    disparar('negocio_atividades', { eventType: 'DELETE', new: {}, old: { id: 'a-desconhecida' } })
    disparar('negocio_itens', { eventType: 'DELETE', new: {}, old: { id: 'i-desconhecido' } })
    disparar('produtos', { eventType: 'DELETE', new: {}, old: { id: 'p-desconhecido' } })
    disparar('funil_campos', { eventType: 'DELETE', new: {}, old: { id: 'c-desconhecido' } })
    act(() => vi.advanceTimersByTime(500))
    expect(invalidadas()).toEqual([])
  })

  it('DELETE de item no painel aberto: recarrega só o painel daquele negócio', () => {
    const { qc, invalidadas } = montar()
    qc.setQueryData(['negocio-itens', 'n2'], [{ id: 'i9', negocio_id: 'n2' }])
    disparar('negocio_itens', { eventType: 'DELETE', new: {}, old: { id: 'i9' } })
    act(() => vi.advanceTimersByTime(500))
    expect(invalidadas()).toEqual(['["negocio","n2"]', '["negocio-itens","n2"]'])
  })

  it('DELETE de atividade que aparece no card: recarrega as colunas', () => {
    const { qc, invalidadas } = montar()
    qc.setQueryData(['funil-leads', 'e1'], {
      pages: [{ itens: [{ id: 'n1', proxima_atividade: { id: 'a1' } }] }],
      pageParams: [0],
    })
    disparar('negocio_atividades', { eventType: 'DELETE', new: {}, old: { id: 'a1' } })
    act(() => vi.advanceTimersByTime(500))
    expect(invalidadas()).toEqual(['["funil-leads","e1"]'])
  })

  it('DELETE de produto do catálogo em cache: recarrega', () => {
    const { qc, invalidadas } = montar()
    qc.setQueryData(['produtos'], [{ id: 'p1', nome: 'Plano' }])
    disparar('produtos', { eventType: 'DELETE', new: {}, old: { id: 'p1' } })
    act(() => vi.advanceTimersByTime(500))
    expect(invalidadas()).toContain('["produtos"]')
  })

  it('DELETE de campo de funil em cache: recarrega os campos daquele funil', () => {
    const { qc, invalidadas } = montar()
    qc.setQueryData(['funil-campos', 'f1'], [{ id: 'c1', funil_id: 'f1' }])
    disparar('funil_campos', { eventType: 'DELETE', new: {}, old: { id: 'c1' } })
    act(() => vi.advanceTimersByTime(500))
    expect(invalidadas()).toContain('["funil-campos","f1"]')
  })

  it('valor de campo: usa o negocio_id do DELETE (chave primária)', () => {
    const { invalidadas } = montar()
    disparar('negocio_campo_valores', { eventType: 'DELETE', new: {}, old: { negocio_id: 'n2', campo_id: 'c1' } })
    act(() => vi.advanceTimersByTime(500))
    expect(invalidadas()).toEqual(['["negocio","n2"]'])
  })

  it('produto: catálogo, quadro e painéis', () => {
    const { invalidadas } = montar()
    disparar('produtos', { eventType: 'UPDATE', new: { id: 'p1' }, old: {} })
    act(() => vi.advanceTimersByTime(500))
    expect(invalidadas()).toContain('["produtos"]')
    expect(invalidadas()).toContain('["funil-leads","e1"]')
    expect(invalidadas()).not.toContain('["tags"]')
  })

  it('campo do funil: os campos daquele funil, quadro e painéis', () => {
    const { invalidadas } = montar()
    disparar('funil_campos', { eventType: 'INSERT', new: { id: 'c1', funil_id: 'f1' }, old: {} })
    act(() => vi.advanceTimersByTime(500))
    expect(invalidadas()).toContain('["funil-campos","f1"]')
    expect(invalidadas()).toContain('["funil-leads","e1"]')
  })

  it('quadro = false: não mexe nas colunas', () => {
    const { invalidadas } = montar({ quadro: false })
    disparar('negocio_itens', { eventType: 'INSERT', new: { negocio_id: 'n1' }, old: {} })
    act(() => vi.advanceTimersByTime(500))
    expect(invalidadas()).toEqual(['["negocio","n1"]', '["negocio-itens","n1"]'])
  })

  it('reconectar recarrega tudo', () => {
    const { invalidadas } = montar()
    act(() => h.assinaturas.at(-1)!.opcoes.aoReconectar?.())
    act(() => vi.advanceTimersByTime(500))
    expect(invalidadas()).not.toContain('["tags"]')
    expect(invalidadas()).toHaveLength(6)
  })
})

describe('invalidarDetalhesNegocio', () => {
  it('pega "negocio" e "negocio-*", não "negocios-…" de outro prefixo nem outras chaves', () => {
    const qc = new QueryClient()
    for (const k of [['negocio', 'n1'], ['negocio-atividades', 'n1'], ['negocios-abertos', 'l1'], ['funil-leads']]) qc.setQueryData(k, {})
    invalidarDetalhesNegocio(qc, 'n1')
    const marcadas = qc
      .getQueryCache()
      .findAll()
      .filter((q) => q.state.isInvalidated)
      .map((q) => q.queryKey[0])
    expect(marcadas.sort()).toEqual(['negocio', 'negocio-atividades'])
  })
})
