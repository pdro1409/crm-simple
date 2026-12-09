import { describe, expect, it } from 'vitest'
import { Historico } from './historico'

describe('Historico', () => {
  it('desfaz na ordem inversa', () => {
    let t = 0
    const h = new Historico<string>(50, 600, () => t)
    h.registrar('a')
    t = 1000
    h.registrar('b')
    expect(h.desfazer()).toBe('b')
    expect(h.desfazer()).toBe('a')
    expect(h.desfazer()).toBeUndefined()
    expect(h.vazio).toBe(true)
  })

  it('mudanças dentro da janela viram um passo (guarda o estado de antes da rajada)', () => {
    let t = 0
    const h = new Historico<string>(50, 600, () => t)
    h.registrar('antes')
    t = 200
    h.registrar('meio-1')
    t = 400
    h.registrar('meio-2')
    expect(h.desfazer()).toBe('antes')
    expect(h.vazio).toBe(true)
  })

  it('respeita o limite e limpa', () => {
    let t = 0
    const h = new Historico<number>(2, 600, () => t)
    for (const n of [1, 2, 3]) {
      t += 1000
      h.registrar(n)
    }
    expect(h.desfazer()).toBe(3)
    expect(h.desfazer()).toBe(2)
    expect(h.desfazer()).toBeUndefined()
    h.registrar(9)
    h.limpar()
    expect(h.vazio).toBe(true)
  })
})
