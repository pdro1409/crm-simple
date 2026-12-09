import { describe, expect, it } from 'vitest'
import { dataHoraCurta, instanteDepois, instanteMicros, temAlteracoesNaoPublicadas, umOuNada } from './status'

describe('instanteMicros', () => {
  it('mantém os microssegundos do Postgres', () => {
    const a = instanteMicros('2026-12-08T13:54:12.123456+00:00')!
    const b = instanteMicros('2026-12-08T13:54:12.123457Z')!
    expect(b - a).toBe(1n)
  })
  it('aceita fuso, espaço no lugar do T e falta de fração', () => {
    expect(instanteMicros('2026-12-08 10:54:12-03:00')).toBe(instanteMicros('2026-12-08T13:54:12Z'))
    expect(instanteMicros('2026-12-08T13:54:12.5Z')! - instanteMicros('2026-12-08T13:54:12Z')!).toBe(500000n)
    expect(instanteMicros('ontem')).toBeNull()
  })
})

describe('alterações não publicadas', () => {
  const pub = '2026-12-08T13:54:12.123456+00:00'
  it('rascunho depois da versão, por 1 µs', () => {
    expect(instanteDepois('2026-12-08T13:54:12.123457+00:00', pub)).toBe(true)
    expect(temAlteracoesNaoPublicadas('v1', '2026-12-08T13:54:12.123457+00:00', pub)).toBe(true)
  })
  it('mesmo instante, antes, nunca publicado ou dado faltando: não', () => {
    expect(temAlteracoesNaoPublicadas('v1', pub, pub)).toBe(false)
    expect(temAlteracoesNaoPublicadas('v1', '2026-12-08T13:54:12.123455+00:00', pub)).toBe(false)
    expect(temAlteracoesNaoPublicadas(null, '2026-12-09T00:00:00Z', pub)).toBe(false)
    expect(temAlteracoesNaoPublicadas('v1', null, pub)).toBe(false)
  })
})

describe('umOuNada e dataHoraCurta', () => {
  it('relação 1:1 como objeto ou lista', () => {
    expect(umOuNada([{ a: 1 }])).toEqual({ a: 1 })
    expect(umOuNada([])).toBeNull()
    expect(umOuNada({ a: 1 })).toEqual({ a: 1 })
    expect(umOuNada(null)).toBeNull()
  })
  it('"08/12 13:54"; ano só quando é outro', () => {
    const agora = new Date(2026, 11, 9)
    expect(dataHoraCurta(new Date(2026, 11, 8, 13, 54).toISOString(), agora)).toBe('08/12 13:54')
    expect(dataHoraCurta(new Date(2025, 0, 3, 9, 5).toISOString(), agora)).toBe('03/01/25 09:05')
    expect(dataHoraCurta('x', agora)).toBe('')
  })
})
