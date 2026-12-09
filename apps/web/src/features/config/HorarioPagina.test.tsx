import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api'
import type { LinhaHorario } from './horario'
import { HorarioPagina } from './HorarioPagina'

const h = vi.hoisted(() => ({
  linhas: [] as unknown[],
  erroLeitura: null as unknown,
  put: vi.fn(),
  sucesso: vi.fn(),
}))

vi.mock('@/lib/supabase', () => {
  const consulta = {
    select: () => consulta,
    order: () => consulta,
    then: (ok: (r: unknown) => unknown, falha?: (e: unknown) => unknown) =>
      Promise.resolve({ data: h.erroLeitura ? null : h.linhas, error: h.erroLeitura }).then(ok, falha),
  }
  return { supabase: { from: () => consulta } }
})
// A resposta fora do horário tem teste próprio (RespostaForaHorario.test.tsx).
vi.mock('./RespostaForaHorario', () => ({ RespostaForaHorario: () => null }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: h.sucesso } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, put: h.put } }
})

function abrir(linhas: LinhaHorario[]) {
  h.linhas = linhas
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <HorarioPagina />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  // O Switch do Radix mede o próprio tamanho.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  h.put.mockReset()
  h.sucesso.mockReset()
  h.erroLeitura = null
})

describe('HorarioPagina', () => {
  it('nunca configurado: aviso e seg–sex 08:00–18:00 pré-preenchidos', async () => {
    abrir([])
    expect(await screen.findByText('Sem horário definido: as automações consideram sempre aberto')).toBeInTheDocument()
    for (const dia of ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta']) {
      expect(screen.getByRole('switch', { name: dia })).toBeChecked()
      expect(screen.getByRole('combobox', { name: `Início, ${dia}` })).toHaveValue('08:00')
      expect(screen.getByRole('combobox', { name: `Fim, ${dia}` })).toHaveValue('18:00')
    }
    expect(screen.getByRole('switch', { name: 'Sábado' })).not.toBeChecked()
    expect(screen.getByRole('switch', { name: 'Domingo' })).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeEnabled()
  })

  it('mostra "Fim antes do início" inline e bloqueia o salvar', async () => {
    abrir([{ dia_semana: 1, inicio: '08:00:00', fim: '18:00:00' }])
    const fim = await screen.findByRole('combobox', { name: 'Fim, Segunda' })
    expect(screen.queryByText('Fim antes do início')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled()

    await userEvent.selectOptions(fim, '07:00')
    const erro = screen.getByText('Fim antes do início')
    expect(fim).toHaveAttribute('aria-invalid', 'true')
    expect(fim).toHaveAttribute('aria-describedby', erro.id)

    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(h.put).not.toHaveBeenCalled()
    expect(screen.getByText('Corrija os horários marcados.')).toBeInTheDocument()
  })

  it('salvar envia as faixas no formato da API e avisa', async () => {
    h.put.mockImplementation((_caminho: string, corpo: { faixas: unknown[] }) => Promise.resolve(corpo))
    abrir([{ dia_semana: 1, inicio: '08:00:00', fim: '12:00:00' }])
    await userEvent.click(await screen.findByRole('switch', { name: 'Domingo' }))
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar faixa em Segunda' }))
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Fim, Segunda, faixa 2' }), '24:00')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))

    expect(h.put).toHaveBeenCalledWith('/api/horario-comercial', {
      faixas: [
        { diaSemana: 1, inicio: '08:00', fim: '12:00' },
        { diaSemana: 1, inicio: '12:00', fim: '24:00' },
        { diaSemana: 0, inicio: '08:00', fim: '18:00' },
      ],
    })
    await vi.waitFor(() => expect(h.sucesso).toHaveBeenCalledWith('Horário salvo'))
    expect(screen.getByText(/^Salvo às \d{2}:\d{2}$/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled()
  })

  it('falha ao salvar mantém os campos e mostra a mensagem da API', async () => {
    h.put.mockRejectedValue(new ApiError(422, 'invalido', 'Faixas se sobrepõem na segunda.'))
    abrir([])
    await userEvent.click(await screen.findByRole('button', { name: 'Salvar' }))
    expect(await screen.findByText('Faixas se sobrepõem na segunda.')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Início, Segunda' })).toHaveValue('08:00')
  })

  it('erro de leitura oferece tentar de novo', async () => {
    h.erroLeitura = new Error('falhou')
    abrir([])
    expect(await screen.findByText('Não foi possível carregar o horário.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument()
  })
})
