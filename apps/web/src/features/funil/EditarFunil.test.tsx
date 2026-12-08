import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api'
import type { Etapa } from '@/lib/tipos'
import { EditarFunilDialog } from './EditarFunil'
import type { FunilComEtapas } from './hooks-funis'

const h = vi.hoisted(() => ({ del: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, delete: h.del } }
})

const etapa = (id: string, nome: string, posicao: number, tipo: Etapa['tipo'] = 'normal'): Etapa =>
  ({ id, nome, posicao, tipo, funil_id: 'f1', conta_id: 'ct', criado_em: '' }) as Etapa

const funil = {
  id: 'f1',
  nome: 'Pós-venda e renovação de contratos corporativos',
  conta_id: 'ct',
  criado_em: '',
  etapas: [
    etapa('e1', 'Novo contato vindo do WhatsApp', 1),
    etapa('e2', 'Proposta enviada aguardando retorno', 2),
    etapa('e3', 'Fechado', 3, 'ganho'),
    etapa('e4', 'Desistiu', 4, 'perdido'),
  ],
} as FunilComEtapas

function abrir() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const aoExcluido = vi.fn()
  render(
    <QueryClientProvider client={qc}>
      <EditarFunilDialog funil={funil} aberto aoMudar={vi.fn()} aoExcluido={aoExcluido} />
    </QueryClientProvider>,
  )
  return { aoExcluido }
}

beforeEach(() => h.del.mockReset())

describe('EditarFunilDialog (painel lateral)', () => {
  it('mostra nome e etapas na ordem', () => {
    abrir()
    expect(screen.getByRole('dialog', { name: 'Editar funil' })).toBeInTheDocument()
    expect(screen.getByLabelText('Nome do funil')).toHaveValue(funil.nome)
    expect(screen.getAllByRole('textbox', { name: /^Nome da etapa/ }).map((i) => (i as HTMLInputElement).value)).toEqual([
      'Novo contato vindo do WhatsApp',
      'Proposta enviada aguardando retorno',
      'Fechado',
      'Desistiu',
    ])
  })

  it('409 ao excluir o funil aparece dentro da confirmação', async () => {
    h.del.mockRejectedValueOnce(new ApiError(409, 'funil_com_leads', 'Este funil tem leads. Mova os leads antes de excluir.'))
    const { aoExcluido } = abrir()
    await userEvent.click(screen.getByRole('button', { name: 'Excluir funil' }))
    const confirmacao = await screen.findByRole('alertdialog')
    await userEvent.click(within(confirmacao).getByRole('button', { name: 'Excluir funil' }))
    expect(await within(confirmacao).findByRole('alert')).toHaveTextContent('Este funil tem leads.')
    expect(aoExcluido).not.toHaveBeenCalled()
  })
})
