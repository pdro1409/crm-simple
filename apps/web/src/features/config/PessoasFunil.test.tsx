import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BotaoPessoasFunil } from './PessoasFunil'

const h = vi.hoisted(() => ({
  post: vi.fn(),
  delete: vi.fn(),
  sucesso: vi.fn(),
  erro: vi.fn(),
  vinculos: [] as { funil_id: string; usuario_id: string }[],
  eu: { usuarioId: 'u-gestor', admin: false },
}))

const MEMBROS = [
  { usuario_id: 'u-ana', nome: 'Ana Restrita', cargo_id: 'cg-restrito', foto_path: null },
  { usuario_id: 'u-bia', nome: 'Bia Todos', cargo_id: 'cg-todos', foto_path: null },
  { usuario_id: 'u-cao', nome: 'Caio Admin', cargo_id: 'cg-adm', foto_path: null },
]
const CARGOS = [
  { id: 'cg-restrito', nome: 'Vendas', acesso_total: false, alcance_funis: 'proprios', cargo_permissoes: [] },
  { id: 'cg-todos', nome: 'Atendente', acesso_total: false, alcance_funis: 'todos', cargo_permissoes: [] },
  { id: 'cg-adm', nome: 'Administrador', acesso_total: true, alcance_funis: 'todos', cargo_permissoes: [] },
]

vi.mock('../auth/sessao', () => ({
  useEuObrigatorio: () => ({ usuarioId: h.eu.usuarioId }),
  useEhAdmin: () => h.eu.admin,
}))
vi.mock('sonner', () => ({ toast: { success: h.sucesso, error: h.erro } }))
vi.mock('@/lib/fotos-leads', () => ({ useFotoMembro: () => null }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (tabela: string) => {
      const dados = tabela === 'membros' ? MEMBROS : tabela === 'cargos' ? CARGOS : h.vinculos
      const q = {
        select: () => q,
        order: () => q,
        then: (ok: (v: { data: unknown; error: null }) => unknown) => Promise.resolve({ data: dados, error: null }).then(ok),
      }
      return q
    },
  },
}))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, post: h.post, delete: h.delete } }
})

function abrir() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <BotaoPessoasFunil funil={{ id: 'f1', nome: 'Vendas SP' }} />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.releasePointerCapture ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
  for (const f of [h.post, h.delete, h.sucesso, h.erro]) f.mockReset()
  h.eu = { usuarioId: 'u-gestor', admin: false }
  h.vinculos = [
    { funil_id: 'f1', usuario_id: 'u-ana' },
    { funil_id: 'f1', usuario_id: 'u-bia' },
    { funil_id: 'f2', usuario_id: 'u-cao' },
  ]
})

describe('Pessoas neste funil', () => {
  it('o botão mostra quantas pessoas estão no funil e abre a lista com o cargo de cada uma', async () => {
    abrir()
    const botao = await screen.findByRole('button', { name: 'Pessoas em Vendas SP' })
    expect(await within(botao).findByText('2 pessoas')).toBeInTheDocument()
    await userEvent.click(botao)
    const lista = await screen.findByRole('list', { name: 'Pessoas em Vendas SP' })
    const itens = within(lista).getAllByRole('listitem')
    expect(itens.map((i) => i.textContent)).toEqual([
      expect.stringContaining('Ana Restrita'),
      expect.stringContaining('Bia Todos'),
    ])
    // Quem o cargo já vê todos os funis: a lista não muda nada para ele.
    expect(within(itens[0]!).getByText('Vendas')).toBeInTheDocument()
    expect(within(itens[1]!).getByText('Atendente · vê todos os funis pelo cargo')).toBeInTheDocument()
  })

  it('adicionar: só quem não está no funil aparece; manda POST', async () => {
    h.post.mockResolvedValueOnce({})
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Pessoas em Vendas SP' }))
    await screen.findByRole('list', { name: 'Pessoas em Vendas SP' })
    await userEvent.click(screen.getByRole('combobox', { name: 'Adicionar pessoa' }))
    const opcoes = await screen.findAllByRole('option')
    expect(opcoes.map((o) => o.textContent)).toEqual(['Caio Admin'])
    await userEvent.click(screen.getByRole('option', { name: 'Caio Admin' }))
    expect(h.post).toHaveBeenCalledWith('/api/funis/f1/membros', { usuarioId: 'u-cao' })
    await vi.waitFor(() => expect(h.sucesso).toHaveBeenCalledWith('Pessoa adicionada', { description: 'Caio Admin' }))
  })

  it('remover: manda DELETE; erro da API vai para o toast', async () => {
    h.delete.mockRejectedValueOnce(new Error('falhou'))
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Pessoas em Vendas SP' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Remover Ana Restrita' }))
    expect(h.delete).toHaveBeenCalledWith('/api/funis/f1/membros/u-ana')
    await vi.waitFor(() => expect(h.erro).toHaveBeenCalled())
  })

  it('gestor sem acesso total não inclui nem tira a si mesmo', async () => {
    h.eu = { usuarioId: 'u-bia', admin: false }
    h.vinculos = [{ funil_id: 'f1', usuario_id: 'u-bia' }]
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Pessoas em Vendas SP' }))
    const lista = await screen.findByRole('list', { name: 'Pessoas em Vendas SP' })
    expect(within(lista).queryByRole('button', { name: 'Remover Bia Todos' })).not.toBeInTheDocument()
    expect(within(lista).getByText('Você')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('combobox', { name: 'Adicionar pessoa' }))
    const opcoes = await screen.findAllByRole('option')
    expect(opcoes.map((o) => o.textContent)).toEqual(['Ana Restrita', 'Caio Admin'])
  })

  it('o Administrador inclui a si mesmo', async () => {
    h.eu = { usuarioId: 'u-cao', admin: true }
    h.post.mockResolvedValueOnce({})
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Pessoas em Vendas SP' }))
    await screen.findByRole('list', { name: 'Pessoas em Vendas SP' })
    await userEvent.click(screen.getByRole('combobox', { name: 'Adicionar pessoa' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Caio Admin' }))
    expect(h.post).toHaveBeenCalledWith('/api/funis/f1/membros', { usuarioId: 'u-cao' })
  })

  it('funil sem ninguém: estado vazio', async () => {
    h.vinculos = []
    abrir()
    const botao = await screen.findByRole('button', { name: 'Pessoas em Vendas SP' })
    expect(await within(botao).findByText('0 pessoas')).toBeInTheDocument()
    await userEvent.click(botao)
    expect(await screen.findByText('Ninguém neste funil.')).toBeInTheDocument()
  })
})
