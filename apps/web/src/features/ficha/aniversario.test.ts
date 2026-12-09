import { describe, expect, it } from 'vitest'
import { aniversarioHoje, codigosDoPeriodo, diaEmSaoPaulo, idade, lerAniversario, textoAniversario } from './aniversario'

describe('aniversário (data de São Paulo)', () => {
  it('usa o dia de São Paulo, não o do navegador', () => {
    // 01:30 UTC de 13/03 ainda é 12/03 em São Paulo (UTC-3).
    expect(diaEmSaoPaulo(new Date('2026-03-13T01:30:00Z'))).toMatchObject({ dia: 12, mes: 3, ano: 2026 })
    expect(aniversarioHoje(12, 3, new Date('2026-03-13T01:30:00Z'))).toBe(true)
    expect(aniversarioHoje(13, 3, new Date('2026-03-13T01:30:00Z'))).toBe(false)
  })

  it('29/02 conta em 28/02 nos anos não bissextos e só em 29/02 nos bissextos', () => {
    expect(aniversarioHoje(29, 2, new Date('2027-02-28T15:00:00Z'))).toBe(true)
    expect(aniversarioHoje(29, 2, new Date('2028-02-28T15:00:00Z'))).toBe(false)
    expect(aniversarioHoje(29, 2, new Date('2028-02-29T15:00:00Z'))).toBe(true)
    expect(aniversarioHoje(28, 2, new Date('2027-02-28T15:00:00Z'))).toBe(true)
  })

  it('sem dia ou mês, nunca é aniversário', () => {
    expect(aniversarioHoje(null, 3)).toBe(false)
    expect(aniversarioHoje(12, null)).toBe(false)
  })

  it('texto "12 de março" e, com ano, a idade', () => {
    const agora = new Date('2026-12-09T15:00:00Z')
    expect(textoAniversario(12, 3, null, agora)).toBe('12 de março')
    expect(textoAniversario(12, 3, 1990, agora)).toBe('12 de março de 1990 (36 anos)')
    expect(textoAniversario(10, 12, 1990, agora)).toBe('10 de dezembro de 1990 (35 anos)')
    expect(idade(29, 2, 2000, new Date('2027-02-28T15:00:00Z'))).toBe(27)
  })

  it('lê dd/mm e dd/mm/aaaa e explica o erro', () => {
    const agora = new Date('2026-12-09T15:00:00Z')
    expect(lerAniversario('12/03', agora)).toEqual({ dia: 12, mes: 3, ano: null })
    expect(lerAniversario('1/3/1990', agora)).toEqual({ dia: 1, mes: 3, ano: 1990 })
    expect(lerAniversario('29/02/2023', agora)).toEqual({ erro: 'Essa data não existe.' })
    expect(lerAniversario('29/02', agora)).toEqual({ dia: 29, mes: 2, ano: null })
    expect(lerAniversario('12/13', agora)).toEqual({ erro: 'Mês inválido.' })
    expect(lerAniversario('12/03/2030', agora)).toEqual({ erro: 'Ano inválido.' })
    expect(lerAniversario('março', agora)).toEqual({ erro: 'Use dd/mm ou dd/mm/aaaa.' })
  })

  it('códigos do período: hoje e semana com 29/02', () => {
    // Domingo, 28/02/2027 (não bissexto): a semana vai de 28/02 a 06/03 e inclui quem nasceu em 29/02.
    expect(codigosDoPeriodo('semana', new Date('2027-02-28T15:00:00Z'))).toEqual([228, 229, 301, 302, 303, 304, 305, 306])
    expect(codigosDoPeriodo('mes', new Date('2027-02-10T15:00:00Z')).at(-1)).toBe(229)
  })
})
