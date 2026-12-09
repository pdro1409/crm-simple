import { describe, expect, it } from 'vitest'
import { inserirNoCursor } from './inserir-no-cursor'
import { MAX_RECENTES, chaveRecentes, lerRecentes, registrarRecente, salvarRecentes } from './recentes'

describe('inserirNoCursor', () => {
  it('insere no meio e põe o cursor depois do emoji', () => {
    expect(inserirNoCursor('Oi tudo', 2, 2, '😀')).toEqual({ texto: 'Oi😀 tudo', cursor: 4 })
  })

  it('substitui a seleção', () => {
    expect(inserirNoCursor('Oi XX tudo', 3, 5, '👍')).toEqual({ texto: 'Oi 👍 tudo', cursor: 5 })
  })

  it('sem cursor conhecido, insere no fim', () => {
    expect(inserirNoCursor('Oi', null, null, '🎉')).toEqual({ texto: 'Oi🎉', cursor: 4 })
    expect(inserirNoCursor('Oi', 99, 99, '🎉')).toEqual({ texto: 'Oi🎉', cursor: 4 })
  })

  it('no começo', () => {
    expect(inserirNoCursor('tudo', 0, 0, '🙂 ')).toEqual({ texto: '🙂 tudo', cursor: 3 })
  })
})

describe('recentes de emoji', () => {
  it('põe na frente sem repetir e corta no máximo', () => {
    expect(registrarRecente(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c'])
    const cheia = Array.from({ length: MAX_RECENTES }, (_, i) => String(i))
    expect(registrarRecente(cheia, 'x')).toHaveLength(MAX_RECENTES)
    expect(registrarRecente(cheia, 'x')[0]).toBe('x')
  })

  it('guarda por usuário no localStorage', () => {
    localStorage.clear()
    salvarRecentes(chaveRecentes('u1'), ['😀'])
    expect(lerRecentes(chaveRecentes('u1'))).toEqual(['😀'])
    expect(lerRecentes(chaveRecentes('u2'))).toEqual([])
    expect(chaveRecentes(undefined)).toBe('atendy:emojis-recentes:anonimo')
  })

  it('ignora lixo no localStorage', () => {
    localStorage.setItem('k', '{quebrado')
    expect(lerRecentes('k')).toEqual([])
    localStorage.setItem('k', JSON.stringify(['😀', 3, null]))
    expect(lerRecentes('k')).toEqual(['😀'])
  })
})
