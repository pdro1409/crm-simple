import { describe, expect, it } from 'vitest'
import type { Etapa } from '@/lib/tipos'
import { formatarTaxa, linhasGrafico } from './grafico'
import type { EtapaComCor } from './Quadro'

const etapa = (id: string): EtapaComCor =>
  ({ id, nome: id, posicao: 1, tipo: 'normal', cor: 'azul', corCss: 'var(--color-etapa-azul)' }) as Etapa & { corCss: string }

describe('linhasGrafico', () => {
  it('taxa de passagem = próxima ÷ esta, na ordem do funil; a última não tem', () => {
    const l = linhasGrafico([etapa('a'), etapa('b'), etapa('c')], { a: 200, b: 50, c: 10 })
    expect(l.map((x) => [x.etapa.id, x.total, x.taxa])).toEqual([
      ['a', 200, 0.25],
      ['b', 50, 0.2],
      ['c', 10, null],
    ])
  })

  it('etapa com 0 leads não divide por zero: taxa nula', () => {
    const l = linhasGrafico([etapa('a'), etapa('b'), etapa('c')], { a: 0, b: 7 })
    expect(l.map((x) => x.taxa)).toEqual([null, 0, null])
    expect(l[2]?.total).toBe(0)
  })

  it('a taxa pode passar de 100% (contagem do momento, não coorte)', () => {
    expect(linhasGrafico([etapa('a'), etapa('b')], { a: 2, b: 5 })[0]?.taxa).toBe(2.5)
  })
})

describe('formatarTaxa', () => {
  it('porcentagem pt-BR com até 1 casa; "—" sem taxa', () => {
    expect(formatarTaxa(0.25)).toBe('25%')
    expect(formatarTaxa(0.625)).toBe('62,5%')
    expect(formatarTaxa(null)).toBe('—')
    expect(formatarTaxa(Number.POSITIVE_INFINITY)).toBe('—')
  })
})
