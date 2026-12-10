import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DndContext } from '@dnd-kit/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { Tooltip } from 'radix-ui'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Etapa, EtapaTipo } from '@/lib/tipos'
import { corDaEtapa } from './cores-etapa'
import { SEM_FILTROS } from './filtros-funil'
import { Quadro, type ContextoCards, type EtapaComCor } from './Quadro'

const h = vi.hoisted(() => ({ put: vi.fn(), patch: vi.fn(), post: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, put: h.put, patch: h.patch, post: h.post } }
})
vi.mock('@/lib/fotos-leads', () => ({ useFotosLeads: () => new Map() }))
vi.mock('../auth/sessao', () => ({ usePode: () => true }))
vi.mock('./hooks-quadro', async (original) => {
  const real = await original<typeof import('./hooks-quadro')>()
  return {
    ...real,
    useColuna: () => ({
      data: { pages: [{ itens: [], total: 0 }], pageParams: [0] },
      isPending: false,
      isError: false,
      isPlaceholderData: false,
      hasNextPage: false,
    }),
  }
})

const etapa = (id: string, nome: string, posicao: number, tipo: EtapaTipo = 'normal', cor = 'azul'): EtapaComCor =>
  ({ id, nome, posicao, tipo, cor, funil_id: 'f1', conta_id: 'ct', criado_em: '', corCss: corDaEtapa(cor, tipo) }) as EtapaComCor

const etapas = [
  etapa('e1', 'Novo', 1),
  etapa('e2', 'Proposta enviada', 2, 'normal', 'violeta'),
  etapa('e3', 'Ganho', 3, 'ganho', 'verde'),
]

const contexto: ContextoCards = {
  membros: new Map(),
  tags: new Map(),
  agora: new Date(),
  acoes: { etapas, ganho: etapas[2] as Etapa, perdido: null, aoMover: vi.fn(), podeMover: true, podeAbrir: true },
}

function montar(gerencia: boolean) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <Tooltip.Provider>
          <DndContext>
            <Quadro
              funilId="f1"
              etapas={etapas}
              todas={etapas}
              gerencia={gerencia}
              filtros={SEM_FILTROS}
              estado="com-leads"
              arrastando={null}
              recente={null}
              ordem="contato_recente"
              aoTotal={vi.fn()}
              aoLimparFiltros={vi.fn()}
              contexto={contexto}
              zonas={{ ganho: etapas[2] as Etapa, perdido: null }}
            />
          </DndContext>
        </Tooltip.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  h.put.mockReset().mockResolvedValue({})
  h.patch.mockReset().mockResolvedValue({})
  h.post.mockReset().mockResolvedValue({})
})

describe('Quadro · coluna', () => {
  it('cabeçalho com nome, contagem e borda superior na cor da etapa', () => {
    montar(false)
    const coluna = screen.getByRole('region', { name: 'Proposta enviada' })
    expect(within(coluna).getByRole('heading', { name: 'Proposta enviada' })).toHaveClass('uppercase')
    expect(within(coluna).getByText('0 leads')).toBeInTheDocument()
    expect(coluna.style.borderTopColor).toBe('var(--color-etapa-violeta)')
  })

  it('sem funis.gerenciar: sem ⋯ na coluna e sem "Nova coluna"', () => {
    montar(false)
    expect(screen.queryByRole('button', { name: /Ações da coluna/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nova coluna' })).not.toBeInTheDocument()
  })

  it('com funis.gerenciar: ⋯ em cada coluna e "Nova coluna" no fim', () => {
    montar(true)
    expect(screen.getAllByRole('button', { name: /Ações da coluna/ })).toHaveLength(3)
    expect(screen.getByRole('button', { name: 'Nova coluna' })).toBeInTheDocument()
  })
})

describe('Quadro · menu ⋯ da coluna', () => {
  it('mover para a direita reordena as etapas do funil', async () => {
    montar(true)
    await userEvent.click(screen.getByRole('button', { name: 'Ações da coluna Novo' }))
    expect(screen.getByRole('menuitem', { name: 'Mover para a esquerda' })).toHaveAttribute('data-disabled')
    await userEvent.click(screen.getByRole('menuitem', { name: 'Mover para a direita' }))
    expect(h.put).toHaveBeenCalledWith('/api/funis/f1/etapas/ordem', { etapaIds: ['e2', 'e1', 'e3'] })
  })

  it('a primeira coluna não pode virar ganho nem perdido', async () => {
    montar(true)
    await userEvent.click(screen.getByRole('button', { name: 'Ações da coluna Novo' }))
    expect(screen.getByRole('menuitem', { name: 'Marcar como ganho' })).toHaveAttribute('data-disabled')
    expect(screen.getByRole('menuitem', { name: 'Marcar como perdido' })).toHaveAttribute('data-disabled')
  })

  it('marcar como perdido muda o tipo da etapa', async () => {
    montar(true)
    await userEvent.click(screen.getByRole('button', { name: 'Ações da coluna Proposta enviada' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Marcar como perdido' }))
    expect(h.patch).toHaveBeenCalledWith('/api/etapas/e2', { tipo: 'perdido' })
  })

  it('editar troca nome e cor', async () => {
    montar(true)
    await userEvent.click(screen.getByRole('button', { name: 'Ações da coluna Novo' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Editar' }))
    const nome = await screen.findByRole('textbox', { name: 'Nome' })
    await userEvent.clear(nome)
    await userEvent.type(nome, 'Entrada')
    await userEvent.click(screen.getByRole('radio', { name: 'Rosa' }))
    await userEvent.click(screen.getByRole('button', { name: 'Salvar' }))
    expect(h.patch).toHaveBeenCalledWith('/api/etapas/e1', { nome: 'Entrada', cor: 'rosa' })
  })
})

describe('Quadro · nova coluna', () => {
  it('Enter cria a etapa', async () => {
    montar(true)
    await userEvent.click(screen.getByRole('button', { name: 'Nova coluna' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Nome da nova coluna' }), 'Negociação{Enter}')
    expect(h.post).toHaveBeenCalledWith('/api/funis/f1/etapas', { nome: 'Negociação', tipo: 'normal' })
  })

  it('Esc cancela sem criar', async () => {
    montar(true)
    await userEvent.click(screen.getByRole('button', { name: 'Nova coluna' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Nome da nova coluna' }), 'Rascunho{Escape}')
    expect(screen.queryByRole('textbox', { name: 'Nome da nova coluna' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Nova coluna' })).toBeInTheDocument()
    expect(h.post).not.toHaveBeenCalled()
  })
})
