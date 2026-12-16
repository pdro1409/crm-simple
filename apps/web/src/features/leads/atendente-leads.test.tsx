import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LinhaLeadDados } from './hooks'
import { TabelaLeads, type MapasLeads } from './TabelaLeads'

const h = vi.hoisted(() => ({ post: vi.fn(), sucesso: vi.fn(), erro: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { post: h.post }, avisarErro: (e: Error) => h.erro(e.message) }
})
vi.mock('sonner', () => ({ toast: { success: h.sucesso, error: h.erro } }))
vi.mock('../auth/sessao', () => ({ useEuObrigatorio: () => ({ usuarioId: 'u-eu', cargo: { acessoTotal: false } }) }))
vi.mock('../config/hooks', () => ({
  useMembros: () => ({ isPending: false, data: [{ usuario_id: 'u1', nome: 'Carla Atendente', cargo_id: 'c1' }] }),
}))
vi.mock('../cargos/hooks', () => ({
  useMapaCargosConta: () => new Map([['c1', { nome: 'Atendente', acessoTotal: false, chaves: ['mensagens.ver'] }]]),
}))
vi.mock('../mensagens/hooks-lead', () => ({ useAcessoConexao: () => ({ isPending: false, data: ['u1'] }) }))

import { ApiError } from '@/lib/api'

const mapas: MapasLeads = { tags: new Map(), membros: new Map(), conexoes: new Map() }

const lead = (conversas: LinhaLeadDados['conversas']): LinhaLeadDados => ({
  id: 'l1',
  nome: 'Ana Souza',
  telefone: '5511987650001',
  ultima_mensagem_em: null,
  criado_em: new Date(2026, 10, 2).toISOString(),
  lead_tags: [],
  conversas,
  totais: { ganho: 0, em_aberto: 0 },
})

const comConversa = lead([{ id: 'cv1', conexao_id: 'c1', responsavel_id: null, ultima_mensagem_em: '2026-12-08T10:00:00' }])

function renderizar(itens: LinhaLeadDados[]) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>
      <MemoryRouter>
        <TabelaLeads itens={itens} mapas={mapas} aoAbrir={vi.fn()} acoes={{ podeAtribuir: true }} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function abrirAtendente() {
  await userEvent.click(screen.getByRole('button', { name: 'Ações de Ana Souza' }))
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Atendente' }))
  await userEvent.keyboard('{ArrowRight}')
}

beforeEach(() => {
  h.post.mockReset()
  h.sucesso.mockReset()
  h.erro.mockReset()
})

describe('Leads: "Atendente ▸" no menu da linha', () => {
  it('atribui a um membro que atende o número e avisa', async () => {
    h.post.mockResolvedValue({ conversa_id: 'cv1' })
    renderizar([comConversa])
    await abrirAtendente()
    expect(await screen.findByRole('menuitem', { name: 'Assumir' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('menuitem', { name: /Carla Atendente/ }))
    expect(h.post).toHaveBeenCalledWith('/api/leads/l1/atendente', { usuario_id: 'u1' })
    await waitFor(() => expect(h.sucesso).toHaveBeenCalledWith('Ana Souza agora com Carla Atendente'))
  })

  it('erro da API vira toast com a mensagem dela', async () => {
    h.post.mockRejectedValue(new ApiError(409, 'situacao_invalida', 'Reabra a conversa para trocar o atendente.'))
    renderizar([comConversa])
    await abrirAtendente()
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Assumir' }))
    await waitFor(() => expect(h.erro).toHaveBeenCalledWith('Reabra a conversa para trocar o atendente.'))
  })

  it('só conversa finalizada ou arquivada: "Atendente" desligado com a dica de reabrir', async () => {
    renderizar([
      lead([
        { id: 'cv1', conexao_id: 'c1', responsavel_id: null, situacao: 'finalizada', ultima_mensagem_em: '2026-12-08T10:00:00' },
        { id: 'cv2', conexao_id: 'c1', responsavel_id: null, situacao: 'arquivada', ultima_mensagem_em: '2026-12-01T10:00:00' },
      ]),
    ])
    await userEvent.click(screen.getByRole('button', { name: 'Ações de Ana Souza' }))
    const item = await screen.findByRole('menuitem', { name: /Atendente/ })
    expect(item).toHaveAttribute('data-disabled')
    expect(item).toHaveAttribute('title', 'Reabra a conversa para trocar o atendente')
  })

  it('lead sem conversa visível: sem menu (só a coluna)', () => {
    renderizar([lead([])])
    const linha = screen.getByRole('row', { name: 'Abrir ficha de Ana Souza' })
    expect(within(linha).queryByRole('button', { name: 'Ações de Ana Souza' })).not.toBeInTheDocument()
  })
})
