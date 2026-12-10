import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api'
import { filtrarProdutos, type Produto } from './hooks-produtos'
import { AVISO_EM_USO, ProdutosPagina } from './ProdutosPagina'

const h = vi.hoisted(() => ({
  produtos: [] as unknown[],
  erro: null as unknown,
  pendente: false,
  post: vi.fn(),
  patch: vi.fn(),
  del: vi.fn(),
  sucesso: vi.fn(),
  toastErro: vi.fn(),
}))

vi.mock('@/lib/supabase', () => {
  const cadeia: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'order']) cadeia[m] = () => cadeia
  cadeia.then = (ok: (r: unknown) => unknown) =>
    h.pendente ? new Promise(() => {}) : ok({ data: h.erro ? null : h.produtos, error: h.erro })
  return { supabase: { from: () => cadeia } }
})
vi.mock('@/lib/realtime', () => ({ useRealtime: vi.fn() }))
vi.mock('sonner', () => ({ toast: { error: h.toastErro, success: h.sucesso } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, post: h.post, patch: h.patch, delete: h.del } }
})

const NOME_LONGO = 'Plano anual de atendimento com suporte prioritário e implantação assistida para equipes grandes'

const produto = (id: string, nome: string, preco: number, arquivado = false): Produto => ({
  id,
  nome,
  preco,
  arquivado_em: arquivado ? '2026-12-01T10:00:00Z' : null,
  conta_id: 'ct',
  criado_em: '',
  atualizado_em: '',
})

function abrir() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <ProdutosPagina />
    </QueryClientProvider>,
  )
}

/** Nomes da lista de produtos (cartão), na ordem. */
const nomesNaLista = () =>
  screen
    .getAllByRole('listitem')
    .map((li) => li.querySelector('span[title]')?.getAttribute('title'))
    .filter(Boolean)

beforeEach(() => {
  h.produtos = [
    produto('p1', 'Consultoria', 1500),
    produto('p2', NOME_LONGO, 1234.5),
    produto('p3', 'Plano mensal', 99.9, true),
  ]
  h.erro = null
  h.pendente = false
  for (const f of [h.post, h.patch, h.del, h.sucesso, h.toastErro]) f.mockReset()
})

describe('filtrarProdutos', () => {
  it('separa ativos e arquivados e busca sem acento', () => {
    const r = filtrarProdutos([produto('a', 'Implantação', 1), produto('b', 'Suporte', 1, true)], 'IMPLANTACAO')
    expect(r.ativos.map((p) => p.id)).toEqual(['a'])
    expect(r.arquivados.map((p) => p.id)).toEqual(['b'])
    expect(r.ativosFiltrados.map((p) => p.id)).toEqual(['a'])
    expect(r.arquivadosFiltrados).toEqual([])
  })
})

describe('ProdutosPagina', () => {
  it('carregando', () => {
    h.pendente = true
    abrir()
    expect(screen.getByRole('list', { name: 'Carregando produtos' })).toHaveAttribute('aria-busy', 'true')
  })

  it('erro com "Tentar de novo"', async () => {
    h.erro = new Error('falhou')
    abrir()
    expect(await screen.findByText('Não foi possível carregar os produtos.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument()
  })

  it('vazio: convida a criar o primeiro produto', async () => {
    h.produtos = []
    abrir()
    expect(await screen.findByText('Nenhum produto ainda')).toBeInTheDocument()
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Novo produto' }))
    expect(screen.getByRole('textbox', { name: 'Nome do produto' })).toHaveFocus()
  })

  it('ativos com preço; nome longo trunca com title; arquivados à parte', async () => {
    abrir()
    expect(await screen.findByText('Consultoria')).toBeInTheDocument()
    expect(nomesNaLista()).toEqual(['Consultoria', NOME_LONGO])
    expect(screen.getByTitle(NOME_LONGO)).toHaveClass('truncate')
    expect(screen.getByText('R$ 1.234,50')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /Ativos/ })).toHaveTextContent('2')

    await userEvent.click(screen.getByRole('tab', { name: /Arquivados/ }))
    expect(nomesNaLista()).toEqual(['Plano mensal'])
    expect(screen.getByRole('button', { name: 'Desarquivar Plano mensal' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Editar Plano mensal' })).not.toBeInTheDocument()
  })

  it('busca sem acento; sem resultado mostra "Limpar busca"', async () => {
    abrir()
    await screen.findByText('Consultoria')
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar produto' }), 'CONSULT')
    expect(nomesNaLista()).toEqual(['Consultoria'])
    await userEvent.type(screen.getByRole('searchbox', { name: 'Buscar produto' }), 'xyz')
    expect(screen.getByText('Nenhum produto encontrado')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Limpar busca' }))
    expect(nomesNaLista()).toHaveLength(2)
  })

  it('cria com nome e preço em reais', async () => {
    h.post.mockResolvedValueOnce(produto('p9', 'Treinamento', 2000))
    abrir()
    await screen.findByText('Consultoria')
    await userEvent.click(screen.getByRole('button', { name: 'Novo produto' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Nome do produto' }), ' Treinamento ')
    await userEvent.type(screen.getByRole('textbox', { name: 'Preço em reais' }), '2.000,00')
    await userEvent.click(screen.getByRole('button', { name: 'Criar' }))
    expect(h.post).toHaveBeenCalledWith('/api/produtos', { nome: 'Treinamento', preco: 2000 })
    expect(h.sucesso).toHaveBeenCalledWith('Produto criado')
  })

  it('preço inválido ou nome repetido aparecem no formulário', async () => {
    abrir()
    await screen.findByText('Consultoria')
    await userEvent.click(screen.getByRole('button', { name: 'Novo produto' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Nome do produto' }), 'Consultoria')
    await userEvent.type(screen.getByRole('textbox', { name: 'Preço em reais' }), 'abc')
    await userEvent.click(screen.getByRole('button', { name: 'Criar' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Valor inválido')
    expect(h.post).not.toHaveBeenCalled()

    h.post.mockRejectedValueOnce(new ApiError(409, 'nome_repetido', 'Já existe.'))
    await userEvent.clear(screen.getByRole('textbox', { name: 'Preço em reais' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Preço em reais' }), '10')
    await userEvent.click(screen.getByRole('button', { name: 'Criar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Já existe um produto ativo com esse nome.')
  })

  it('edita só o que mudou; Esc cancela', async () => {
    h.patch.mockResolvedValue({})
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Editar Consultoria' }))
    const preco = screen.getByRole('textbox', { name: 'Preço em reais' })
    expect(preco).toHaveValue('1500')
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('form', { name: /Editar produto/ })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Editar Consultoria' }))
    await userEvent.clear(screen.getByRole('textbox', { name: 'Preço em reais' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Preço em reais' }), '1800,5{enter}')
    expect(h.patch).toHaveBeenCalledWith('/api/produtos/p1', { preco: 1800.5 })
  })

  it('arquivar e desarquivar', async () => {
    h.patch.mockResolvedValue({})
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Arquivar Consultoria' }))
    expect(h.patch).toHaveBeenCalledWith('/api/produtos/p1', { arquivado: true })
    expect(h.sucesso).toHaveBeenCalledWith('Produto arquivado')
    await userEvent.click(screen.getByRole('tab', { name: /Arquivados/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Desarquivar Plano mensal' }))
    expect(h.patch).toHaveBeenCalledWith('/api/produtos/p3', { arquivado: false })
  })

  it('excluir produto em uso (409) explica e oferece arquivar', async () => {
    h.del.mockRejectedValueOnce(new ApiError(409, 'produto_em_uso', 'O produto está em negócios.'))
    h.patch.mockResolvedValue({})
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir Consultoria' }))
    const dialogo = await screen.findByRole('alertdialog')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Excluir' }))
    expect(h.del).toHaveBeenCalledWith('/api/produtos/p1')
    expect(await within(dialogo).findByRole('alert')).toHaveTextContent(AVISO_EM_USO)
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Arquivar' }))
    expect(h.patch).toHaveBeenCalledWith('/api/produtos/p1', { arquivado: true })
    expect(h.sucesso).toHaveBeenCalledWith('Produto arquivado')
  })

  it('excluir sem uso', async () => {
    h.del.mockResolvedValueOnce(undefined)
    abrir()
    await userEvent.click(await screen.findByRole('button', { name: 'Excluir Consultoria' }))
    const dialogo = await screen.findByRole('alertdialog')
    expect(dialogo).toHaveTextContent('Não dá para desfazer.')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Excluir' }))
    expect(h.sucesso).toHaveBeenCalledWith('Produto excluído')
  })
})
