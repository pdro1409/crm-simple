import { describe, expect, it } from 'vitest'
import { previaDoEmbed } from './previas'

describe('previaDoEmbed', () => {
  it('aceita objeto, lista ou nada', () => {
    expect(previaDoEmbed({ previa: 'Oi' })).toBe('Oi')
    expect(previaDoEmbed([{ previa: 'Olá' }])).toBe('Olá')
    expect(previaDoEmbed([])).toBeNull()
    expect(previaDoEmbed(null)).toBeNull()
  })
})
