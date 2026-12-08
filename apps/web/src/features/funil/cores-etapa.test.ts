import { describe, expect, it } from 'vitest'
import { corDaEtapa, corEscura, corTransparente, estilosDaEtapa, TOTAL_CORES_ETAPA } from './cores-etapa'

describe('corDaEtapa', () => {
  it('etapas normais seguem a paleta pela posição', () => {
    expect(corDaEtapa('normal', 0)).toBe('var(--color-etapa-1)')
    expect(corDaEtapa('normal', 1)).toBe('var(--color-etapa-2)')
    expect(corDaEtapa('normal', 9)).toBe('var(--color-etapa-10)')
  })

  it('depois da última cor, recomeça', () => {
    expect(corDaEtapa('normal', TOTAL_CORES_ETAPA)).toBe('var(--color-etapa-1)')
    expect(corDaEtapa('normal', 23)).toBe('var(--color-etapa-4)')
  })

  it('ganho é sucesso e perdido é perigo, em qualquer posição', () => {
    expect(corDaEtapa('ganho', 0)).toBe('var(--color-sucesso)')
    expect(corDaEtapa('ganho', 7)).toBe('var(--color-sucesso)')
    expect(corDaEtapa('perdido', 3)).toBe('var(--color-perigo)')
  })

  it('posição inválida cai na primeira cor', () => {
    expect(corDaEtapa('normal', -1)).toBe('var(--color-etapa-1)')
    expect(corDaEtapa('normal', Number.NaN)).toBe('var(--color-etapa-1)')
    expect(corDaEtapa('normal', 2.7)).toBe('var(--color-etapa-3)')
  })
})

describe('estilos derivados', () => {
  it('halo, fundo da contagem e texto escuro saem do mesmo token', () => {
    const cor = corDaEtapa('normal', 2)
    const e = estilosDaEtapa(cor)
    expect(e.bolinha.boxShadow).toBe(`0 0 0 4px ${corTransparente(cor, 13)}`)
    expect(e.contagem.backgroundColor).toBe('color-mix(in srgb, var(--color-etapa-3) 9%, transparent)')
    expect(e.contagem.color).toBe(corEscura(cor))
    expect(e.destino.borderColor).toBe(cor)
  })
})
