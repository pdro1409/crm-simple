import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { render, screen } from '@testing-library/react'
import type { Mensagem } from '@/lib/tipos'
import { IconeStatus } from './Bolha'
import { aplicarUpdate, type CacheMensagens } from './reconciliar-mensagens'

/**
 * O ✓✓ de "lida" precisa ser visto como azul sobre a bolha enviada. Com o #53BDEB (azul do WhatsApp, feito para a
 * bolha verde) sobre o azul claro da bolha enviada (#D9E8FF), o contraste era 1,7:1: o visto lido parecia cinza
 * apagado, mais fraco até que o ✓✓ de entregue (zinc-600, 6:1). WCAG 1.4.11 pede 3:1 para ícone que informa estado.
 */

// Lido do disco: no teste o Vite não processa CSS (css: false), então `?raw` volta vazio.
const css = readFileSync(resolve(import.meta.dirname, '../../index.css'), 'utf8')

function token(nome: string): string {
  const m = css.match(new RegExp(`--color-${nome}:\\s*(#[0-9a-fA-F]{6})\\s*;`))
  if (!m) throw new Error(`token --color-${nome} sem cor hex em index.css`)
  return m[1]!
}

function luminancia(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

function contraste(a: string, b: string): number {
  const [x, y] = [luminancia(a), luminancia(b)].sort((p, q) => q - p)
  return (x! + 0.05) / (y! + 0.05)
}

describe('visto azul (✓✓ lida)', () => {
  it('mensagem lida mostra o ✓✓ na cor de lida; entregue e enviada, não', () => {
    const { rerender } = render(<IconeStatus status="lida" />)
    expect(screen.getByLabelText('Lida').getAttribute('class')).toContain('text-lida')
    rerender(<IconeStatus status="entregue" />)
    expect(screen.getByLabelText('Entregue').getAttribute('class')).not.toContain('text-lida')
    rerender(<IconeStatus status="enviada" />)
    expect(screen.getByLabelText('Enviada').getAttribute('class')).not.toContain('text-lida')
  })

  it('a cor de lida tem contraste de pelo menos 3:1 com a bolha enviada e com a pílula branca da mídia', () => {
    const lida = token('lida')
    expect(contraste(lida, token('bolha-saida'))).toBeGreaterThanOrEqual(3)
    expect(contraste(lida, token('bolha-entrada'))).toBeGreaterThanOrEqual(3)
  })

  it('UPDATE atrasado de entregue não tira o visto azul de uma mensagem lida', () => {
    const base = { id: 'm1', conversa_id: 'c1', direcao: 'saida', origem: 'crm', tipo: 'texto', texto: 'oi' } as Mensagem
    let d: CacheMensagens | undefined = { pages: [{ itens: [{ ...base, status: 'entregue' }], proximo: null }], pageParams: [null] }
    d = aplicarUpdate(d, { ...base, status: 'lida' })
    d = aplicarUpdate(d, { ...base, status: 'entregue' })
    expect(d!.pages[0]!.itens[0]!.status).toBe('lida')
  })
})
