import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api'
import type { Cargo } from '../cargos/hooks'
import type { MembroAdmin } from './hooks'
import { UsuariosPagina } from './UsuariosPagina'

const h = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), sucesso: vi.fn(), erro: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: { error: h.erro, success: h.sucesso } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, get: h.get, post: h.post, patch: h.patch } }
})
vi.mock('../auth/sessao', () => ({
  CHAVE_EU: 'eu',
  useEuObrigatorio: () => ({
    usuarioId: 'u-admin',
    contaId: 'ct',
    nome: 'Mariana Albuquerque',
    cargo: { id: 'cg-adm', nome: 'Administrador', acessoTotal: true },
    permissoes: [],
  }),
}))

const ADMINISTRADOR = { id: 'cg-adm', nome: 'Administrador', acessoTotal: true }
const ATENDENTE = { id: 'cg-at', nome: 'Atendente', acessoTotal: false }
const cargoApi = (c: typeof ADMINISTRADOR, membros: number): Cargo => ({
  ...c,
  sistema: c.acessoTotal,
  chaves: [],
  alcanceFunis: 'todos',
  alcanceLeads: 'todos',
  membros,
  criadoEm: '',
  atualizadoEm: '',
})
const CARGOS: Cargo[] = [cargoApi(ADMINISTRADOR, 1), cargoApi({ id: 'cg-sup', nome: 'Supervisor', acessoTotal: false }, 0), cargoApi(ATENDENTE, 2)]

const admin: MembroAdmin = {
  usuarioId: 'u-admin',
  nome: 'Mariana Albuquerque de Souza Figueiredo',
  email: 'mariana.albuquerque@example.test',
  cargo: ADMINISTRADOR,
  status: 'ativo',
  criadoEm: '2026-11-02T12:00:00Z',
}
const pendente: MembroAdmin = {
  usuarioId: 'u-pend',
  nome: 'José Carlos Nascimento Pereira',
  email: 'jose.carlos.nascimento.pereira@example.test',
  cargo: ATENDENTE,
  status: 'pendente',
  criadoEm: '2026-12-01T09:30:00Z',
}
const ativo: MembroAdmin = {
  usuarioId: 'u-ativo',
  nome: 'Ana Beatriz Oliveira',
  email: 'ana.oliveira@example.test',
  cargo: ATENDENTE,
  status: 'ativo',
  criadoEm: '2026-12-03T15:10:00Z',
}

function abrir(membros: MembroAdmin[], cargos: Cargo[] = CARGOS) {
  h.get.mockImplementation((caminho: string) => Promise.resolve(caminho === '/api/cargos' ? cargos : membros))
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <UsuariosPagina />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  // Radix Select no jsdom.
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.releasePointerCapture ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
  h.patch.mockReset()
  h.get.mockReset()
  h.post.mockReset()
  h.sucesso.mockReset()
  h.erro.mockReset()
})

describe('UsuariosPagina', () => {
  it('lista cargo e status, com "Reenviar convite" só para pendente', async () => {
    abrir([admin, pendente, ativo])
    const linhaPendente = (await screen.findByText(pendente.nome)).closest('li')!
    expect(h.get).toHaveBeenCalledWith('/api/membros', expect.anything())
    expect(within(linhaPendente).getByText('Convite pendente')).toBeInTheDocument()
    expect(within(linhaPendente).getByRole('combobox', { name: `Cargo de ${pendente.nome}` })).toHaveTextContent('Atendente')
    expect(within(linhaPendente).getByRole('button', { name: /Reenviar convite/ })).toBeInTheDocument()

    const linhaAtivo = screen.getByText(ativo.nome).closest('li')!
    expect(within(linhaAtivo).getByText('Ativo')).toBeInTheDocument()
    expect(within(linhaAtivo).queryByRole('button', { name: /Reenviar convite/ })).not.toBeInTheDocument()

    const linhaAdmin = screen.getByText(admin.nome).closest('li')!
    expect(within(linhaAdmin).getByText('(você)')).toBeInTheDocument()
    // Único Administrador: o cargo dele não muda.
    expect(within(linhaAdmin).getByRole('combobox', { name: `Cargo de ${admin.nome}` })).toBeDisabled()

    expect(screen.queryByText('Você é o único usuário. Convide sua equipe.')).not.toBeInTheDocument()
  })

  it('"Reenviar convite" chama a API e avisa', async () => {
    h.post.mockResolvedValueOnce({})
    abrir([admin, pendente])
    await userEvent.click(await screen.findByRole('button', { name: `Reenviar convite para ${pendente.nome}` }))
    expect(h.post).toHaveBeenCalledWith('/api/convites/u-pend/reenviar')
    await vi.waitFor(() => expect(h.sucesso).toHaveBeenCalledWith('Convite reenviado', expect.anything()))
  })

  it('com um usuário só, convida a equipe', async () => {
    abrir([admin])
    expect(await screen.findByText('Você é o único usuário. Convide sua equipe.')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /Convidar/ })).toHaveLength(2)
  })

  it('trocar o cargo chama o PATCH', async () => {
    h.patch.mockResolvedValueOnce({ usuarioId: ativo.usuarioId, cargo: { id: 'cg-sup', nome: 'Supervisor', acessoTotal: false } })
    abrir([admin, ativo])
    await userEvent.click(await screen.findByRole('combobox', { name: `Cargo de ${ativo.nome}` }))
    await userEvent.click(await screen.findByRole('option', { name: 'Supervisor' }))
    expect(h.patch).toHaveBeenCalledWith('/api/membros/u-ativo', { cargoId: 'cg-sup' })
    await vi.waitFor(() => expect(h.sucesso).toHaveBeenCalledWith('Cargo alterado', expect.anything()))
  })

  it('409 conta_sem_administrador vira uma mensagem clara', async () => {
    const outroAdmin = { ...ativo, cargo: ADMINISTRADOR }
    h.patch.mockRejectedValueOnce(new ApiError(409, 'conta_sem_administrador', 'texto técnico'))
    abrir([admin, outroAdmin])
    await userEvent.click(await screen.findByRole('combobox', { name: `Cargo de ${outroAdmin.nome}` }))
    await userEvent.click(await screen.findByRole('option', { name: 'Atendente' }))
    await vi.waitFor(() => expect(h.erro).toHaveBeenCalledWith('A conta precisa de pelo menos um Administrador.'))
  })

  it('convite pede cargo, com Atendente como padrão', async () => {
    h.post.mockResolvedValueOnce({})
    abrir([admin, ativo])
    await screen.findByText(ativo.nome)
    await userEvent.click(screen.getByRole('button', { name: /Convidar/ }))
    expect(await screen.findByRole('combobox', { name: 'Cargo' })).toHaveTextContent('Atendente')
    await userEvent.type(screen.getByLabelText('Nome'), 'Bruna Lima')
    await userEvent.type(screen.getByLabelText('E-mail'), 'bruna@example.test')
    await userEvent.click(screen.getByRole('button', { name: 'Enviar convite' }))
    expect(h.post).toHaveBeenCalledWith('/api/convites', { email: 'bruna@example.test', nome: 'Bruna Lima', cargoId: 'cg-at' })
  })

  it('sem Atendente, o convite começa sem cargo e exige escolher (nunca Administrador)', async () => {
    h.post.mockResolvedValueOnce({})
    abrir([admin, ativo], [CARGOS[0], CARGOS[1]])
    await screen.findByText(ativo.nome)
    await userEvent.click(screen.getByRole('button', { name: /Convidar/ }))
    const campo = await screen.findByRole('combobox', { name: 'Cargo' })
    expect(campo).toHaveTextContent('Escolha o cargo')
    await userEvent.type(screen.getByLabelText('Nome'), 'Bruna Lima')
    await userEvent.type(screen.getByLabelText('E-mail'), 'bruna@example.test')
    expect(screen.getByRole('button', { name: 'Enviar convite' })).toBeDisabled()
    await userEvent.click(campo)
    await userEvent.click(await screen.findByRole('option', { name: 'Supervisor' }))
    await userEvent.click(screen.getByRole('button', { name: 'Enviar convite' }))
    expect(h.post).toHaveBeenCalledWith('/api/convites', { email: 'bruna@example.test', nome: 'Bruna Lima', cargoId: 'cg-sup' })
  })

  it('trocar o próprio cargo saindo do Administrador pede confirmação', async () => {
    h.patch.mockResolvedValueOnce({ usuarioId: admin.usuarioId, cargo: ATENDENTE })
    abrir([admin, { ...ativo, cargo: ADMINISTRADOR }])
    await userEvent.click(await screen.findByRole('combobox', { name: `Cargo de ${admin.nome}` }))
    await userEvent.click(await screen.findByRole('option', { name: 'Atendente' }))
    const dialog = await screen.findByRole('alertdialog', { name: 'Trocar seu cargo para Atendente?' })
    expect(within(dialog).getByText('Você vai perder acesso a Cargos e Usuários.')).toBeInTheDocument()
    expect(h.patch).not.toHaveBeenCalled()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Trocar cargo' }))
    expect(h.patch).toHaveBeenCalledWith('/api/membros/u-admin', { cargoId: 'cg-at' })
  })

  it('cancelar a troca do próprio cargo não chama a API', async () => {
    abrir([admin, { ...ativo, cargo: ADMINISTRADOR }])
    await userEvent.click(await screen.findByRole('combobox', { name: `Cargo de ${admin.nome}` }))
    await userEvent.click(await screen.findByRole('option', { name: 'Supervisor' }))
    const dialog = await screen.findByRole('alertdialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))
    expect(h.patch).not.toHaveBeenCalled()
    expect(screen.getByRole('combobox', { name: `Cargo de ${admin.nome}` })).toHaveTextContent('Administrador')
  })

  it('trocar o cargo de outra pessoa não pede confirmação', async () => {
    h.patch.mockResolvedValueOnce({ usuarioId: ativo.usuarioId, cargo: ATENDENTE })
    abrir([admin, { ...ativo, cargo: ADMINISTRADOR }])
    await userEvent.click(await screen.findByRole('combobox', { name: `Cargo de ${ativo.nome}` }))
    await userEvent.click(await screen.findByRole('option', { name: 'Atendente' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(h.patch).toHaveBeenCalledWith('/api/membros/u-ativo', { cargoId: 'cg-at' })
  })
})
