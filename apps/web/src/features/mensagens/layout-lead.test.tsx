import { act, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CHAVE_PAINEL_RECOLHIDO,
  decidirModoLead,
  LARGURA_COLUNA,
  LARGURA_COLUNA_MEDIA,
  LARGURA_MIN_CHAT,
  useLarguraElemento,
  usePainelRecolhido,
} from './layout-lead'
import { BlocoRecolhivel } from './BlocoRecolhivel'

describe('decidirModoLead (cabe ao lado / gaveta)', () => {
  it('coluna de 360 px quando o chat mantém 520 px', () => {
    expect(decidirModoLead(LARGURA_COLUNA + LARGURA_MIN_CHAT, false)).toEqual({ modo: 'coluna', largura: 360 })
    expect(decidirModoLead(1100, false)).toEqual({ modo: 'coluna', largura: 360 })
  })

  it('coluna de 320 px no aperto', () => {
    expect(decidirModoLead(LARGURA_COLUNA + LARGURA_MIN_CHAT - 1, false)).toEqual({ modo: 'coluna', largura: 320 })
    expect(decidirModoLead(LARGURA_COLUNA_MEDIA + LARGURA_MIN_CHAT, false)).toEqual({ modo: 'coluna', largura: 320 })
  })

  it('gaveta quando o chat ficaria com menos de 520 px', () => {
    expect(decidirModoLead(LARGURA_COLUNA_MEDIA + LARGURA_MIN_CHAT - 1, false)).toEqual({ modo: 'gaveta' })
    expect(decidirModoLead(0, false)).toEqual({ modo: 'gaveta' })
  })

  it('celular é sempre tela cheia', () => {
    expect(decidirModoLead(2000, true)).toEqual({ modo: 'tela-cheia' })
  })

  it('1280 px de janela (barra 84 + lista 380): a área de 816 px vira gaveta', () => {
    expect(decidirModoLead(1280 - 84 - 380, false)).toEqual({ modo: 'gaveta' })
    expect(decidirModoLead(1440 - 84 - 380, false)).toEqual({ modo: 'coluna', largura: 360 })
  })
})

describe('usePainelRecolhido', () => {
  beforeEach(() => localStorage.clear())

  it('começa expandido e salva a preferência', () => {
    const { result } = renderHook(() => usePainelRecolhido())
    expect(result.current[0]).toBe(false)
    act(() => result.current[1](true))
    expect(result.current[0]).toBe(true)
    expect(localStorage.getItem(CHAVE_PAINEL_RECOLHIDO)).toBe('1')
  })

  it('lê a preferência salva', () => {
    localStorage.setItem(CHAVE_PAINEL_RECOLHIDO, '1')
    const { result } = renderHook(() => usePainelRecolhido())
    expect(result.current[0]).toBe(true)
  })
})

describe('BlocoRecolhivel', () => {
  it('o cabeçalho inteiro abre e recolhe, com aria-expanded', async () => {
    render(
      <BlocoRecolhivel titulo="Tags" extra={2}>
        <p>conteúdo</p>
      </BlocoRecolhivel>,
    )
    const botao = screen.getByRole('button', { name: /Tags/ })
    expect(botao).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('conteúdo')).toBeVisible()
    const id = botao.getAttribute('aria-controls')!
    expect(document.getElementById(id)).toContainElement(screen.getByText('conteúdo'))

    await userEvent.click(botao)
    expect(botao).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText('conteúdo')).not.toBeVisible()

    await userEvent.keyboard('{Enter}')
    expect(botao).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('region', { name: /Tags/ })).toBeInTheDocument()
  })

  it('pode começar recolhido', () => {
    render(
      <BlocoRecolhivel titulo="Histórico" inicialAberto={false}>
        <p>itens</p>
      </BlocoRecolhivel>,
    )
    expect(screen.getByRole('button', { name: /Histórico/ })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText('itens')).not.toBeVisible()
  })
})

describe('useLarguraElemento', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('lê a largura do elemento e atualiza quando o ResizeObserver avisa', () => {
    let avisar: () => void = () => {}
    const desligar = vi.fn()
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          avisar = cb
        }
        observe() {}
        disconnect = desligar
      },
    )
    const el = document.createElement('div')
    let largura = 900
    Object.defineProperty(el, 'clientWidth', { get: () => largura })
    const { result, unmount } = renderHook(() => useLarguraElemento(el))
    expect(result.current).toBe(900)
    largura = 700
    act(() => avisar())
    expect(result.current).toBe(700)
    unmount()
    expect(desligar).toHaveBeenCalled()
  })

  it('sem elemento, largura 0', () => {
    const { result } = renderHook(() => useLarguraElemento(null))
    expect(result.current).toBe(0)
  })
})
