import { describe, expect, it } from 'vitest'
import { diaCurto, diaPorExtenso, formatarBRL, formatarDuracao, formatarPercentual, paraNumero } from './formato'
import { escalaY, indicesRotulos } from './escala'

describe('formatarDuracao', () => {
  it.each([
    [0, '0 s'],
    [45, '45 s'],
    [59.6, '1 min'],
    [240, '4 min'],
    [3599, '59 min'],
    [3600, '1 h'],
    [4800, '1 h 20 min'],
    [86_400, '1 d'],
    [86_400 + 5 * 3600 + 120, '1 d 5 h'],
  ])('%s s → %s', (s, texto) => {
    expect(formatarDuracao(s)).toBe(texto)
  })
})

describe('dinheiro e percentual', () => {
  it('BRL', () => {
    expect(formatarBRL(1234.5)).toBe('R$ 1.234,50')
    expect(formatarBRL(0)).toBe('R$ 0,00')
  })
  it('percentual de 0 a 1', () => {
    expect(formatarPercentual(0.375)).toBe('37,5%')
    expect(formatarPercentual(1)).toBe('100%')
    expect(formatarPercentual(0)).toBe('0%')
  })
  it('número do Postgres em string vira número', () => {
    expect(paraNumero('1500.00')).toBe(1500)
    expect(paraNumero(12)).toBe(12)
    expect(paraNumero(null)).toBeNull()
    expect(paraNumero('abc')).toBeNull()
  })
  it('dias', () => {
    expect(diaCurto('2026-12-08')).toBe('08/12')
    expect(diaPorExtenso('2026-12-08')).toBe('8 dez')
  })
})

describe('escala dos gráficos', () => {
  it('topo redondo', () => {
    expect(escalaY(0)).toEqual({ topo: 1, marcas: [0, 1] })
    expect(escalaY(3)).toEqual({ topo: 3, marcas: [0, 1, 2, 3] })
    expect(escalaY(37)).toEqual({ topo: 40, marcas: [0, 10, 20, 30, 40] })
    expect(escalaY(120).topo).toBe(150)
  })
  it('rótulos do eixo X com o primeiro e o último', () => {
    expect(indicesRotulos(3, 6)).toEqual([0, 1, 2])
    const r = indicesRotulos(31, 6)
    expect(r[0]).toBe(0)
    expect(r[r.length - 1]).toBe(30)
    expect(r.length).toBeLessThanOrEqual(7)
  })
})
