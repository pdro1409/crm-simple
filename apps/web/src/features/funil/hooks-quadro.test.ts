import { describe, expect, it } from 'vitest'
import { conversaMaisRecente, moverNoCache, type CardLead } from './hooks-quadro'

const card = (id: string, etapa: string): CardLead => ({
  id,
  nome: id,
  telefone: '5511999999999',
  etapa_id: etapa,
  funil_id: 'f',
  ultima_mensagem_em: null,
  lead_tags: [],
  conversas: [],
})

describe('moverNoCache', () => {
  it('tira da origem, põe no topo do destino e ajusta totais', () => {
    const origem = { pages: [{ itens: [card('a', 'e1'), card('b', 'e1')], total: 2 }], pageParams: [0] }
    const destino = { pages: [{ itens: [card('c', 'e2')], total: 1 }], pageParams: [0] }
    const r = moverNoCache(origem, destino, 'a', 'e2')
    expect(r.origem?.pages[0]?.itens.map((l) => l.id)).toEqual(['b'])
    expect(r.origem?.pages[0]?.total).toBe(1)
    expect(r.destino?.pages[0]?.itens.map((l) => l.id)).toEqual(['a', 'c'])
    expect(r.destino?.pages[0]?.itens[0]?.etapa_id).toBe('e2')
    expect(r.destino?.pages[0]?.total).toBe(2)
  })

  it('card desconhecido não muda nada', () => {
    const origem = { pages: [{ itens: [card('a', 'e1')], total: 1 }], pageParams: [0] }
    const r = moverNoCache(origem, undefined, 'x', 'e2')
    expect(r.origem).toBe(origem)
  })
})

describe('conversaMaisRecente', () => {
  it('escolhe a de última mensagem mais nova', () => {
    expect(
      conversaMaisRecente({
        conversas: [
          { id: '1', ultima_mensagem_previa: 'a', ultima_mensagem_em: '2026-12-01T10:00:00Z' },
          { id: '2', ultima_mensagem_previa: 'b', ultima_mensagem_em: '2026-12-02T10:00:00Z' },
          { id: '3', ultima_mensagem_previa: null, ultima_mensagem_em: null },
        ],
      })?.id,
    ).toBe('2')
    expect(conversaMaisRecente({ conversas: [] })).toBeNull()
  })
})
