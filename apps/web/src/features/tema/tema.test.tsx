import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act, render, renderHook, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHAVE_ULTIMO, CLASSE_TROCANDO, chaveTema } from './tema'

const h = vi.hoisted(() => ({ usuarioId: 'u1' as string | undefined }))
vi.mock('@/features/auth/sessao', () => ({
  useSessao: () => ({ sessao: h.usuarioId ? { user: { id: h.usuarioId } } : null }),
}))

import { useAplicarTema, useTemaDoUsuario } from './useTema'
import { LinkTemaDoSistema, SwitchTema } from './SwitchTema'

/** `matchMedia` controlável: `sistema.mudar(true)` simula o sistema indo para o escuro. */
function instalarSistema(escuroInicial: boolean) {
  let escuro = escuroInicial
  const ouvintes = new Set<() => void>()
  window.matchMedia = vi.fn((consulta: string) => ({
    get matches() {
      return consulta.includes('dark') ? escuro : false
    },
    media: consulta,
    addEventListener: (_: string, f: () => void) => ouvintes.add(f),
    removeEventListener: (_: string, f: () => void) => ouvintes.delete(f),
  })) as unknown as typeof window.matchMedia
  return {
    mudar(v: boolean) {
      escuro = v
      act(() => ouvintes.forEach((f) => f()))
    },
  }
}

const html = document.documentElement

beforeEach(() => {
  localStorage.clear()
  html.className = ''
  html.style.colorScheme = ''
  h.usuarioId = 'u1'
})
afterEach(() => {
  vi.useRealTimers()
})

describe('useTemaDoUsuario', () => {
  it('sem escolha segue o sistema, inclusive quando ele muda com o app aberto', () => {
    const sistema = instalarSistema(false)
    const { result } = renderHook(() => useTemaDoUsuario('u1'))
    expect(result.current.preferencia).toBe('sistema')
    expect(result.current.efetivo).toBe('claro')
    sistema.mudar(true)
    expect(result.current.efetivo).toBe('escuro')
  })

  it('alternar grava a escolha do usuário e o espelho; depois disso o sistema não manda mais', () => {
    const sistema = instalarSistema(false)
    const { result } = renderHook(() => useTemaDoUsuario('u1'))
    act(() => result.current.alternar())
    expect(result.current.preferencia).toBe('escuro')
    expect(localStorage.getItem(chaveTema('u1'))).toBe('escuro')
    expect(localStorage.getItem(CHAVE_ULTIMO)).toBe('escuro')
    expect(html.classList.contains('dark')).toBe(true)
    expect(html.style.colorScheme).toBe('dark')
    sistema.mudar(false)
    expect(result.current.efetivo).toBe('escuro')
    act(() => result.current.alternar())
    expect(result.current.efetivo).toBe('claro')
    expect(localStorage.getItem(chaveTema('u1'))).toBe('claro')
  })

  it('usarSistema apaga a escolha e volta ao tema do sistema', () => {
    instalarSistema(true)
    localStorage.setItem(chaveTema('u1'), 'claro')
    const { result } = renderHook(() => useTemaDoUsuario('u1'))
    expect(result.current.efetivo).toBe('claro')
    act(() => result.current.usarSistema())
    expect(result.current.preferencia).toBe('sistema')
    expect(result.current.efetivo).toBe('escuro')
    expect(localStorage.getItem(chaveTema('u1'))).toBeNull()
    expect(localStorage.getItem(CHAVE_ULTIMO)).toBeNull()
  })

  it('a transição de cor só liga ao alternar, e por pouco tempo', () => {
    vi.useFakeTimers()
    instalarSistema(false)
    const { result } = renderHook(() => useTemaDoUsuario('u1'))
    act(() => result.current.alternar())
    expect(html.classList.contains(CLASSE_TROCANDO)).toBe(true)
    act(() => vi.advanceTimersByTime(250))
    expect(html.classList.contains(CLASSE_TROCANDO)).toBe(false)
  })
})

describe('useAplicarTema', () => {
  it('aplica no <html> sem animar e, ao trocar de usuário, aplica a preferência dele e atualiza o espelho', () => {
    instalarSistema(false)
    localStorage.setItem(chaveTema('u1'), 'escuro')
    localStorage.setItem(chaveTema('u2'), 'claro')
    const { rerender } = renderHook(() => useAplicarTema())
    expect(html.classList.contains('dark')).toBe(true)
    expect(html.classList.contains(CLASSE_TROCANDO)).toBe(false)
    expect(localStorage.getItem(CHAVE_ULTIMO)).toBe('escuro')

    h.usuarioId = 'u2'
    rerender()
    expect(html.classList.contains('dark')).toBe(false)
    expect(localStorage.getItem(CHAVE_ULTIMO)).toBe('claro')

    h.usuarioId = 'u3' // sem escolha: segue o sistema e o espelho some
    rerender()
    expect(localStorage.getItem(CHAVE_ULTIMO)).toBeNull()
  })

  it('sem sessão (tela de login) usa a última escolha deste navegador', () => {
    instalarSistema(false)
    h.usuarioId = undefined
    localStorage.setItem(CHAVE_ULTIMO, 'escuro')
    renderHook(() => useAplicarTema())
    expect(html.classList.contains('dark')).toBe(true)
  })
})

describe('SwitchTema', () => {
  it('é um switch "Tema escuro" com aria-checked e alterna ao clicar', async () => {
    instalarSistema(false)
    render(<SwitchTema />)
    const sw = screen.getByRole('switch', { name: 'Tema escuro' })
    expect(sw).toHaveAttribute('aria-checked', 'false')
    await userEvent.click(sw)
    expect(sw).toHaveAttribute('aria-checked', 'true')
    expect(localStorage.getItem(chaveTema('u1'))).toBe('escuro')
  })

  it('"Usar o tema do sistema" só aparece com escolha salva', async () => {
    instalarSistema(false)
    render(
      <>
        <SwitchTema />
        <LinkTemaDoSistema />
      </>,
    )
    expect(screen.queryByRole('button', { name: 'Usar o tema do sistema' })).toBeNull()
    await userEvent.click(screen.getByRole('switch', { name: 'Tema escuro' }))
    await userEvent.click(screen.getByRole('button', { name: 'Usar o tema do sistema' }))
    expect(screen.queryByRole('button', { name: 'Usar o tema do sistema' })).toBeNull()
    expect(localStorage.getItem(chaveTema('u1'))).toBeNull()
  })
})

describe('script do index.html (antes do React)', () => {
  const fonte = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../../index.html'), 'utf8')
  const script = /<script>([\s\S]*?)<\/script>/.exec(fonte)![1]!
  const rodar = () => new Function(script)()

  it.each([
    ['escuro', false, true],
    ['claro', true, false],
    [null, true, true],
    [null, false, false],
  ] as const)('ultimo=%s, sistema escuro=%s → dark=%s', (ultimo, sistemaEhEscuro, esperado) => {
    instalarSistema(sistemaEhEscuro)
    if (ultimo) localStorage.setItem(CHAVE_ULTIMO, ultimo)
    html.classList.toggle('dark', !esperado)
    rodar()
    expect(html.classList.contains('dark')).toBe(esperado)
    expect(html.style.colorScheme).toBe(esperado ? 'dark' : 'light')
  })

  it('com o localStorage bloqueado, ainda segue o sistema', () => {
    instalarSistema(true)
    const espiao = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('bloqueado')
    })
    try {
      rodar()
      expect(html.classList.contains('dark')).toBe(true)
      expect(html.style.colorScheme).toBe('dark')
    } finally {
      espiao.mockRestore()
    }
  })
})
