import type { ReactNode } from 'react'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ get: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/api', () => ({ api: { get: h.get }, avisarErro: vi.fn() }))

import { abreConversa, useAdiantarConversa } from './adiantar'

beforeEach(() => {
  h.get.mockReset()
  h.get.mockResolvedValue([])
})

function montar(ativo: boolean) {
  const qc = new QueryClient()
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  renderHook(() => useAdiantarConversa(ativo), { wrapper })
  return qc
}

describe('abreConversa', () => {
  it('só com uma conversa aberta', () => {
    expect(abreConversa('/mensagens/cv1')).toBe(true)
    expect(abreConversa('/mensagens')).toBe(false)
    expect(abreConversa('/mensagens/')).toBe(false)
    expect(abreConversa('/funil')).toBe(false)
  })
})

describe('useAdiantarConversa', () => {
  it('dispara permissões, perfil e IA juntas, sem esperar umas pelas outras', async () => {
    let soltar: () => void = () => {}
    h.get.mockReturnValue(new Promise((ok) => (soltar = () => ok([]))))
    montar(true)
    await waitFor(() => expect(h.get).toHaveBeenCalledTimes(3))
    expect(h.get.mock.calls.map((c) => c[0]).sort()).toEqual(['/api/eu/perfil', '/api/eu/permissoes', '/api/ia'])
    soltar()
  })

  it('desligado: nada sai', async () => {
    montar(false)
    await new Promise((ok) => setTimeout(ok, 10))
    expect(h.get).not.toHaveBeenCalled()
  })

  it('com o cache em dia: não busca de novo', async () => {
    const qc = new QueryClient()
    qc.setQueryData(['eu-permissoes'], [])
    qc.setQueryData(['eu-perfil'], {})
    qc.setQueryData(['ia-status'], {})
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    renderHook(() => useAdiantarConversa(true), { wrapper })
    await new Promise((ok) => setTimeout(ok, 10))
    expect(h.get).not.toHaveBeenCalled()
  })
})
