import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api'
import type { Conexao } from '@/lib/tipos'
import { EditarConexaoDialog } from './dialogs'

const h = vi.hoisted(() => ({ patch: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, patch: h.patch } }
})

const conexao: Conexao = {
  id: 'cx1',
  conta_id: 'ct',
  criado_em: '',
  evolution_url: 'https://evo.test',
  funil_entrada_id: 'f1',
  instancia: 'comercial',
  nome: 'Comercial',
  numero: null,
  status: 'conectado',
  status_atualizado_em: null,
  token_final4: 'abcd',
}

function abrir() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  qc.setQueryData(['funis'], [{ id: 'f1', nome: 'Atendimento', etapas: [] }])
  const aoFechar = vi.fn()
  render(
    <QueryClientProvider client={qc}>
      <EditarConexaoDialog conexao={conexao} aoFechar={aoFechar} />
    </QueryClientProvider>,
  )
  return { aoFechar }
}

beforeEach(() => h.patch.mockReset())

describe('EditarConexaoDialog', () => {
  it('mostra URL, instância e token opcional, com o aviso do webhook', () => {
    abrir()
    expect(screen.getByLabelText('URL da Evolution')).toHaveValue('https://evo.test')
    expect(screen.getByLabelText('Instância')).toHaveValue('comercial')
    expect(screen.getByLabelText('Token da instância')).toHaveValue('')
    expect(screen.getByText('Deixe em branco para manter')).toBeInTheDocument()
    expect(screen.getByText(/webhook da instância será substituído/)).toBeInTheDocument()
  })

  it.each([
    [422, 'Não foi possível acessar a instância na Evolution.'],
    [409, 'Essa instância já está em uso.'],
  ])('erro %i aparece dentro do dialog', async (status, mensagem) => {
    h.patch.mockRejectedValueOnce(new ApiError(status, 'x', mensagem))
    const { aoFechar } = abrir()
    await userEvent.clear(screen.getByLabelText('Instância'))
    await userEvent.type(screen.getByLabelText('Instância'), 'vendas')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(mensagem)
    expect(h.patch).toHaveBeenCalledWith('/api/conexoes/cx1', { instancia: 'vendas' })
    expect(aoFechar).not.toHaveBeenCalled()
  })
})
