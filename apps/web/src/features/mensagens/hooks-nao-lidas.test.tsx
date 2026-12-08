import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Contador, formatarContador } from '@/components/ui/badge'
import { contarConversasNaoLidas, useTotalNaoLidas } from './hooks-nao-lidas'

const h = vi.hoisted(() => ({ gt: vi.fn(), select: vi.fn(), from: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: { from: h.from } }))
vi.mock('@/lib/realtime', () => ({ useRealtime: vi.fn() }))

beforeEach(() => {
  h.gt.mockReset().mockResolvedValue({ count: 7, error: null })
  h.select.mockReset().mockReturnValue({ gt: h.gt })
  h.from.mockReset().mockReturnValue({ select: h.select })
})

describe('contarConversasNaoLidas', () => {
  it('conta conversas visíveis com nao_lidas > 0, sem trazer linhas', async () => {
    await expect(contarConversasNaoLidas()).resolves.toBe(7)
    expect(h.from).toHaveBeenCalledWith('conversas')
    expect(h.select).toHaveBeenCalledWith('id', { count: 'exact', head: true })
    expect(h.gt).toHaveBeenCalledWith('nao_lidas', 0)
  })

  it('count nulo vira 0 e erro propaga', async () => {
    h.gt.mockResolvedValueOnce({ count: null, error: null })
    await expect(contarConversasNaoLidas()).resolves.toBe(0)
    h.gt.mockResolvedValueOnce({ count: null, error: new Error('rls') })
    await expect(contarConversasNaoLidas()).rejects.toThrow('rls')
  })
})

function Badge() {
  const total = useTotalNaoLidas()
  return <Contador valor={total} rotulo={`${total} conversas não lidas`} />
}

describe('badge de não lidas', () => {
  it('mostra o total vindo do Supabase', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={qc}>
        <Badge />
      </QueryClientProvider>,
    )
    expect(await screen.findByLabelText('7 conversas não lidas')).toHaveTextContent('7')
  })

  it('zero não mostra nada; acima de 99 mostra 99+', () => {
    const { container } = render(<Contador valor={0} />)
    expect(container).toBeEmptyDOMElement()
    expect(formatarContador(99)).toBe('99')
    expect(formatarContador(1284)).toBe('99+')
  })
})
