import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api'
import { DashboardPagina } from './DashboardPagina'

const h = vi.hoisted(() => ({ get: vi.fn(), funis: [] as { id: string; nome: string }[] }))

vi.mock('@/lib/supabase', () => {
  const consulta = {
    select: () => consulta,
    order: () => consulta,
    then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: h.funis, error: null }).then(ok),
  }
  return { supabase: { from: () => consulta } }
})
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, get: h.get } }
})

/** Resposta como vem da API: valores `numeric` em string. */
const RESPOSTA = {
  numeros: {
    leads_novos: 12,
    atendimentos: 30,
    ganhos: { quantidade: 3, valor: '4500.00' },
    perdidos: 5,
    ticket_medio: '1500.00',
    conversao: 0.375,
    em_aberto: { quantidade: 7, valor: '9800.50' },
  },
  atendentes: [
    {
      usuario_id: 'u1',
      nome: 'Fernanda Oliveira',
      mensagens_enviadas: 120,
      conversas_atendidas: 18,
      ganhos: { quantidade: 2, valor: '3000.00' },
      primeira_resposta_mediana_segundos: 4800,
    },
    {
      usuario_id: 'u2',
      nome: 'Rafael Souza',
      mensagens_enviadas: 0,
      conversas_atendidas: 0,
      ganhos: { quantidade: 0, valor: 0 },
      primeira_resposta_mediana_segundos: null,
    },
  ],
  primeira_resposta: { mediana_segundos: 240, respostas: 25, esperas: 28 },
  por_dia: [
    { dia: '2026-12-01', recebidas: 10, enviadas: 8, atendimentos: 4 },
    { dia: '2026-12-02', recebidas: 0, enviadas: 3, atendimentos: 0 },
  ],
  funil_agora: {
    funil_id: 'f1',
    etapas: [
      { etapa_id: 'e1', nome: 'Novo', posicao: 0, quantidade: 5, valor: '2000' },
      { etapa_id: 'e2', nome: 'Proposta', posicao: 1, quantidade: 2, valor: '7800.50' },
    ],
  },
}

const VAZIA = {
  numeros: {
    leads_novos: 0,
    atendimentos: 0,
    ganhos: { quantidade: 0, valor: 0 },
    perdidos: 0,
    ticket_medio: null,
    conversao: null,
    em_aberto: { quantidade: 0, valor: 0 },
  },
  atendentes: [],
  primeira_resposta: { mediana_segundos: null, respostas: 0, esperas: 0 },
  por_dia: [{ dia: '2026-12-01', recebidas: 0, enviadas: 0, atendimentos: 0 }],
  funil_agora: { funil_id: 'f1', etapas: [] },
}

function abrir() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <DashboardPagina />
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.releasePointerCapture ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-09T15:00:00Z') })
  h.get.mockReset()
  h.funis = [
    { id: 'f1', nome: 'Vendas' },
    { id: 'f2', nome: 'Pós-venda' },
  ]
})
afterEach(() => vi.useRealTimers())

describe('Dashboard', () => {
  it('pede "Este mês" no fuso de SP, sem funil, e mostra os blocos', async () => {
    h.get.mockResolvedValue(RESPOSTA)
    abrir()
    expect(await screen.findByText('Leads novos')).toBeInTheDocument()
    expect(h.get).toHaveBeenCalledWith(
      '/api/dashboard?inicio=2026-12-01T03%3A00%3A00.000Z&fim=2026-12-10T03%3A00%3A00.000Z',
      expect.anything(),
    )
    expect(screen.getByText('01/12/2026 – 09/12/2026')).toBeInTheDocument()

    const n = within(screen.getByLabelText('Números do período'))
    expect(n.getByText('12')).toBeInTheDocument()
    expect(n.getByText('R$ 4.500,00')).toBeInTheDocument()
    expect(n.getByText('R$ 1.500,00')).toBeInTheDocument()
    expect(n.getByText('37,5%')).toBeInTheDocument()
    expect(n.getByText('3 ganhos · 5 perdidos')).toBeInTheDocument()
    expect(n.getByText('R$ 9.800,50')).toBeInTheDocument()
    expect(n.getByText('7 negócios')).toBeInTheDocument()

    // 1ª resposta geral
    const resposta = screen.getByRole('region', { name: '1ª resposta' })
    expect(within(resposta).getByText('4 min')).toBeInTheDocument()
    expect(within(resposta).getByText('25 de 28')).toBeInTheDocument()

    // Ranking
    const ranking = within(screen.getByRole('region', { name: 'Atendentes' }))
    const linhaFernanda = ranking.getByRole('row', { name: /Fernanda Oliveira/ })
    expect(within(linhaFernanda).getByText('1 h 20 min')).toBeInTheDocument()
    expect(within(linhaFernanda).getByText('R$ 3.000,00')).toBeInTheDocument()
    expect(within(ranking.getByRole('row', { name: /Rafael Souza/ })).getByText('—')).toBeInTheDocument()

    // Funil agora: o primeiro funil, com nome, quantidade e valor por etapa
    const funil = within(screen.getByRole('region', { name: 'Funil agora' }))
    expect(await funil.findByText('Vendas')).toBeInTheDocument()
    expect(funil.getByText('Proposta')).toBeInTheDocument()
    expect(funil.getByText(/R\$ 7\.800,50/)).toBeInTheDocument()

    // Por dia: gráficos e tabela
    const porDia = within(screen.getByRole('region', { name: 'Por dia' }))
    expect(porDia.getByRole('group', { name: /Mensagens recebidas e enviadas por dia/ })).toBeInTheDocument()
    expect(porDia.getByRole('group', { name: /Atendimentos por dia/ })).toBeInTheDocument()
    expect(porDia.getByRole('row', { name: '01/12 10 8 4' })).toBeInTheDocument()
  })

  it('troca de período e de funil refaz a consulta', async () => {
    const user = userEvent.setup()
    h.get.mockResolvedValue(RESPOSTA)
    abrir()
    await screen.findByText('Leads novos')

    await user.click(screen.getByRole('combobox', { name: 'Período' }))
    await user.click(await screen.findByRole('option', { name: 'Mês passado' }))
    expect(h.get).toHaveBeenLastCalledWith(
      '/api/dashboard?inicio=2026-11-01T03%3A00%3A00.000Z&fim=2026-12-01T03%3A00%3A00.000Z',
      expect.anything(),
    )

    await user.click(screen.getByRole('combobox', { name: 'Funil' }))
    await user.click(await screen.findByRole('option', { name: 'Pós-venda' }))
    expect(h.get).toHaveBeenLastCalledWith(expect.stringContaining('&funilId=f2'), expect.anything())
    expect(screen.getByText('Funil vale só para negócios')).toBeInTheDocument()
  })

  it('funil escolhido que sai da lista (alcance ou exclusão) volta o filtro para todos', async () => {
    const user = userEvent.setup()
    h.get.mockResolvedValue(RESPOSTA)
    abrir()
    await screen.findByText('Leads novos')
    await user.click(screen.getByRole('combobox', { name: 'Funil' }))
    await user.click(await screen.findByRole('option', { name: 'Pós-venda' }))
    expect(h.get).toHaveBeenLastCalledWith(expect.stringContaining('&funilId=f2'), expect.anything())

    h.funis = [{ id: 'f1', nome: 'Vendas' }]
    await user.click(screen.getByRole('button', { name: /Atualizar/ }))
    await vi.waitFor(() => expect(screen.getByRole('combobox', { name: 'Funil' })).toHaveTextContent('Todos os funis'))
    expect(h.get).toHaveBeenLastCalledWith(expect.not.stringContaining('funilId'), expect.anything())
  })

  it('Personalizado começa com as datas do período e avisa data inválida', async () => {
    const user = userEvent.setup()
    h.get.mockResolvedValue(RESPOSTA)
    abrir()
    await screen.findByText('Leads novos')
    await user.click(screen.getByRole('combobox', { name: 'Período' }))
    await user.click(await screen.findByRole('option', { name: 'Personalizado' }))
    const de = screen.getByLabelText('De')
    expect(de).toHaveValue('2026-12-01')
    expect(screen.getByLabelText('Até')).toHaveValue('2026-12-09')

    await user.clear(screen.getByLabelText('Até'))
    await user.type(screen.getByLabelText('Até'), '2026-11-15')
    expect(await screen.findByRole('alert')).toHaveTextContent('Data final antes da inicial')
    expect(screen.getByText('Período inválido')).toBeInTheDocument()
  })

  it('sem dados no período', async () => {
    h.get.mockResolvedValue(VAZIA)
    abrir()
    expect(await screen.findByText('Sem dados no período')).toBeInTheDocument()
    expect(screen.queryByText('Leads novos')).not.toBeInTheDocument()
  })

  it('erro com tentar de novo', async () => {
    const user = userEvent.setup()
    h.get.mockRejectedValueOnce(new ApiError(500, 'erro', 'Erro no servidor.')).mockResolvedValue(RESPOSTA)
    abrir()
    expect(await screen.findByText('Não foi possível carregar o Dashboard.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(await screen.findByText('Leads novos')).toBeInTheDocument()
  })

  it('403: sem permissão', async () => {
    h.get.mockRejectedValue(new ApiError(403, 'proibido', 'Sem permissão.'))
    abrir()
    expect(await screen.findByText('Seu cargo não dá acesso ao Dashboard.')).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Período' })).not.toBeInTheDocument()
  })

  it('carregando: skeleton', () => {
    h.get.mockReturnValue(new Promise(() => {}))
    abrir()
    expect(screen.getByLabelText('Carregando')).toHaveAttribute('aria-busy', 'true')
  })

  it('Atualizar refaz a consulta', async () => {
    const user = userEvent.setup()
    h.get.mockResolvedValue(RESPOSTA)
    abrir()
    await screen.findByText('Leads novos')
    const antes = h.get.mock.calls.length
    await user.click(screen.getByRole('button', { name: /Atualizar/ }))
    await vi.waitFor(() => expect(h.get.mock.calls.length).toBe(antes + 1))
  })
})
