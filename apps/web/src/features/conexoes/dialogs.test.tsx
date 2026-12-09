import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api'
import type { Conexao } from '@/lib/tipos'
import { separarPorAcesso } from './acessos'
import { EditarConexaoDialog, UsuariosConexaoDialog } from './dialogs'

const h = vi.hoisted(() => ({ patch: vi.fn(), put: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, patch: h.patch, put: h.put } }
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

beforeEach(() => {
  h.patch.mockReset()
  h.put.mockReset()
})

describe('EditarConexaoDialog', () => {
  it('mostra URL, instância e token opcional, com o aviso do webhook', () => {
    abrir()
    expect(screen.getByLabelText('URL da Evolution')).toHaveValue('https://evo.test')
    expect(screen.getByLabelText('Instância')).toHaveValue('comercial')
    expect(screen.getByLabelText('Token da instância')).toHaveValue('')
    expect(screen.getByText('Deixe em branco para manter')).toBeInTheDocument()
    expect(screen.getByText(/Nome e funil são salvos sem falar com a Evolution/)).toBeInTheDocument()
    expect(screen.getByText(/substitui o webhook da instância/)).toBeInTheDocument()
  })

  it.each([
    [422, 'Não foi possível acessar a instância na Evolution.'],
    [409, 'Essa instância já está em uso.'],
  ])('erro %i aparece dentro do dialog', async (status, mensagem) => {
    h.patch.mockRejectedValueOnce(new ApiError(status, 'x', mensagem))
    const { aoFechar } = abrir()
    await userEvent.clear(screen.getByLabelText('Instância'))
    await userEvent.type(screen.getByLabelText('Instância'), 'vendas')
    await userEvent.type(screen.getByLabelText('Token da instância'), 'token-de-teste')
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(mensagem)
    expect(h.patch).toHaveBeenCalledWith('/api/conexoes/cx1', { instancia: 'vendas', token: 'token-de-teste' })
    expect(aoFechar).not.toHaveBeenCalled()
  })

  it.each([
    ['Instância', 'vendas'],
    ['URL da Evolution', 'https://outra.test'],
  ])('trocar %s exige o token', async (campo, valor) => {
    const { aoFechar } = abrir()
    const token = screen.getByLabelText('Token da instância')
    expect(token).not.toBeRequired()
    await userEvent.clear(screen.getByLabelText(campo))
    await userEvent.type(screen.getByLabelText(campo), valor)
    expect(token).toBeRequired()
    expect(screen.getByText('Informe o token para trocar a URL ou a instância.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(h.patch).not.toHaveBeenCalled()
    expect(aoFechar).not.toHaveBeenCalled()
  })

  it('mudar só o nome não exige o token', async () => {
    h.patch.mockResolvedValueOnce({ ...conexao, nome: 'Vendas' })
    abrir()
    await userEvent.clear(screen.getByLabelText('Nome'))
    await userEvent.type(screen.getByLabelText('Nome'), 'Vendas')
    expect(screen.getByLabelText('Token da instância')).not.toBeRequired()
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(h.patch).toHaveBeenCalledWith('/api/conexoes/cx1', { nome: 'Vendas' })
  })
})

const membro = (usuario_id: string, nome: string, cargo_id: 'cg-adm' | 'cg-at') => ({
  usuario_id,
  nome,
  cargo_id,
  email: `${usuario_id}@example.test`,
  conta_id: 'ct',
  criado_em: '',
})

function abrirAcessos() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  qc.setQueryData(['membros'], [
    membro('ad', 'Ana Admin', 'cg-adm'),
    membro('u1', 'Bruno', 'cg-at'),
    membro('u2', 'Carla', 'cg-at'),
    membro('u3', 'Davi', 'cg-at'),
  ])
  qc.setQueryData(['cargos-conta'], [
    { id: 'cg-adm', nome: 'Administrador', acesso_total: true, cargo_permissoes: [] },
    { id: 'cg-at', nome: 'Atendente', acesso_total: false, cargo_permissoes: [{ chave: 'mensagens.ver' }] },
  ])
  qc.setQueryData(['usuario-conexoes', 'cx1'], ['u1', 'u2'])
  render(
    <QueryClientProvider client={qc}>
      <UsuariosConexaoDialog conexao={conexao} aoFechar={vi.fn()} />
    </QueryClientProvider>,
  )
}

describe('UsuariosConexaoDialog (só acesso ao número)', () => {
  it('separa quem tem acesso total dos demais', () => {
    const cargos = new Map([
      ['a', { acessoTotal: true }],
      ['b', { acessoTotal: false }],
    ])
    const r = separarPorAcesso([{ cargo_id: 'a' }, { cargo_id: 'b' }, { cargo_id: 'x' }], cargos)
    expect(r.acessoTotal).toHaveLength(1)
    expect(r.porNumero).toHaveLength(2)
  })

  it('acesso total travado; só checkboxes, sem perfis; salvar manda os ids', async () => {
    h.put.mockResolvedValueOnce({ usuarioIds: ['u2', 'u3'] })
    abrirAcessos()
    expect(screen.getByText('O que cada pessoa pode fazer no número vem do cargo dela.')).toBeInTheDocument()
    expect(screen.getByLabelText('Ana Admin: acesso total')).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: 'Acesso de Bruno' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Acesso de Davi' })).not.toBeChecked()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    expect(screen.queryByText(/Supervisor|Personalizado/)).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('checkbox', { name: 'Acesso de Davi' }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Acesso de Bruno' }))
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))

    expect(h.put).toHaveBeenCalledWith('/api/conexoes/cx1/usuarios', { usuarioIds: ['u2', 'u3'] })
  })
})
