import { describe, expect, it } from 'vitest'
import { deLinhas, iguais, opcoesHora, PADRAO, paraFaixas, proximaFaixa, temErro, validarDia } from './horario'

describe('validarDia', () => {
  it('fim antes do início e fim igual ao início', () => {
    expect(validarDia([{ inicio: '18:00', fim: '08:00' }])).toEqual(['fim_antes'])
    expect(validarDia([{ inicio: '08:00', fim: '08:00' }])).toEqual(['fim_antes'])
  })

  it('sobreposição marca as duas faixas', () => {
    expect(
      validarDia([
        { inicio: '08:00', fim: '12:30' },
        { inicio: '12:00', fim: '18:00' },
      ]),
    ).toEqual(['sobreposicao', 'sobreposicao'])
  })

  it('faixas que só se tocam não se sobrepõem', () => {
    expect(
      validarDia([
        { inicio: '12:00', fim: '14:00' },
        { inicio: '14:00', fim: '18:00' },
      ]),
    ).toEqual([null, null])
  })

  it('24:00 é fim válido', () => {
    expect(validarDia([{ inicio: '18:00', fim: '24:00' }])).toEqual([null])
  })

  it('faixa invertida não conta como sobreposição para as outras', () => {
    expect(
      validarDia([
        { inicio: '08:00', fim: '12:00' },
        { inicio: '11:00', fim: '09:00' },
      ]),
    ).toEqual([null, 'fim_antes'])
  })

  it('temErro ignora dia fechado', () => {
    const estado = PADRAO.map((d) => (d.diaSemana === 0 ? { ...d, aberto: false, faixas: [{ inicio: '10:00', fim: '09:00' }] } : d))
    expect(temErro(estado)).toBe(false)
  })
})

describe('conversão', () => {
  const linhas = [
    { dia_semana: 0, inicio: '09:00:00', fim: '13:00:00' },
    { dia_semana: 1, inicio: '14:00:00', fim: '24:00:00' },
    { dia_semana: 1, inicio: '08:00:00', fim: '12:00:00' },
  ]

  it('ordena seg → dom e normaliza HH:MM:SS', () => {
    const estado = deLinhas(linhas)
    expect(estado.map((d) => d.diaSemana)).toEqual([1, 2, 3, 4, 5, 6, 0])
    expect(estado[0]).toEqual({
      diaSemana: 1,
      aberto: true,
      faixas: [
        { inicio: '08:00', fim: '12:00' },
        { inicio: '14:00', fim: '24:00' },
      ],
    })
    expect(estado[1]).toEqual({ diaSemana: 2, aberto: false, faixas: [] })
    expect(estado[6].faixas).toEqual([{ inicio: '09:00', fim: '13:00' }])
  })

  it('ida e volta: só dias abertos, ordenadas', () => {
    expect(paraFaixas(deLinhas(linhas))).toEqual([
      { diaSemana: 1, inicio: '08:00', fim: '12:00' },
      { diaSemana: 1, inicio: '14:00', fim: '24:00' },
      { diaSemana: 0, inicio: '09:00', fim: '13:00' },
    ])
    const fechado = deLinhas(linhas).map((d) => (d.diaSemana === 0 ? { ...d, aberto: false } : d))
    expect(paraFaixas(fechado).some((f) => f.diaSemana === 0)).toBe(false)
  })

  it('PADRAO: seg–sex 08:00–18:00', () => {
    expect(paraFaixas(PADRAO)).toEqual([1, 2, 3, 4, 5].map((diaSemana) => ({ diaSemana, inicio: '08:00', fim: '18:00' })))
  })

  it('iguais ignora faixas de dia fechado', () => {
    const a = deLinhas(linhas)
    const b = a.map((d) => (d.diaSemana === 2 ? { ...d, faixas: [{ inicio: '01:00', fim: '02:00' }] } : d))
    expect(iguais(a, b)).toBe(true)
    expect(iguais(a, PADRAO)).toBe(false)
  })
})

describe('auxiliares', () => {
  it('proximaFaixa começa no fim da última e para em 24:00', () => {
    expect(proximaFaixa([])).toEqual({ inicio: '08:00', fim: '18:00' })
    expect(proximaFaixa([{ inicio: '08:00', fim: '12:00' }])).toEqual({ inicio: '12:00', fim: '14:00' })
    expect(proximaFaixa([{ inicio: '20:00', fim: '23:00' }])).toEqual({ inicio: '23:00', fim: '24:00' })
  })

  it('opcoesHora: fim vai até 24:00 e mantém valor fora da grade', () => {
    expect(opcoesHora('fim').at(-1)).toBe('24:00')
    expect(opcoesHora('inicio').at(-1)).toBe('23:30')
    const op = opcoesHora('inicio', '08:15')
    expect(op.indexOf('08:15')).toBe(op.indexOf('08:00') + 1)
  })
})
