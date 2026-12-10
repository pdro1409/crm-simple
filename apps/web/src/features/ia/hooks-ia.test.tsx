import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
const get = vi.fn()
const post = vi.fn()
vi.mock('@/lib/api', () => ({ api: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) } }))

import { useIaCaixa } from './hooks-ia'
import { chaveDicaIa } from './ia'

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
}

beforeEach(() => {
  get.mockReset()
  post.mockReset()
  localStorage.removeItem(chaveDicaIa('u1'))
})

describe('useIaCaixa', () => {
  it('sem chave na API: configurada false (botões desabilitados)', async () => {
    get.mockResolvedValue({ texto: false, transcricao: false, usosMelhorar: 0 })
    const { result } = renderHook(() => useIaCaixa('u1', 'c1'), { wrapper })
    await waitFor(() => expect(result.current).toBeDefined())
    expect(get).toHaveBeenCalledWith('/api/ia')
    expect(result.current).toMatchObject({ configurada: false, usosMelhorar: 0, dicaVista: false })
  })

  it('melhorar chama a API e soma um uso (selo "Novo"); sugerir usa a conversa', async () => {
    get.mockResolvedValue({ texto: true, transcricao: true, usosMelhorar: 1 })
    post.mockImplementation(async (caminho: string) =>
      caminho === '/api/ia/melhorar' ? { texto: 'Melhorado' } : { sugestoes: ['a', 'b', 'c'] },
    )
    const { result } = renderHook(() => useIaCaixa('u1', 'c1'), { wrapper })
    await waitFor(() => expect(result.current?.configurada).toBe(true))
    await act(async () => {
      expect(await result.current!.melhorar('oi', 'formal')).toBe('Melhorado')
    })
    expect(post).toHaveBeenCalledWith('/api/ia/melhorar', { texto: 'oi', modo: 'formal' })
    await waitFor(() => expect(result.current?.usosMelhorar).toBe(2))
    expect(await result.current!.sugerir!()).toEqual(['a', 'b', 'c'])
    expect(post).toHaveBeenCalledWith('/api/conversas/c1/sugestoes')
  })

  it('sem conversa: sem copiloto; dica vista fica guardada para o usuário', async () => {
    get.mockResolvedValue({ texto: true, transcricao: false, usosMelhorar: 3 })
    const { result } = renderHook(() => useIaCaixa('u1'), { wrapper })
    await waitFor(() => expect(result.current).toBeDefined())
    expect(result.current!.sugerir).toBeUndefined()
    act(() => result.current!.aoVerDica())
    expect(result.current!.dicaVista).toBe(true)
    expect(localStorage.getItem(chaveDicaIa('u1'))).toBe('1')
  })

  it('erro ao consultar o status: trata como não configurada', async () => {
    get.mockRejectedValue(new Error('rede'))
    const { result } = renderHook(() => useIaCaixa('u1', 'c1'), { wrapper })
    await waitFor(() => expect(result.current).toBeDefined())
    expect(result.current!.configurada).toBe(false)
  })
})
