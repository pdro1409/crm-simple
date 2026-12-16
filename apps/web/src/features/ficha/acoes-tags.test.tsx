import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Chave } from '@/lib/permissoes'
import type { Tag } from '@/lib/tipos'
import { SecaoAcoes } from './SecaoAcoes'
import { TagsLead } from './TagsLead'

const h = vi.hoisted(() => ({
  post: vi.fn(),
  delete: vi.fn(),
  permissoes: new Set<string>(),
  manuais: [] as { id: string; nome: string }[],
}))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/realtime', () => ({ useRealtime: () => {} }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, post: h.post, delete: h.delete } }
})
vi.mock('../auth/sessao', () => ({ usePode: (c: Chave) => h.permissoes.has(c) }))
vi.mock('../automacoes/hooks', async (original) => ({
  ...(await original<typeof import('../automacoes/hooks')>()),
  useAutomacoesManuais: () => ({ data: h.manuais, isPending: false, isError: false }),
}))
vi.mock('../negocios/NovoNegocioDialog', () => ({
  NovoNegocioDialog: ({ aberto }: { aberto: boolean }) => (aberto ? <div role="dialog" aria-label="Novo negócio" /> : null),
}))

const tag = (id: string, nome: string): Tag => ({ id, nome, cor: 'azul', conta_id: 'ct', criado_em: '' })
const LEAD = { id: 'l1', nome: 'Ana Souza', telefone: '5511987654321' }

function envolver(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } })
  qc.setQueryData(['tags'], [tag('t1', 'VIP'), tag('t2', 'Quente')])
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  h.post.mockReset().mockResolvedValue({ eventoId: 1 })
  h.delete.mockReset().mockResolvedValue(undefined)
  h.permissoes = new Set(['leads.editar', 'negocios.editar', 'mensagens.enviar'])
  h.manuais = []
})

describe('TagsLead (cabeçalho da ficha)', () => {
  it('chips das tags e a pílula "+ Adicionar tags"', () => {
    envolver(<TagsLead leadId="l1" tagIds={['t1']} />)
    expect(screen.getByText('VIP')).toBeInTheDocument()
    expect(screen.queryByText('Quente')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Adicionar tags' })).toHaveClass('rounded-full')
  })

  it('o "×" do chip tira a tag', async () => {
    envolver(<TagsLead leadId="l1" tagIds={['t1']} />)
    await userEvent.click(screen.getByRole('button', { name: /Remover.*VIP/ }))
    expect(h.delete).toHaveBeenCalledWith('/api/leads/l1/tags/t1')
  })

  it('sem leads.editar e sem tags, não mostra nada', () => {
    h.permissoes = new Set()
    const { container } = envolver(<TagsLead leadId="l1" tagIds={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('SecaoAcoes', () => {
  it('"+ Adicionar negócio" abre o Novo negócio', async () => {
    envolver(<SecaoAcoes lead={LEAD} />)
    await userEvent.click(screen.getByRole('button', { name: 'Adicionar negócio' }))
    expect(screen.getByRole('dialog', { name: 'Novo negócio' })).toBeInTheDocument()
  })

  it('"+ Executar automação" lista as manuais e dispara pela conversa', async () => {
    h.manuais = [{ id: 'a1', nome: 'Boas-vindas' }]
    envolver(<SecaoAcoes lead={LEAD} conversaId="cv1" />)
    await userEvent.click(screen.getByRole('button', { name: 'Executar automação' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Boas-vindas' }))
    await waitFor(() =>
      expect(h.post).toHaveBeenCalledWith('/api/leads/l1/automacoes/a1/disparar', { conversaId: 'cv1' }),
    )
  })

  it('as duas pílulas ficam na mesma linha (flex-wrap, gap-2) e compactas', () => {
    envolver(<SecaoAcoes lead={LEAD} />)
    const linha = screen.getByTestId('acoes-ficha')
    expect(linha).toHaveClass('flex', 'flex-wrap', 'gap-2')
    expect(linha).not.toHaveClass('flex-col')
    for (const nome of ['Adicionar negócio', 'Executar automação']) {
      const botao = screen.getByRole('button', { name: nome })
      expect(botao.parentElement).toBe(linha)
      expect(botao).toHaveClass('px-2.5', 'text-xs')
    }
  })

  it('sem automação manual publicada, avisa', async () => {
    envolver(<SecaoAcoes lead={LEAD} />)
    await userEvent.click(screen.getByRole('button', { name: 'Executar automação' }))
    expect(await screen.findByText('Nenhuma automação manual publicada.')).toBeInTheDocument()
  })

  it('cada ação segue a sua permissão; sem nenhuma, a seção some', () => {
    h.permissoes = new Set(['mensagens.enviar'])
    const { unmount } = envolver(<SecaoAcoes lead={LEAD} />)
    expect(screen.queryByRole('button', { name: 'Adicionar negócio' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Executar automação' })).toBeInTheDocument()
    unmount()
    h.permissoes = new Set()
    envolver(<SecaoAcoes lead={LEAD} />)
    expect(screen.queryByRole('button', { name: 'Ações' })).not.toBeInTheDocument()
  })
})
