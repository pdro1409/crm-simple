import { describe, expect, it } from 'vitest'
import { prepararSom, tocarPlim } from './som'

describe('som antes do primeiro gesto', () => {
  it('não toca e não lança erro', () => {
    prepararSom()
    expect(() => tocarPlim()).not.toThrow()
    expect(tocarPlim()).toBe(false)
  })
})
