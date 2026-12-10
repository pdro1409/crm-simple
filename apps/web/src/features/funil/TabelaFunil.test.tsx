import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Etapa } from '@/lib/tipos'
import { formatarBRL } from '../negocios/formato'
import { SEM_FILTROS } from './filtros-funil'
import type { LinhaNegocioTabela } from './hooks-quadro'
import { TabelaFunil, type AcoesLinhaNegocio } from './TabelaFunil'

const h = vi.hoisted(() => ({ itens: [] as unknown[], celular: false }))

vi.mock('./hooks-quadro', () => ({
  useNegociosTabela: () => ({
    data: { pages: [{ itens: h.itens, total: h.itens.length }], pageParams: [0] },
    isPending: false,
    isError: false,
    isPlaceholderData: false,
    isFetching: false,
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
    refetch: vi.fn(),
  }),
  conversaMaisRecente: () => null,
}))
vi.mock('@/lib/midia-query', () => ({ useMidiaQuery: () => h.celular }))
vi.mock('@/lib/fotos-leads', () => ({ useFotosLeads: () => new Map() }))
vi.mock('../tags/hooks', () => ({ useMapaTags: () => new Map() }))
vi.mock('../config/hooks', () => ({ useMapaMembros: () => new Map() }))

const etapas = [{ id: 'e1', nome: 'Proposta', posicao: 1, tipo: 'normal', cor: 'azul' }] as Etapa[]

const negocio: LinhaNegocioTabela = {
  id: 'n1',
  lead_id: 'l1',
  funil_id: 'f',
  etapa_id: 'e1',
  titulo: 'Plano anual',
  valor: 1500.5,
  ultima_mensagem_em: null,
  criado_em: '2026-11-03T12:00:00Z',
  fechado_em: null,
  lead: { id: 'l1', nome: 'Ana Souza', telefone: '5511999999999', ultima_mensagem_em: null, lead_tags: [], conversas: [] },
}

function montar(acoes: AcoesLinhaNegocio = {}) {
  const aoAbrir = vi.fn()
  render(
    <TabelaFunil
      funilId="f"
      etapas={etapas}
      filtros={SEM_FILTROS}
      ordem="contato_recente"
      acoes={acoes}
      aoAbrir={aoAbrir}
      aoTotal={vi.fn()}
      aoLimparFiltros={vi.fn()}
    />,
  )
  return aoAbrir
}

beforeEach(() => {
  h.itens = [negocio]
  h.celular = false
})

describe('TabelaFunil', () => {
  it('clique e Enter na linha abrem o negócio', async () => {
    const aoAbrir = montar()
    const linha = screen.getByRole('row', { name: 'Abrir negócio Plano anual' })
    await userEvent.click(linha)
    expect(aoAbrir).toHaveBeenLastCalledWith('n1')
    aoAbrir.mockClear()
    linha.focus()
    await userEvent.keyboard('{Enter}')
    expect(aoAbrir).toHaveBeenCalledWith('n1')
  })

  it('coluna Valor em BRL', () => {
    montar()
    const linha = screen.getByRole('row', { name: 'Abrir negócio Plano anual' })
    expect(linha.querySelector('[data-valor]')?.textContent).toBe(formatarBRL(1500.5))
    expect(formatarBRL(1500.5).replace(/\s/g, ' ')).toBe('R$ 1.500,50')
  })

  it('"Excluir negócio" só com aoExcluir', async () => {
    montar()
    expect(screen.queryByRole('button', { name: 'Ações de Plano anual' })).not.toBeInTheDocument()
  })

  it('com aoExcluir: o menu chama a ação sem abrir o negócio', async () => {
    const aoExcluir = vi.fn()
    const aoAbrir = montar({ aoExcluir })
    await userEvent.click(screen.getByRole('button', { name: 'Ações de Plano anual' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Excluir negócio' }))
    expect(aoExcluir).toHaveBeenCalledWith(negocio, 'Plano anual')
    expect(aoAbrir).not.toHaveBeenCalled()
  })

  it('celular: cartões em vez da tabela', async () => {
    h.celular = true
    const aoAbrir = montar()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    const lista = screen.getByRole('list', { name: 'Negócios' })
    await userEvent.click(within(lista).getByRole('button', { name: 'Abrir negócio Plano anual' }))
    expect(aoAbrir).toHaveBeenCalledWith('n1')
  })
})
