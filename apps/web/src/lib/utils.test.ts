import { describe, expect, it } from 'vitest'
import { deduplicarPorId } from './utils'

describe('deduplicarPorId', () => {
  it('mantém a primeira ocorrência e a ordem (páginas por posição que se sobrepõem)', () => {
    const paginas = [[{ id: 'a' }, { id: 'b' }], [{ id: 'b' }, { id: 'c' }]]
    expect(deduplicarPorId(paginas.flat()).map((i) => i.id)).toEqual(['a', 'b', 'c'])
  })
})
