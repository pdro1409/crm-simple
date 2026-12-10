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

describe('tipoPrevia e textoPrevia', () => {
  it('lê o tipo do embed e tira o emoji só da mídia', async () => {
    const { textoPrevia, tipoPrevia } = await import('./previas')
    expect(tipoPrevia([{ previa: '🎤 Áudio', tipo: 'audio' }])).toBe('audio')
    expect(tipoPrevia(null)).toBeNull()
    expect(textoPrevia('🎤 Áudio', 'audio')).toBe('Áudio')
    expect(textoPrevia('📷 Visualização única', 'visualizacao_unica')).toBe('Visualização única')
    expect(textoPrevia('📷 é meu emoji favorito', 'texto')).toBe('📷 é meu emoji favorito')
    expect(textoPrevia('🚫 Mensagem apagada', 'imagem')).toBe('🚫 Mensagem apagada')
  })
})
