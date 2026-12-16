import { describe, expect, it } from 'vitest'
import { conversaParaAtendente, trocaAtendente } from './situacao'

describe('trocaAtendente / conversaParaAtendente', () => {
  it('só aberta ou em espera troca de atendente', () => {
    expect(trocaAtendente('aberta')).toBe(true)
    expect(trocaAtendente('em_espera')).toBe(true)
    expect(trocaAtendente('finalizada')).toBe(false)
    expect(trocaAtendente('arquivada')).toBe(false)
  })

  it('a mais recente entre as abertas ou em espera, como a API', () => {
    const c = (id: string, situacao: 'aberta' | 'em_espera' | 'finalizada' | 'arquivada', em: string | null) => ({
      id,
      situacao,
      ultima_mensagem_em: em,
    })
    const antiga = c('a', 'aberta', '2026-12-01T10:00:00Z')
    const espera = c('b', 'em_espera', '2026-12-05T10:00:00Z')
    const finalizada = c('c', 'finalizada', '2026-12-10T10:00:00Z')
    expect(conversaParaAtendente([antiga, finalizada, espera])).toBe(espera)
    expect(conversaParaAtendente([antiga, finalizada])).toBe(antiga)
    expect(conversaParaAtendente([finalizada, c('d', 'arquivada', null)])).toBeNull()
    expect(conversaParaAtendente([])).toBeNull()
  })
})
