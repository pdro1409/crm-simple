import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ assinar: vi.fn(), seq: 0 }))

vi.mock('./supabase', () => ({
  supabase: { storage: { from: () => ({ createSignedUrls: h.assinar }) } },
}))

import { caminhosUnicos, referenciasFotos, useFotosLeads } from './fotos-leads'

beforeEach(() => {
  h.seq = 0
  h.assinar.mockReset()
  h.assinar.mockImplementation(async (caminhos: string[]) => ({
    data: caminhos.map((path) => ({ path, signedUrl: `https://storage.example.test/${path}?token=${++h.seq}`, error: null })),
    error: null,
  }))
})

afterEach(() => {
  vi.useRealTimers()
})

function montar(inicial: (string | null)[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  return renderHook(({ paths }) => useFotosLeads(paths), { wrapper, initialProps: { paths: inicial } })
}

describe('referenciasFotos', () => {
  it('separa a versão do caminho e ignora vazios', () => {
    expect(referenciasFotos(['b.jpg', null, 'a.jpg?v=2', 'b.jpg'])).toEqual([
      { chave: 'a.jpg?v=2', caminho: 'a.jpg', versao: '2' },
      { chave: 'b.jpg', caminho: 'b.jpg', versao: '' },
    ])
    expect(caminhosUnicos(['b.jpg', 'a.jpg?v=1', 'a.jpg'])).toEqual(['a.jpg', 'b.jpg'])
  })
})

describe('useFotosLeads', () => {
  it('assina só os caminhos que faltam e mantém a URL das fotos já assinadas', async () => {
    const r = montar(['c/a.jpg', 'c/b.jpg'])
    await waitFor(() => expect(r.result.current.size).toBe(2))
    expect(h.assinar).toHaveBeenCalledTimes(1)
    expect(h.assinar).toHaveBeenLastCalledWith(['c/a.jpg', 'c/b.jpg'], 3600)
    const urlA = r.result.current.get('c/a.jpg')

    // Card novo na lista: só ele é assinado; a URL de "a" não muda (o <img> não recarrega).
    r.rerender({ paths: ['c/c.jpg', 'c/a.jpg', 'c/b.jpg'] })
    await waitFor(() => expect(r.result.current.size).toBe(3))
    expect(h.assinar).toHaveBeenCalledTimes(2)
    expect(h.assinar).toHaveBeenLastCalledWith(['c/c.jpg'], 3600)
    expect(r.result.current.get('c/a.jpg')).toBe(urlA)

    // Lista menor: nada é assinado de novo.
    r.rerender({ paths: ['c/a.jpg'] })
    expect(r.result.current.get('c/a.jpg')).toBe(urlA)
    expect(h.assinar).toHaveBeenCalledTimes(2)
  })

  it('versão diferente (?v=) força nova assinatura só daquele caminho', async () => {
    const r = montar(['c/a.jpg?v=1', 'c/b.jpg'])
    await waitFor(() => expect(r.result.current.size).toBe(2))
    const urlA = r.result.current.get('c/a.jpg?v=1')
    const urlB = r.result.current.get('c/b.jpg')

    r.rerender({ paths: ['c/a.jpg?v=2', 'c/b.jpg'] })
    // Enquanto assina, mostra a anterior (sem cair nas iniciais).
    expect(r.result.current.get('c/a.jpg?v=2')).toBe(urlA)
    await waitFor(() => expect(r.result.current.get('c/a.jpg?v=2')).not.toBe(urlA))
    expect(h.assinar).toHaveBeenLastCalledWith(['c/a.jpg'], 3600)
    expect(r.result.current.get('c/b.jpg')).toBe(urlB)
  })

  it('renova perto de vencer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const r = montar(['c/a.jpg'])
    await waitFor(() => expect(r.result.current.size).toBe(1))
    const urlA = r.result.current.get('c/a.jpg')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30 * 60_000)
    })
    expect(h.assinar).toHaveBeenCalledTimes(1)
    expect(r.result.current.get('c/a.jpg')).toBe(urlA)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(21 * 60_000)
    })
    await waitFor(() => expect(h.assinar).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(r.result.current.get('c/a.jpg')).not.toBe(urlA))
  })

  it('caminho sem objeto não é pedido de novo a cada render', async () => {
    h.assinar.mockImplementation(async (caminhos: string[]) => ({
      data: caminhos.map((path) => ({ path, signedUrl: '', error: 'Object not found' })),
      error: null,
    }))
    const r = montar(['c/x.jpg'])
    await waitFor(() => expect(h.assinar).toHaveBeenCalledTimes(1))
    r.rerender({ paths: ['c/x.jpg'] })
    await new Promise((res) => setTimeout(res, 20))
    expect(h.assinar).toHaveBeenCalledTimes(1)
    expect(r.result.current.size).toBe(0)
  })
})
