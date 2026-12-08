import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MembroAdmin } from './hooks'
import { UsuariosPagina } from './UsuariosPagina'

const h = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), sucesso: vi.fn(), erro: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: { error: h.erro, success: h.sucesso } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, get: h.get, post: h.post } }
})
vi.mock('../auth/sessao', () => ({
  useEuObrigatorio: () => ({ usuarioId: 'u-admin', contaId: 'ct', papel: 'admin', nome: 'Mariana Albuquerque' }),
}))

const admin: MembroAdmin = {
  usuarioId: 'u-admin',
  nome: 'Mariana Albuquerque de Souza Figueiredo',
  email: 'mariana.albuquerque@example.test',
  papel: 'admin',
  status: 'ativo',
  criadoEm: '2026-11-02T12:00:00Z',
}
const pendente: MembroAdmin = {
  usuarioId: 'u-pend',
  nome: 'José Carlos Nascimento Pereira',
  email: 'jose.carlos.nascimento.pereira@example.test',
  papel: 'atendente',
  status: 'pendente',
  criadoEm: '2026-12-01T09:30:00Z',
}
const ativo: MembroAdmin = {
  usuarioId: 'u-ativo',
  nome: 'Ana Beatriz Oliveira',
  email: 'ana.oliveira@example.test',
  papel: 'atendente',
  status: 'ativo',
  criadoEm: '2026-12-03T15:10:00Z',
}

function abrir(membros: MembroAdmin[]) {
  h.get.mockResolvedValue(membros)
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <UsuariosPagina />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  h.get.mockReset()
  h.post.mockReset()
  h.sucesso.mockReset()
  h.erro.mockReset()
})

describe('UsuariosPagina', () => {
  it('lista papel e status, com "Reenviar convite" só para pendente', async () => {
    abrir([admin, pendente, ativo])
    const linhaPendente = (await screen.findByText(pendente.nome)).closest('li')!
    expect(h.get).toHaveBeenCalledWith('/api/membros', expect.anything())
    expect(within(linhaPendente).getByText('Convite pendente')).toBeInTheDocument()
    expect(within(linhaPendente).getByText('Atendente')).toBeInTheDocument()
    expect(within(linhaPendente).getByRole('button', { name: /Reenviar convite/ })).toBeInTheDocument()

    const linhaAtivo = screen.getByText(ativo.nome).closest('li')!
    expect(within(linhaAtivo).getByText('Ativo')).toBeInTheDocument()
    expect(within(linhaAtivo).queryByRole('button', { name: /Reenviar convite/ })).not.toBeInTheDocument()

    const linhaAdmin = screen.getByText(admin.nome).closest('li')!
    expect(within(linhaAdmin).getByText('(você)')).toBeInTheDocument()
    expect(within(linhaAdmin).getByText('Admin')).toBeInTheDocument()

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
})
