import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Tag } from '@/lib/tipos'
import { TagsCabecalho } from './TagsCabecalho'

const h = vi.hoisted(() => ({ post: vi.fn(), delete: vi.fn(), podeEditar: true }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('../auth/sessao', () => ({ usePode: () => h.podeEditar }))
vi.mock('@/lib/realtime', () => ({ useRealtime: () => {} }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, post: h.post, delete: h.delete } }
})

const tag = (id: string, nome: string): Tag => ({ id, nome, cor: 'azul', conta_id: 'ct', criado_em: '' })
const TAGS = [tag('t1', 'VIP'), tag('t2', 'Quente'), tag('t3', 'Orçamento'), tag('t4', 'Retorno'), tag('t5', 'Atacado')]

function abrir(tagIds: string[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  qc.setQueryData(['tags'], TAGS)
  qc.setQueryData(['lead', 'l1'], {
    id: 'l1',
    nome: 'Ana',
    telefone: '5511999990001',
    funil_id: 'f',
    etapa_id: 'e',
    foto_path: null,
    lead_tags: tagIds.map((tag_id) => ({ tag_id })),
  })
  render(
    <QueryClientProvider client={qc}>
      <TagsCabecalho leadId="l1" />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  Element.prototype.scrollIntoView ??= () => {}
  h.podeEditar = true
  h.post.mockReset().mockResolvedValue({})
  h.delete.mockReset().mockResolvedValue(undefined)
})

describe('Tags no cabeçalho do chat', () => {
  it('poucas tags: mostra todas, sem "+N"', () => {
    abrir(['t1', 't2'])
    const grupo = screen.getByRole('group', { name: 'Tags do lead' })
    expect(within(grupo).getByText('VIP')).toBeInTheDocument()
    expect(within(grupo).getByText('Quente')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Ver todas/ })).not.toBeInTheDocument()
  })

  it('muitas tags: 3 chips e "+N", que abre todas', async () => {
    abrir(['t1', 't2', 't3', 't4', 't5'])
    expect(screen.queryByText('Retorno')).not.toBeInTheDocument()
    const mais = screen.getByRole('button', { name: 'Ver todas as 5 tags' })
    expect(mais).toHaveTextContent('+2')
    await userEvent.click(mais)
    expect(await screen.findByText('Retorno')).toBeInTheDocument()
    expect(screen.getByText('Atacado')).toBeInTheDocument()
  })

  it('"×" remove a tag pela rota existente', async () => {
    abrir(['t1', 't2'])
    await userEvent.click(screen.getByRole('button', { name: 'Remover tag VIP' }))
    expect(h.delete).toHaveBeenCalledWith('/api/leads/l1/tags/t1')
    expect(screen.queryByText('VIP')).not.toBeInTheDocument()
  })

  it('"+ Tag" aplica uma tag existente pelo combobox', async () => {
    abrir(['t1'])
    await userEvent.click(screen.getByRole('button', { name: 'Tag' }))
    await userEvent.click(await screen.findByRole('option', { name: /Quente/ }))
    expect(h.post).toHaveBeenCalledWith('/api/leads/l1/tags', { tagId: 't2' })
  })

  it('sem leads.editar: só mostra as tags, sem remover nem aplicar', () => {
    h.podeEditar = false
    abrir(['t1'])
    expect(screen.getByText('VIP')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remover tag VIP' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Tag' })).not.toBeInTheDocument()
  })
})
