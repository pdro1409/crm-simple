import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api'
import { ExcluirLeadDialog } from './ExcluirLeadDialog'

const h = vi.hoisted(() => ({ get: vi.fn(), delete: vi.fn(), sucesso: vi.fn(), erro: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: { success: h.sucesso, error: h.erro } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, get: h.get, delete: h.delete } }
})

function abrir() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const invalidar = vi.spyOn(qc, 'invalidateQueries')
  const aoFechar = vi.fn()
  render(
    <QueryClientProvider client={qc}>
      <ExcluirLeadDialog lead={{ id: 'l1', nome: 'Ana Souza' }} aoFechar={aoFechar} />
    </QueryClientProvider>,
  )
  return { invalidar, aoFechar }
}

beforeEach(() => {
  h.get.mockReset()
  h.delete.mockReset().mockResolvedValue(null)
  h.sucesso.mockReset()
  h.erro.mockReset()
})

describe('ExcluirLeadDialog', () => {
  it('pode excluir: mostra quantas conversas vão junto, chama o DELETE e invalida leads, funil e conversas', async () => {
    h.get.mockResolvedValue({ podeExcluir: true, motivo: null, conversas: 2 })
    const { invalidar, aoFechar } = abrir()
    expect(screen.getByRole('alertdialog', { name: 'Excluir Ana Souza?' })).toBeInTheDocument()
    expect(screen.getByText('Isso apaga o lead, as conversas e as mensagens. Não dá para desfazer.')).toBeInTheDocument()
    expect(await screen.findByText('2 conversas serão apagadas.')).toBeInTheDocument()
    expect(h.get).toHaveBeenCalledWith('/api/leads/l1/exclusao', expect.anything())

    await userEvent.click(screen.getByRole('button', { name: 'Excluir lead' }))
    expect(h.delete).toHaveBeenCalledWith('/api/leads/l1')
    await vi.waitFor(() => expect(aoFechar).toHaveBeenCalled())
    const chaves = invalidar.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey))
    expect(chaves).toEqual(expect.arrayContaining(['["leads"]', '["funil-leads"]', '["funil-contagens"]', '["conversas"]']))
    expect(h.sucesso).toHaveBeenCalledWith('Lead excluído', expect.anything())
  })

  it('com conversas que a pessoa não vê: botão desabilitado e o motivo visível', async () => {
    h.get.mockResolvedValue({ podeExcluir: false, motivo: 'O lead tem conversas que você não vê.', conversas: null })
    abrir()
    expect(await screen.findByRole('alert')).toHaveTextContent('O lead tem conversas que você não vê.')
    // Só o motivo: nada sobre quantas conversas existem.
    expect(screen.queryByText(/conversas? será|conversas serão|Sem conversas/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Excluir lead' })).toBeDisabled()
    expect(h.delete).not.toHaveBeenCalled()
  })

  it('enquanto verifica, o botão fica desabilitado', () => {
    h.get.mockReturnValue(new Promise(() => {}))
    abrir()
    expect(screen.getByText('Verificando…')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Excluir lead' })).toBeDisabled()
  })

  it('409 lead_conversas_mudaram: toast com a mensagem e confere de novo', async () => {
    h.get.mockResolvedValue({ podeExcluir: true, motivo: null, conversas: 1 })
    h.delete.mockRejectedValueOnce(
      new ApiError(409, 'lead_conversas_mudaram', 'O lead recebeu uma conversa nova. Confira e tente de novo.'),
    )
    const { aoFechar } = abrir()
    await screen.findByText('1 conversa será apagada.')
    await userEvent.click(screen.getByRole('button', { name: 'Excluir lead' }))
    await vi.waitFor(() =>
      expect(h.erro).toHaveBeenCalledWith('O lead recebeu uma conversa nova. Confira e tente de novo.'),
    )
    await vi.waitFor(() => expect(h.get).toHaveBeenCalledTimes(2))
    expect(aoFechar).not.toHaveBeenCalled()
  })
})
