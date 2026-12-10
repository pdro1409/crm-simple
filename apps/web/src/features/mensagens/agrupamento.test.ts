import { describe, expect, it } from 'vitest'
import { agruparMensagens, rotuloNaoLidas, separadorNaoLidas } from './agrupamento'

let seq = 0
const m = (direcao: 'entrada' | 'saida', extra: { enviado_por?: string | null; origem?: string; criado_em?: string } = {}) => {
  seq += 1
  return {
    id: `m${seq}`,
    direcao,
    origem: (extra.origem ?? (direcao === 'entrada' ? 'lead' : 'crm')) as 'lead',
    enviado_por: extra.enviado_por ?? (direcao === 'saida' ? 'u1' : null),
    assinatura: null,
    criado_em: extra.criado_em ?? `2026-12-08T10:${String(seq).padStart(2, '0')}:00-03:00`,
  }
}

describe('agruparMensagens', () => {
  it('posições única, primeira, meio e última por lado e autor', () => {
    const lista = [m('entrada'), m('saida'), m('saida'), m('saida'), m('saida', { enviado_por: 'u2' }), m('entrada'), m('entrada')]
    expect(agruparMensagens(lista, 'u1').map((g) => g.posicao)).toEqual(['unica', 'primeira', 'meio', 'ultima', 'unica', 'primeira', 'ultima'])
  })
  it('troca de dia quebra o bloco e marca o separador do dia', () => {
    const lista = [m('saida', { criado_em: '2026-12-07T20:00:00-03:00' }), m('saida', { criado_em: '2026-12-08T08:00:00-03:00' })]
    expect(agruparMensagens(lista, 'u1')).toEqual([
      { novoDia: true, posicao: 'unica' },
      { novoDia: true, posicao: 'unica' },
    ])
  })
  it('automação e atendente não se juntam; o separador de não lidas abre bloco novo', () => {
    const lista = [m('saida'), m('saida', { origem: 'automacao', enviado_por: null }), m('entrada'), m('entrada')]
    expect(agruparMensagens(lista, 'u1').map((g) => g.posicao)).toEqual(['unica', 'unica', 'primeira', 'ultima'])
    expect(agruparMensagens(lista, 'u1', lista[3]!.id).map((g) => g.posicao)).toEqual(['unica', 'unica', 'unica', 'unica'])
  })
})

describe('separadorNaoLidas', () => {
  it('antes da N-ésima recebida contando do fim (enviadas no meio não contam)', () => {
    const lista = [m('entrada'), m('entrada'), m('saida'), m('entrada')]
    expect(separadorNaoLidas(lista, 2)).toEqual({ id: lista[1]!.id, quantidade: 2 })
    expect(separadorNaoLidas(lista, 1)).toEqual({ id: lista[3]!.id, quantidade: 1 })
  })
  it('sem não lidas, nada; mais não lidas que carregadas: antes da mais antiga carregada', () => {
    const lista = [m('saida'), m('entrada')]
    expect(separadorNaoLidas(lista, 0)).toBeNull()
    expect(separadorNaoLidas(lista, 5)).toEqual({ id: lista[1]!.id, quantidade: 1 })
    expect(separadorNaoLidas([m('saida')], 3)).toBeNull()
  })
  it('rótulo no singular e no plural', () => {
    expect(rotuloNaoLidas(1)).toBe('1 mensagem não lida')
    expect(rotuloNaoLidas(12)).toBe('12 mensagens não lidas')
  })
})
