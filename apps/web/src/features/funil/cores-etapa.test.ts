import { describe, expect, it } from 'vitest'
import { corDaEtapa, corEscura, corTransparente, ehCorEtapa, estilosDaEtapa, PALETA_ETAPA } from './cores-etapa'

describe('corDaEtapa', () => {
  it('lê o nome gravado em etapas.cor e devolve o token', () => {
    expect(corDaEtapa('azul', 'normal')).toBe('var(--color-etapa-azul)')
    expect(corDaEtapa('celeste')).toBe('var(--color-etapa-celeste)')
    expect(corDaEtapa('verde', 'normal')).toBe('var(--color-etapa-verde)')
  })

  it('a cor escolhida vale mesmo em ganho e perdido', () => {
    expect(corDaEtapa('rosa', 'ganho')).toBe('var(--color-etapa-rosa)')
    expect(corDaEtapa('azul', 'perdido')).toBe('var(--color-etapa-azul)')
  })

  it('valor fora da paleta cai na cor padrão do tipo', () => {
    expect(corDaEtapa(null, 'ganho')).toBe('var(--color-etapa-verde)')
    expect(corDaEtapa(undefined, 'perdido')).toBe('var(--color-etapa-vermelho)')
    expect(corDaEtapa('magenta', 'normal')).toBe('var(--color-etapa-azul)')
    expect(corDaEtapa('', undefined)).toBe('var(--color-etapa-azul)')
  })

  it('a paleta tem 12 cores e só elas passam', () => {
    expect(PALETA_ETAPA).toHaveLength(12)
    expect(ehCorEtapa('ambar')).toBe(true)
    expect(ehCorEtapa('cinza')).toBe(false)
    expect(ehCorEtapa(3)).toBe(false)
  })
})

describe('estilos derivados', () => {
  it('halo, fundo da contagem e texto escuro saem do mesmo token', () => {
    const cor = corDaEtapa('ambar')
    const e = estilosDaEtapa(cor)
    expect(e.bolinha.boxShadow).toBe(`0 0 0 4px ${corTransparente(cor, 13)}`)
    expect(e.contagem.backgroundColor).toBe('color-mix(in srgb, var(--color-etapa-ambar) 9%, transparent)')
    expect(e.contagem.color).toBe(corEscura(cor))
    expect(e.destino.borderColor).toBe(cor)
  })
})
