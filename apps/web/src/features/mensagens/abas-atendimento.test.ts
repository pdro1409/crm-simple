import { describe, expect, it } from 'vitest'
import { abaFinalizavel, aplicarAba, escopoSeAplica, ORDEM_ABAS, type ConsultaAba } from './abas-atendimento'

class Fake implements ConsultaAba<Fake> {
  chamadas: [string, ...unknown[]][] = []
  eq(c: string, v: string | boolean) {
    this.chamadas.push(['eq', c, v])
    return this
  }
  neq(c: string, v: string) {
    this.chamadas.push(['neq', c, v])
    return this
  }
  is(c: string, v: null) {
    this.chamadas.push(['is', c, v])
    return this
  }
  not(c: string, op: string, v: null) {
    this.chamadas.push(['not', c, op, v])
    return this
  }
  or(f: string) {
    this.chamadas.push(['or', f])
    return this
  }
}

const filtro = (aba: (typeof ORDEM_ABAS)[number], escopo: 'minhas' | 'todas' = 'todas') =>
  aplicarAba(new Fake(), aba, escopo, 'u1').chamadas

describe('aplicarAba (regra de cada aba)', () => {
  it('ordem visual do print', () => {
    expect(ORDEM_ABAS).toEqual(['em_atendimento', 'na_fila', 'em_espera', 'em_automacao', 'finalizadas', 'com_falha', 'arquivadas'])
  })

  it('exclusivas pela situação, responsável e automação', () => {
    expect(filtro('arquivadas')).toEqual([['eq', 'situacao', 'arquivada']])
    expect(filtro('finalizadas')).toEqual([['eq', 'situacao', 'finalizada']])
    expect(filtro('em_espera')).toEqual([['eq', 'situacao', 'em_espera']])
    expect(filtro('em_automacao')).toEqual([
      ['eq', 'situacao', 'aberta'],
      ['is', 'responsavel_id', null],
      ['eq', 'em_automacao', true],
    ])
    expect(filtro('em_atendimento')).toEqual([
      ['eq', 'situacao', 'aberta'],
      ['not', 'responsavel_id', 'is', null],
    ])
    expect(filtro('na_fila')).toEqual([
      ['eq', 'situacao', 'aberta'],
      ['is', 'responsavel_id', null],
      ['eq', 'em_automacao', false],
    ])
  })

  it('Com falha se sobrepõe às outras, menos arquivada', () => {
    expect(filtro('com_falha')).toEqual([
      ['eq', 'com_falha', true],
      ['neq', 'situacao', 'arquivada'],
    ])
  })

  it('Minhas filtra pelo dono; Na fila e Em automação ignoram', () => {
    expect(filtro('em_atendimento', 'minhas')).toContainEqual(['eq', 'responsavel_id', 'u1'])
    // Em espera: as minhas e as sem responsável (a da fila colocada em espera não some).
    expect(filtro('em_espera', 'minhas')).toEqual([
      ['eq', 'situacao', 'em_espera'],
      ['or', 'responsavel_id.eq.u1,responsavel_id.is.null'],
    ])
    // Finalizadas e Arquivadas: o último responsável (plano, item 9b).
    expect(filtro('finalizadas', 'minhas')).toEqual([
      ['eq', 'situacao', 'finalizada'],
      ['eq', 'ultimo_responsavel_id', 'u1'],
    ])
    expect(filtro('arquivadas', 'minhas')).toEqual([
      ['eq', 'situacao', 'arquivada'],
      ['eq', 'ultimo_responsavel_id', 'u1'],
    ])
    // Com falha: aberta/em espera minha ou sem responsável; finalizada com último responsável eu.
    expect(filtro('com_falha', 'minhas')).toContainEqual([
      'or',
      'responsavel_id.eq.u1,and(responsavel_id.is.null,situacao.neq.finalizada),and(situacao.eq.finalizada,ultimo_responsavel_id.eq.u1)',
    ])
    for (const aba of ['finalizadas', 'arquivadas', 'em_espera', 'com_falha', 'em_atendimento'] as const) {
      expect(escopoSeAplica(aba)).toBe(true)
    }
    for (const aba of ['na_fila', 'em_automacao'] as const) {
      expect(escopoSeAplica(aba)).toBe(false)
      expect(filtro(aba, 'minhas')).toEqual(filtro(aba, 'todas'))
    }
  })

  it('"Finalizar todas" só nas abas com conversas abertas ou em espera', () => {
    expect(ORDEM_ABAS.filter(abaFinalizavel)).toEqual(['em_atendimento', 'na_fila', 'em_espera', 'em_automacao', 'com_falha'])
  })
})
