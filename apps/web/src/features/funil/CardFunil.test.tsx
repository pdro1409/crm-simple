import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DndContext } from '@dnd-kit/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { Tooltip } from 'radix-ui'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EtapaTipo, Membro } from '@/lib/tipos'
import { CardFunil, type AcoesCard } from './CardFunil'
import { rotuloUltimoContato } from './card-util'
import type { CardNegocio, ConversaCard } from './hooks-quadro'

const h = vi.hoisted(() => ({ transferir: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('../config/hooks', () => ({
  useMembros: () => ({
    isPending: false,
    data: [
      { usuario_id: 'u1', nome: 'Lara Atendente', cargo_id: 'c1' },
      { usuario_id: 'u2', nome: 'Sem Número', cargo_id: 'c2' },
    ],
  }),
}))
vi.mock('../cargos/hooks', () => ({
  useMapaCargosConta: () =>
    new Map([
      ['c1', { nome: 'Atendente', acessoTotal: false, chaves: ['mensagens.ver'] }],
      ['c2', { nome: 'Atendente', acessoTotal: false, chaves: ['mensagens.ver'] }],
    ]),
}))
vi.mock('../mensagens/hooks-lead', () => ({
  useAcessoConexao: () => ({ isPending: false, data: ['u1'] }),
  useAplicarTag: () => ({ mutate: vi.fn(), isPending: false }),
  useRemoverTag: () => ({ mutate: vi.fn(), isPending: false }),
}))
vi.mock('../mensagens/hooks-conversas', () => ({ useTransferir: () => ({ mutate: h.transferir }) }))

const AGORA = new Date('2026-12-09T15:00:00')

const conversa = (c: Partial<ConversaCard> = {}): ConversaCard => ({
  id: 'cv1',
  conexao_id: 'cx1',
  previa: 'Oi',
  ultima_mensagem_em: '2026-12-09T12:00:00',
  responsavel_id: null,
  nao_lidas: 0,
  ...c,
})

const navegar = vi.hoisted(() => vi.fn())
vi.mock('react-router', async (original) => ({ ...(await original<typeof import('react-router')>()), useNavigate: () => navegar }))

const base: CardNegocio = {
  id: 'n1',
  lead_id: 'l1',
  etapa_id: 'e1',
  funil_id: 'f1',
  titulo: null,
  valor: null,
  ultima_mensagem_em: null,
  criado_em: '2026-11-03T10:00:00',
  lead: {
    id: 'l1',
    nome: 'Ana Souza',
    telefone: '5511987650001',
    ultima_mensagem_em: null,
    lead_tags: [],
    conversas: [conversa()],
  },
}

const membros = new Map<string, Membro>([['u9', { usuario_id: 'u9', nome: 'Bruno Lima' } as Membro]])

/** Card com as conversas trocadas (o lead do negócio é o mesmo). */
const comConversas = (conversas: ConversaCard[]): CardNegocio => ({ ...base, lead: { ...base.lead, conversas } })
const comLead = (lead: Partial<CardNegocio['lead']>): CardNegocio => ({ ...base, lead: { ...base.lead, ...lead } })

function montar(acoes: Partial<AcoesCard> = {}, card: CardNegocio = base, tipoEtapa: EtapaTipo = 'normal') {
  const completas: AcoesCard = {
    etapas: [],
    ganho: { id: 'e9', nome: 'Ganho', tipo: 'ganho', cor: 'verde', funil_id: 'f1', conta_id: 'ct', posicao: 9, criado_em: '' },
    perdido: null,
    aoMover: vi.fn(),
    podeMover: true,
    podeAbrir: true,
    ...acoes,
  }
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <Tooltip.Provider>
          <DndContext>
            <CardFunil
              card={card}
              tipoEtapa={tipoEtapa}
              membros={membros}
              tags={new Map()}
              fotoUrl={null}
              agora={AGORA}
              recente={false}
              acoes={completas}
            />
          </DndContext>
        </Tooltip.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return completas
}

beforeEach(() => {
  h.transferir.mockReset()
  navegar.mockReset()
})

describe('CardFunil (negócio)', () => {
  it('com título: título no topo, lead embaixo e valor em R$', () => {
    montar({}, { ...base, titulo: 'Plano anual', valor: 12500.5 })
    const artigo = screen.getByRole('article', { name: 'Plano anual' })
    expect(artigo).toHaveTextContent('Ana Souza')
    expect(artigo.querySelector('[data-valor]')?.textContent).toMatch(/R\$\s12\.500,50/)
  })

  it('sem título: nome do lead e telefone; sem valor, sem linha de valor', () => {
    montar()
    const artigo = screen.getByRole('article', { name: 'Ana Souza' })
    expect(artigo).toHaveTextContent('(11) 98765-0001')
    expect(artigo.querySelector('[data-valor]')).toBeNull()
  })

  it('clique no card abre o painel do negócio; o ícone do WhatsApp abre a conversa', async () => {
    const aoAbrirNegocio = vi.fn()
    // Sem arrasto: o sensor padrão do DndContext (sem distância mínima) engoliria o clique.
    montar({ aoAbrirNegocio, podeMover: false })
    await userEvent.click(screen.getByText('03/11/2026'))
    expect(aoAbrirNegocio).toHaveBeenCalledWith(base)
    expect(navegar).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Abrir conversa com Ana Souza' }))
    expect(navegar).toHaveBeenCalledWith('/mensagens/cv1')
  })
})

describe('CardFunil por permissão', () => {
  it('com negocios.excluir: "Excluir negócio" no menu chama a ação', async () => {
    const aoExcluir = vi.fn()
    montar({ aoExcluir })
    await userEvent.click(screen.getByRole('button', { name: 'Ações de Ana Souza' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Excluir negócio' }))
    expect(aoExcluir).toHaveBeenCalledWith(base, 'Ana Souza')
  })

  it('sem negocios.excluir nem funil.mover: menu só com "Abrir conversa"', async () => {
    montar({ podeMover: false })
    await userEvent.click(screen.getByRole('button', { name: 'Ações de Ana Souza' }))
    expect(await screen.findByRole('menuitem', { name: 'Abrir conversa' })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /Mover para/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: 'Excluir negócio' })).not.toBeInTheDocument()
  })

  it('sem funil.mover o card não é arrastável', () => {
    montar({ podeMover: false })
    expect(screen.getByRole('article', { name: 'Ana Souza' }).parentElement).not.toHaveAttribute('aria-roledescription')
  })

  it('sem mensagens.ver não abre a conversa', () => {
    montar({ podeAbrir: false })
    expect(screen.getByRole('button', { name: 'Ana Souza não tem conversa visível' })).toBeDisabled()
  })

  it('ícone de tags só com leads.editar', () => {
    montar()
    expect(screen.queryByRole('button', { name: 'Editar tags de Ana Souza' })).not.toBeInTheDocument()
  })

  it('com leads.editar, o ícone de tags aparece', () => {
    montar({ podeEditarTags: true })
    expect(screen.getByRole('button', { name: 'Editar tags de Ana Souza' })).toBeInTheDocument()
  })
})

describe('CardFunil · conteúdo', () => {
  it('mostra telefone, data de entrada e último contato; sem prévia', () => {
    montar()
    const card = screen.getByRole('article', { name: 'Ana Souza' })
    expect(within(card).getByText('(11) 98765-0001')).toBeInTheDocument()
    expect(within(card).getByText('03/11/2026')).toBeInTheDocument()
    expect(within(card).getByText('Último contato há 3h')).toBeInTheDocument()
    expect(within(card).queryByText('Oi')).not.toBeInTheDocument()
  })

  it('ponto vermelho quando a conversa mais recente tem não lidas', () => {
    montar({}, comConversas([conversa({ nao_lidas: 2 })]))
    const botao = screen.getByRole('button', { name: 'Abrir conversa com Ana Souza (mensagens não lidas)' })
    expect(botao.querySelector('[data-nao-lidas]')).not.toBeNull()
  })

  it('sem não lidas, sem ponto', () => {
    montar()
    const botao = screen.getByRole('button', { name: 'Abrir conversa com Ana Souza' })
    expect(botao.querySelector('[data-nao-lidas]')).toBeNull()
  })

  it.each([
    ['ganho', 'Ganho'],
    ['perdido', 'Perdido'],
  ] as const)('bandeira na etapa %s', (tipo, rotulo) => {
    montar({}, base, tipo)
    expect(screen.getByRole('img', { name: rotulo })).toHaveAttribute('data-bandeira', tipo)
  })

  it('etapa normal não tem bandeira', () => {
    montar()
    expect(document.querySelector('[data-bandeira]')).toBeNull()
  })

  it('com atendente principal: foto e nome do principal', () => {
    montar({}, comLead({ responsavel_id: 'u9', conversas: [conversa({ responsavel_id: 'u9' })] }))
    const linha = screen.getByTestId('atendente-principal-card')
    expect(within(linha).getByText('Bruno Lima')).toBeInTheDocument()
    expect(linha).toHaveAttribute('title', 'Atendente principal: Bruno Lima')
    expect(screen.queryByText('Sem atendente')).not.toBeInTheDocument()
  })

  it('conversa com outra pessoa: a dica cita as duas', () => {
    montar({}, comLead({ responsavel_id: 'u9', conversas: [conversa({ responsavel_id: 'u7' })] }))
    expect(screen.getByTestId('atendente-principal-card')).toHaveAttribute(
      'title',
      'Atendente principal: Bruno Lima · Conversa com Ex-membro',
    )
  })

  it('a linha mostra o principal, não o responsável da conversa', () => {
    montar({ podeTransferir: () => false }, comConversas([conversa({ responsavel_id: 'u9' })]))
    expect(screen.queryByText('Bruno Lima')).not.toBeInTheDocument()
    expect(screen.getByText('Sem atendente')).toHaveAttribute('title', 'Sem atendente principal · Conversa com Bruno Lima')
  })
})

describe('CardFunil · Sem atendente', () => {
  it('sem permissão de transferir: só texto, sem link', () => {
    montar({ podeTransferir: () => false })
    expect(screen.getByText('Sem atendente')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Sem atendente/ })).not.toBeInTheDocument()
  })

  it('quem pode transferir abre a lista de quem atende o número e atribui', async () => {
    const pode = vi.fn(() => true)
    montar({ podeTransferir: pode })
    expect(pode).toHaveBeenCalledWith(expect.objectContaining({ id: 'cv1' }))
    await userEvent.click(screen.getByRole('button', { name: 'Sem atendente: escolher atendente para Ana Souza' }))
    // u2 não tem o número: fica de fora.
    expect(screen.queryByRole('menuitem', { name: /Sem Número/ })).not.toBeInTheDocument()
    await userEvent.click(await screen.findByRole('menuitem', { name: /Lara Atendente/ }))
    expect(h.transferir).toHaveBeenCalledWith({ conversaId: 'cv1', usuarioId: 'u1' }, expect.anything())
  })
})

describe('rotuloUltimoContato', () => {
  it.each([
    [null, 'Sem contato'],
    ['2026-12-09T14:59:50', 'Último contato agora'],
    ['2026-12-09T14:30:00', 'Último contato há 30m'],
    ['2026-12-06T10:00:00', 'Último contato há 3d'],
    ['2026-10-01T10:00:00', 'Último contato em 1 out'],
  ])('%s → %s', (data, esperado) => {
    expect(rotuloUltimoContato(data, AGORA)).toBe(esperado)
  })
})
