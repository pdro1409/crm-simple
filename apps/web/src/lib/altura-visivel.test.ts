import { describe, expect, it, vi } from 'vitest'
import { instalarAlturaVisivel } from './altura-visivel'

function janelaFalsa(altura: number) {
  const ouvintes = new Map<string, () => void>()
  const vv = {
    height: altura,
    offsetTop: 0,
    addEventListener: (t: string, f: () => void) => ouvintes.set(t, f),
    removeEventListener: (t: string) => ouvintes.delete(t),
  }
  const raiz = document.createElement('html')
  const janela = {
    visualViewport: vv,
    document: { documentElement: raiz },
    scrollY: 0,
    scrollTo: vi.fn(),
    requestAnimationFrame: (f: () => void) => {
      f()
      return 0
    },
    cancelAnimationFrame: vi.fn(),
  } as unknown as Window
  return { janela, vv, raiz, ouvintes }
}

describe('instalarAlturaVisivel', () => {
  it('grava a altura visível e acompanha o teclado abrindo e fechando', () => {
    const { janela, vv, raiz, ouvintes } = janelaFalsa(844)
    const desinstalar = instalarAlturaVisivel(janela)
    expect(raiz.style.getPropertyValue('--altura-visivel')).toBe('844px')
    vv.height = 508.4
    ouvintes.get('resize')!()
    expect(raiz.style.getPropertyValue('--altura-visivel')).toBe('508px')
    desinstalar()
    expect(ouvintes.size).toBe(0)
  })

  it('sem visualViewport não faz nada', () => {
    expect(() => instalarAlturaVisivel({ visualViewport: null } as unknown as Window)()).not.toThrow()
  })
})
