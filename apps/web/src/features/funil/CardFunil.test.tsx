import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DndContext } from '@dnd-kit/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { Tooltip } from 'radix-ui'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EtapaTipo, Membro } from '@/lib/tipos'
import { CardFunil, type AcoesCard } from './CardFunil'
import type { CardNegocio, ConversaCard } from './hooks-quadro'

const h = vi.hoisted(() => ({ transferir: vi.fn(), patch: vi.fn(), post: vi.fn() }))

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/api', async (original) => ({
  ...(await original<typeof import('@/lib/api')>()),
  api: { patch: h.patch, post: h.post, put: vi.fn(), delete: vi.fn(), get: vi.fn() },
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('../negocios/hooks-card', () => {
  const mut = () => ({ mutate: vi.fn(), isPending: false })
  return {
    useItensNegocio: () => ({ isPending: false, isError: false, data: [] }),
    useAtividadesNegocio: () => ({ isPending: false, isError: false, data: [] }),
    useValoresCampos: () => ({ isPending: false, isError: false, data: [] }),
    useAdicionarItem: mut,
    useEditarItem: mut,
    useRemoverItem: mut,
    useUsarSoma: mut,
    useCriarAtividade: mut,
    useEditarAtividade: mut,
    useApagarAtividade: mut,
    useSalvarCampo: mut,
  }
})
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
vi.mock('../mensagens/hooks-conversas', () => ({
  useTransferir: () => ({ mutate: h.transferir }),
  invalidarListaConversas: vi.fn(),
  conversaMudouNoServidor: () => false,
}))
vi.mock('../auth/sessao', () => ({ useEuObrigatorio: () => ({ usuarioId: 'u-eu', cargo: { acessoTotal: false } }) }))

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
  h.patch.mockReset()
  navegar.mockReset()
})

describe('CardFunil (negócio)', () => {
  it('com título: título no topo (lead na dica) e valor em R$', () => {
    montar({}, { ...base, titulo: 'Plano anual', valor: 12500.5 })
    const artigo = screen.getByRole('article', { name: 'Plano anual' })
    expect(within(artigo).getByRole('heading', { name: 'Plano anual' })).toHaveAttribute('title', 'Plano anual · Ana Souza')
    expect(artigo.querySelector('[data-valor]')?.textContent).toMatch(/R\$\s12\.500,50/)
  })

  it('sem título: nome do lead; valor vazio vira "R$ 0,00"', () => {
    montar()
    const artigo = screen.getByRole('article', { name: 'Ana Souza' })
    expect(artigo.querySelector('[data-valor]')?.textContent).toMatch(/R\$\s0,00/)
    // O print não tem telefone nem último contato.
    expect(artigo).not.toHaveTextContent('(11) 98765-0001')
    expect(artigo).not.toHaveTextContent(/Último contato/)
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

  it('"Atendente ▸": Assumir e quem atende o número; escolher troca pela API do lead', async () => {
    h.post.mockResolvedValue({ conversa_id: 'cv1' })
    montar({ podeMover: false }, comConversas([conversa({ responsavel_id: 'u1' })]))
    await userEvent.click(screen.getByRole('button', { name: 'Ações de Ana Souza' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Atendente' }))
    await userEvent.keyboard('{ArrowRight}')
    expect(await screen.findByRole('menuitem', { name: 'Assumir' })).toBeInTheDocument()
    // u1 atende o número e já é o atendente; u2 não atende o número.
    expect(screen.getByRole('menuitem', { name: /Lara Atendente/ })).toHaveAttribute('data-disabled')
    expect(screen.queryByRole('menuitem', { name: /Sem Número/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('menuitem', { name: 'Assumir' }))
    expect(h.post).toHaveBeenCalledWith('/api/leads/l1/atendente', { usuario_id: 'u-eu' })
  })

  it('"Atendente ▸" age na aberta ou em espera mais recente, não na finalizada', async () => {
    h.post.mockResolvedValue({ conversa_id: 'cv1' })
    montar(
      { podeMover: false },
      comConversas([
        conversa({ id: 'cv1', situacao: 'em_espera', responsavel_id: 'u1', ultima_mensagem_em: '2026-11-01T10:00:00' }),
        conversa({ id: 'cv2', situacao: 'finalizada', responsavel_id: null, ultima_mensagem_em: '2026-11-05T10:00:00' }),
      ]),
    )
    await userEvent.click(screen.getByRole('button', { name: 'Ações de Ana Souza' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Atendente' }))
    await userEvent.keyboard('{ArrowRight}')
    // A em espera é de u1: ele aparece marcado como atual.
    expect(await screen.findByRole('menuitem', { name: /Lara Atendente/ })).toHaveAttribute('data-disabled')
  })

  it('só conversas finalizadas ou arquivadas: "Atendente" desligado com a dica de reabrir', async () => {
    montar(
      { podeMover: false },
      comConversas([conversa({ situacao: 'finalizada', responsavel_id: null }), conversa({ id: 'cv2', situacao: 'arquivada' })]),
    )
    await userEvent.click(screen.getByRole('button', { name: 'Ações de Ana Souza' }))
    const item = await screen.findByRole('menuitem', { name: /Atendente/ })
    expect(item).toHaveAttribute('data-disabled')
    expect(item).toHaveAttribute('title', 'Reabra a conversa para trocar o atendente')
    expect(within(item).getByText('Reabra a conversa para trocar o atendente')).toBeInTheDocument()
  })

  it('sem conversa visível, sem "Atendente ▸"', async () => {
    montar({ podeAbrir: false })
    await userEvent.click(screen.getByRole('button', { name: 'Ações de Ana Souza' }))
    await screen.findByRole('menuitem', { name: 'Abrir conversa' })
    expect(screen.queryByRole('menuitem', { name: 'Atendente' })).not.toBeInTheDocument()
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
  it('mostra data de entrada e "Sem atividades"; sem prévia', () => {
    montar()
    const card = screen.getByRole('article', { name: 'Ana Souza' })
    expect(within(card).getByText('03/11/2026')).toBeInTheDocument()
    expect(within(card).getByText('Sem atividades')).toBeInTheDocument()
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

  it.each(['finalizada', 'arquivada'] as const)('conversa %s: "Sem atendente" só texto, sem link', (situacao) => {
    montar({ podeTransferir: () => true }, comConversas([conversa({ situacao, responsavel_id: null })]))
    expect(screen.getByText('Sem atendente')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Sem atendente/ })).not.toBeInTheDocument()
  })
})

const item = (id: string, nome: string) => ({
  id,
  quantidade: 1,
  preco: 100,
  criado_em: '2026-11-03T10:00:00',
  produto: { id: `p-${id}`, nome },
})

describe('CardFunil · cabeçalho', () => {
  it('número do negócio em cinza', () => {
    montar({}, { ...base, numero: 10274 })
    expect(document.querySelector('[data-numero]')).toHaveTextContent('#10274')
  })

  it.each([
    [undefined, 'pessoa', 'Pessoa'],
    ['***.***.***-55', 'pessoa', 'Pessoa'],
    ['**.***.***/****-81', 'empresa', 'Empresa'],
  ])('documento %s → selo %s', (documento, selo, texto) => {
    montar({}, comLead({ documento_mascarado: documento }))
    expect(document.querySelector('[data-selo]')).toHaveAttribute('data-selo', selo)
    expect(document.querySelector('[data-selo]')).toHaveTextContent(texto)
  })

  it.each([
    [[], 'Sem produto'],
    [[item('i1', 'Plano anual')], 'Plano anual'],
    [[item('i1', 'Plano anual'), item('i2', 'Setup'), item('i3', 'Suporte')], 'Plano anual +2'],
  ])('produtos %# → "%s"', (itens, rotulo) => {
    montar({}, { ...base, itens })
    expect(document.querySelector('[data-link-produtos]')).toHaveTextContent(rotulo as string)
  })

  it('clicar nos produtos abre o popover, não o painel', async () => {
    const aoAbrirNegocio = vi.fn()
    montar({ aoAbrirNegocio, podeMover: false })
    await userEvent.click(screen.getByRole('button', { name: 'Produtos: Sem produto' }))
    expect(await screen.findByText('Produtos de Ana Souza')).toBeInTheDocument()
    expect(screen.getByText('Sem produtos')).toBeInTheDocument()
    expect(aoAbrirNegocio).not.toHaveBeenCalled()
  })
})

describe('CardFunil · valor no card', () => {
  it('Enter salva pela API e mostra o novo valor', async () => {
    h.patch.mockResolvedValue({ id: 'n1', titulo: null, valor: 1500, valor_manual: true })
    const aoAbrirNegocio = vi.fn()
    montar({ podeEditarNegocio: true, podeMover: false, aoAbrirNegocio })
    await userEvent.click(screen.getByRole('button', { name: /Valor: R\$\s0,00\. Editar/ }))
    const campo = screen.getByRole('textbox', { name: 'Valor do negócio' })
    await userEvent.type(campo, '1.500,00{Enter}')
    expect(h.patch).toHaveBeenCalledWith('/api/negocios/n1', { valor: 1500 })
    expect(screen.queryByRole('textbox', { name: 'Valor do negócio' })).not.toBeInTheDocument()
    expect(document.querySelector('[data-valor]')?.textContent).toMatch(/R\$\s1\.500,00/)
    expect(aoAbrirNegocio).not.toHaveBeenCalled()
  })

  it('Esc cancela sem salvar', async () => {
    montar({ podeEditarNegocio: true, podeMover: false })
    await userEvent.click(screen.getByRole('button', { name: /Valor: .* Editar/ }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Valor do negócio' }), '99{Escape}')
    expect(h.patch).not.toHaveBeenCalled()
    expect(document.querySelector('[data-valor]')?.textContent).toMatch(/R\$\s0,00/)
  })

  it('erro da API volta o valor e avisa', async () => {
    const { toast } = await import('sonner')
    h.patch.mockRejectedValue(new Error('Sem conexão com o servidor.'))
    montar({ podeEditarNegocio: true, podeMover: false }, { ...base, valor: 200 })
    await userEvent.click(screen.getByRole('button', { name: /Valor: .* Editar/ }))
    const campo = screen.getByRole('textbox', { name: 'Valor do negócio' })
    await userEvent.clear(campo)
    await userEvent.type(campo, '300{Enter}')
    await vi.waitFor(() => expect(toast.error).toHaveBeenCalledWith('Valor não salvo. Sem conexão com o servidor.'))
    expect(document.querySelector('[data-valor]')?.textContent).toMatch(/R\$\s200,00/)
  })

  it('valor inválido não salva e avisa', async () => {
    const { toast } = await import('sonner')
    montar({ podeEditarNegocio: true, podeMover: false })
    await userEvent.click(screen.getByRole('button', { name: /Valor: .* Editar/ }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Valor do negócio' }), 'abc{Enter}')
    expect(h.patch).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledWith('Valor inválido. Ex.: 1.500,00')
  })

  it('sem negocios.editar: valor é texto, sem "+" de nova atividade', () => {
    montar({ podeEditarNegocio: false }, { ...base, valor: 50 })
    expect(screen.queryByRole('button', { name: /Valor:/ })).not.toBeInTheDocument()
    expect(document.querySelector('[data-valor]')?.textContent).toMatch(/R\$\s50,00/)
    expect(screen.queryByRole('button', { name: 'Nova atividade para Ana Souza' })).not.toBeInTheDocument()
  })

  it('com negocios.editar: "+" abre a nova atividade', async () => {
    montar({ podeEditarNegocio: true, podeMover: false })
    await userEvent.click(screen.getByRole('button', { name: 'Nova atividade para Ana Souza' }))
    expect(await screen.findByRole('form', { name: 'Nova atividade' })).toBeInTheDocument()
  })
})

describe('CardFunil · atividades e campos', () => {
  it('atividade atrasada em vermelho', () => {
    montar({}, { ...base, proxima_atividade: { id: 'a1', titulo: 'Ligar', vence_em: '2026-12-09T10:00:00' } })
    const botao = screen.getByRole('button', { name: 'Próxima atividade: Ligar · hoje 10:00 (atrasada)' })
    expect(botao).toHaveAttribute('data-atividade', 'atrasada')
    expect(botao).toHaveClass('text-perigo-traco')
  })

  it('atividade no prazo, sem vermelho', () => {
    montar({}, { ...base, proxima_atividade: { id: 'a1', titulo: 'Enviar proposta', vence_em: '2026-12-10T14:00:00' } })
    const botao = screen.getByRole('button', { name: 'Próxima atividade: Enviar proposta · amanhã 14:00' })
    expect(botao).not.toHaveClass('text-perigo-traco')
  })

  it('campos adicionais com a contagem dos preenchidos', () => {
    montar({}, { ...base, campos_preenchidos: 3 })
    expect(screen.getByRole('button', { name: 'Campos adicionais (3)' })).toBeInTheDocument()
  })
})
