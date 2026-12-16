import { useState } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Bolha } from './Bolha'
import { FILTROS_INICIAIS, type FiltrosInbox as Filtros } from './filtros'
import { FiltrosInbox, type OpcoesFiltrosInbox } from './FiltrosInbox'
import type { ConversaItem } from './hooks-conversas'
import type { MensagemVista } from './hooks-mensagens'
import { ItemConversa } from './ItemConversa'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

const M1 = '00000000-0000-4000-8000-0000000000a1'
const E1 = '00000000-0000-4000-8000-0000000000e1'
const T1 = '00000000-0000-4000-8000-0000000000f1'
const opcoesFiltros: OpcoesFiltrosInbox = {
  membros: [{ usuario_id: M1, nome: 'Ana Atendente', foto_path: null }],
  funis: [
    {
      id: 'f1',
      nome: 'Vendas',
      etapas: [{ id: E1, nome: 'Proposta', tipo: 'normal', posicao: 0, funil_id: 'f1', conta_id: 'x', criado_em: '' } as never],
    },
  ],
  conexoes: [{ id: 'c1', nome: 'Comercial' }],
  tags: [{ id: T1, nome: 'VIP', cor: 'azul' }],
}

function FiltrosControlado({
  aoMudar,
  inicial = FILTROS_INICIAIS,
  podeVerTodas = true,
}: {
  aoMudar: (f: Filtros) => void
  inicial?: Filtros
  podeVerTodas?: boolean
}) {
  const [f, setF] = useState(inicial)
  const [qc] = useState(() => new QueryClient())
  return (
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <FiltrosInbox
          filtros={f}
          aoMudar={(n) => {
            setF(n)
            aoMudar(n)
          }}
          opcoes={opcoesFiltros}
          podeVerTodas={podeVerTodas}
          contadores={{ em_atendimento: 4, na_fila: 2, em_espera: 0, em_automacao: 1, finalizadas: 30, com_falha: 3, arquivadas: 1200 }}
          itensMais={<span>itens</span>}
        />
      </TooltipProvider>
    </QueryClientProvider>
  )
}

describe('FiltrosInbox', () => {
  it('título "Aba ▾" troca o escopo: Minhas tira o filtro de atendente; contador da aba ao lado', async () => {
    const aoMudar = vi.fn()
    render(<FiltrosControlado aoMudar={aoMudar} inicial={{ ...FILTROS_INICIAIS, atendentes: ['sem'] }} />)
    expect(screen.getByTestId('contador-aba')).toHaveTextContent('4')
    await userEvent.click(screen.getByRole('button', { name: /Em atendimento, Todas/ }))
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Minhas conversas' }))
    expect(aoMudar).toHaveBeenLastCalledWith(expect.objectContaining({ escopo: 'minhas', atendentes: [] }))
    expect(screen.getByRole('button', { name: /Em atendimento, Minhas/ })).toHaveTextContent('· Minhas')
  })

  it('sem conversas.ver_todas: título sem ▾ (só Minhas)', () => {
    render(<FiltrosControlado aoMudar={vi.fn()} podeVerTodas={false} />)
    expect(screen.getByRole('heading', { name: 'Em atendimento' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Trocar entre Minhas e Todas/ })).not.toBeInTheDocument()
  })

  it('fileira das 7 abas-ícone: ordem do print, contadores, Com falha em vermelho e troca de aba', async () => {
    const aoMudar = vi.fn()
    render(<FiltrosControlado aoMudar={aoMudar} />)
    const abas = within(screen.getByRole('tablist', { name: 'Situação das conversas' })).getAllByRole('tab')
    expect(abas.map((a) => a.getAttribute('aria-label'))).toEqual([
      'Em atendimento, 4',
      'Na fila, 2',
      'Em espera, 0',
      'Em automação, 1',
      'Finalizadas, 30',
      'Com falha, 3',
      'Arquivadas, 1200',
    ])
    expect(abas[0]).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('contador-com_falha')).toHaveClass('text-perigo-texto')
    expect(screen.getByTestId('contador-em_atendimento')).not.toHaveClass('text-perigo-texto')
    expect(screen.getByTestId('contador-arquivadas')).toHaveTextContent('1,2k')
    await userEvent.click(screen.getByRole('tab', { name: 'Na fila, 2' }))
    expect(aoMudar).toHaveBeenLastCalledWith(expect.objectContaining({ aba: 'na_fila' }))
    expect(screen.getByRole('tab', { name: 'Na fila, 2' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByTestId('contador-aba')).toHaveTextContent('2')
  })

  it('busca com espera e limpar busca', async () => {
    const aoMudar = vi.fn()
    render(<FiltrosControlado aoMudar={aoMudar} />)
    await userEvent.type(screen.getByLabelText('Pesquise seus contatos'), 'ana')
    await waitFor(() => expect(aoMudar).toHaveBeenLastCalledWith(expect.objectContaining({ busca: 'ana' })))
    expect(aoMudar).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole('button', { name: 'Limpar busca' }))
    expect(aoMudar).toHaveBeenLastCalledWith(expect.objectContaining({ busca: '' }))
  })

  it('botão "Filtros" mostra quantos grupos estão em uso', () => {
    const { unmount } = render(<FiltrosControlado aoMudar={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Filtros' })).toBeInTheDocument()
    unmount()
    render(
      <FiltrosControlado
        aoMudar={vi.fn()}
        inicial={{ ...FILTROS_INICIAIS, busca: 'ana', atendentes: ['sem', M1], status: 'nao_lidas' }}
      />,
    )
    const botao = screen.getByRole('button', { name: 'Filtros, 2 ativos' })
    expect(botao).toHaveTextContent('2')
  })

  it('painel: marca atendente, etapa, status, período e tag', async () => {
    const aoMudar = vi.fn()
    render(<FiltrosControlado aoMudar={aoMudar} />)
    await userEvent.click(screen.getByRole('button', { name: 'Filtros' }))
    const painel = await screen.findByRole('dialog', { name: 'Filtros' })
    // Uma conexão só: a seção não aparece.
    expect(within(painel).queryByText('Comercial')).not.toBeInTheDocument()

    await userEvent.click(within(painel).getByRole('checkbox', { name: 'Ana Atendente' }))
    expect(aoMudar).toHaveBeenLastCalledWith(expect.objectContaining({ atendentes: [M1] }))
    await userEvent.click(within(painel).getByRole('checkbox', { name: 'Proposta' }))
    expect(aoMudar).toHaveBeenLastCalledWith(expect.objectContaining({ etapas: [E1] }))
    await userEvent.click(within(painel).getByRole('radio', { name: 'Aguardando resposta' }))
    expect(aoMudar).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'aguardando' }))
    await userEvent.click(within(painel).getByRole('radio', { name: 'Personalizado' }))
    expect(aoMudar).toHaveBeenLastCalledWith(expect.objectContaining({ periodo: 'personalizado' }))
    expect(within(painel).getByLabelText('De')).toHaveAttribute('type', 'date')
    await userEvent.click(within(painel).getByRole('checkbox', { name: 'VIP' }))
    expect(aoMudar).toHaveBeenLastCalledWith(expect.objectContaining({ tags: [T1] }))
    expect(screen.getByRole('button', { name: 'Filtros, 4 ativos' })).toBeInTheDocument()
  })

  it('sem conversas.ver_todas, o filtro de atendente não aparece', async () => {
    render(<FiltrosControlado aoMudar={vi.fn()} podeVerTodas={false} />)
    await userEvent.click(screen.getByRole('button', { name: 'Filtros' }))
    const painel = await screen.findByRole('dialog', { name: 'Filtros' })
    expect(within(painel).queryByText('Atendente')).not.toBeInTheDocument()
    expect(within(painel).queryByText('Ana Atendente')).not.toBeInTheDocument()
    expect(within(painel).queryByRole('checkbox', { name: 'Sem responsável' })).not.toBeInTheDocument()
  })

  it('chips: um por grupo, remove um e "Limpar" tira todos (mantém aba e busca)', async () => {
    const aoMudar = vi.fn()
    const inicial: Filtros = { ...FILTROS_INICIAIS, busca: 'ana', atendentes: ['sem'], tags: [T1], status: 'nao_lidas' }
    render(<FiltrosControlado aoMudar={aoMudar} inicial={inicial} />)
    const chips = screen.getByRole('list', { name: 'Filtros ativos' })
    expect(within(chips).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Sem responsável', 'Não lidas', 'Tag: VIP'])

    await userEvent.click(screen.getByRole('button', { name: 'Remover filtro Status: Não lidas' }))
    expect(aoMudar).toHaveBeenLastCalledWith({ ...inicial, status: null })
    expect(within(chips).getAllByRole('listitem')).toHaveLength(2)

    await userEvent.click(screen.getByRole('button', { name: 'Limpar' }))
    expect(aoMudar).toHaveBeenLastCalledWith({ ...FILTROS_INICIAIS, busca: 'ana' })
    expect(screen.queryByRole('list', { name: 'Filtros ativos' })).not.toBeInTheDocument()
  })
})

const conversa: ConversaItem = {
  id: 'cv1',
  lead_id: 'l1',
  conexao_id: 'c1',
  responsavel_id: null,
  nao_lidas: 3,
  ultima_mensagem_em: new Date(2026, 11, 8, 9, 5).toISOString(),
  situacao: 'aberta',
  espera_ate: null,
  aguardando_desde: null,
  previa: 'Oi, quero um orçamento',
  lead: { id: 'l1', nome: null, telefone: '5511987654321', foto_path: null, lead_tags: [{ tag_id: 't1' }] },
}

const AGORA_ITEM = new Date(2026, 11, 8, 15, 0)

function item(c: ConversaItem, extra: { selecionada?: boolean } = {}) {
  return (
    <MemoryRouter>
      <ul>
        <ItemConversa conversa={c} selecionada={extra.selecionada ?? false} agora={AGORA_ITEM} />
      </ul>
    </MemoryRouter>
  )
}

describe('ItemConversa', () => {
  it('telefone formatado, prévia, hora e selo do canal; sem etapa, tags, atendente nem contador', () => {
    render(item(conversa))
    expect(screen.getByText('(11) 98765-4321')).toBeInTheDocument()
    expect(screen.getByText('Oi, quero um orçamento')).toBeInTheDocument()
    expect(screen.getByText('09:05')).toBeInTheDocument()
    expect(screen.getByTestId('selo-canal')).toHaveAttribute('title', 'WhatsApp')
    expect(screen.queryByLabelText('3 não lidas')).not.toBeInTheDocument()
    expect(screen.queryByTestId('chip-etapa')).not.toBeInTheDocument()
    expect(screen.queryByTestId('atendente-item')).not.toBeInTheDocument()
    expect(screen.queryByTestId('responsavel-item')).not.toBeInTheDocument()
    expect(screen.getByRole('link')).toHaveAttribute('href', '/mensagens/cv1')
  })

  it('não lida: nome semibold e prévia em primaria-texto; lida: prévia em texto-3', () => {
    const { rerender } = render(item(conversa))
    expect(screen.getByText('(11) 98765-4321')).toHaveClass('font-semibold')
    expect(screen.getByTestId('previa-item')).toHaveClass('text-primaria-texto')
    expect(screen.getByText('Não lida')).toHaveClass('sr-only')
    rerender(item({ ...conversa, nao_lidas: 0 }))
    expect(screen.getByText('(11) 98765-4321')).toHaveClass('font-medium')
    expect(screen.getByTestId('previa-item')).toHaveClass('text-texto-3')
  })

  it('pílula de espera: azul até 2 h, vermelha com relógio depois; some sem espera ou finalizada', () => {
    const desde = (min: number) => new Date(AGORA_ITEM.getTime() - min * 60_000).toISOString()
    const { rerender } = render(item({ ...conversa, aguardando_desde: desde(12) }))
    const azul = screen.getByTestId('pilula-espera')
    expect(azul).toHaveTextContent('12m')
    expect(azul).toHaveClass('bg-primaria-suave')
    expect(azul).not.toHaveAttribute('data-atrasada')

    rerender(item({ ...conversa, aguardando_desde: desde(119 * 60 + 5) }))
    const vermelha = screen.getByTestId('pilula-espera')
    expect(vermelha).toHaveTextContent('119h')
    expect(vermelha).toHaveClass('bg-perigo-suave')
    expect(vermelha).toHaveAttribute('data-atrasada', 'true')

    rerender(item({ ...conversa, aguardando_desde: desde(180), situacao: 'finalizada' }))
    expect(screen.queryByTestId('pilula-espera')).not.toBeInTheDocument()
    rerender(item({ ...conversa, aguardando_desde: null }))
    expect(screen.queryByTestId('pilula-espera')).not.toBeInTheDocument()
  })

  it('em espera com prazo: "até …" no lugar da pílula', () => {
    render(
      item({
        ...conversa,
        situacao: 'em_espera',
        espera_ate: new Date(2026, 11, 9, 9, 0).toISOString(),
        aguardando_desde: new Date(2026, 11, 8, 10, 0).toISOString(),
      }),
    )
    expect(screen.getByTestId('espera-ate')).toHaveTextContent('até amanhã 09:00')
    expect(screen.queryByTestId('pilula-espera')).not.toBeInTheDocument()
  })

  it('selecionada: fundo azul claro e aria-current', () => {
    render(item(conversa, { selecionada: true }))
    expect(screen.getByRole('link')).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link')).toHaveClass('bg-primaria-suave')
  })

  it('ícone do tipo no lugar do emoji da prévia', () => {
    render(item({ ...conversa, previa: '📷 Foto do produto', previaTipo: 'imagem' }))
    expect(screen.getByRole('img', { name: 'Foto' })).toHaveAttribute('data-tipo', 'imagem')
    expect(screen.getByText('Foto do produto')).toBeInTheDocument()
    expect(screen.queryByText(/📷/)).not.toBeInTheDocument()
  })

  it('apagada: sem ícone do tipo, com o aviso', () => {
    render(item({ ...conversa, previa: '🚫 Mensagem apagada', previaTipo: 'audio' }))
    expect(screen.getByText('🚫 Mensagem apagada')).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'Áudio' })).not.toBeInTheDocument()
  })

  it('prévia sem os marcadores do WhatsApp, só texto (sem formatar)', () => {
    const { container } = render(item({ ...conversa, previa: 'O *frete é grátis* e _rápido_' }))
    expect(screen.getByText('O frete é grátis e rápido')).toBeInTheDocument()
    expect(container.querySelector('strong, em')).toBeNull()
    expect(container.textContent).not.toContain('*')
  })
})

const msg = (extra: Partial<MensagemVista>): MensagemVista => ({
  id: 'm1',
  conta_id: 'x',
  conversa_id: 'cv1',
  direcao: 'saida',
  origem: 'crm',
  tipo: 'texto',
  texto: 'Olá',
  midia_path: null,
  midia_mime: null,
  midia_nome: null,
  status: 'enviada',
  externo_id: null,
  enviado_por: null,
  erro: null,
  assinatura: null,
  responde_a_id: null,
  citacao_externo_id: null,
  citacao_previa: null,
  dados: null,
  apagada_em: null,
  editada_em: null,
  texto_anterior: null,
  transcricao: null,
  transcricao_status: null,
  criado_em: new Date(2026, 11, 8, 10, 30).toISOString(),
  tentado_em: new Date(2026, 11, 8, 10, 30).toISOString(),
  ...extra,
})

describe('Bolha', () => {
  it.each([
    ['pendente', 'Pendente'],
    ['enviada', 'Enviada'],
    ['entregue', 'Entregue'],
    ['lida', 'Lida'],
  ] as const)('status %s', (status, rotulo) => {
    render(<Bolha mensagem={msg({ status })} />)
    expect(screen.getByLabelText(rotulo)).toBeInTheDocument()
  })

  it('formata texto no estilo WhatsApp, nas duas direções e na legenda', () => {
    const { rerender, container } = render(<Bolha mensagem={msg({ texto: '*oi* _tudo_ bem?' })} />)
    expect(container.querySelector('strong')).toHaveTextContent('oi')
    expect(container.querySelector('em')).toHaveTextContent('tudo')
    rerender(<Bolha mensagem={msg({ direcao: 'entrada', origem: 'lead', status: 'recebida', texto: 'veja www.site.com' })} />)
    expect(screen.getByRole('link', { name: 'www.site.com' })).toHaveAttribute('href', 'https://www.site.com/')
    rerender(<Bolha mensagem={msg({ tipo: 'documento', midia_path: null, midia_nome: 'a.pdf', texto: '~velho~' })} />)
    expect(container.querySelector('s')).toHaveTextContent('velho')
  })

  it('falhou mostra erro e Reenviar', async () => {
    const aoReenviar = vi.fn()
    render(<Bolha mensagem={msg({ status: 'falhou', erro: 'Número inválido' })} aoReenviar={aoReenviar} />)
    expect(screen.getByLabelText('Falhou')).toBeInTheDocument()
    expect(screen.getByText('Número inválido')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Reenviar/ }))
    expect(aoReenviar).toHaveBeenCalled()
  })

  it('pelo celular e mensagem recebida sem tique', () => {
    render(<Bolha mensagem={msg({ origem: 'celular' })} />)
    expect(screen.getByText('pelo celular')).toBeInTheDocument()
  })

  it('entrada não tem tique', () => {
    render(<Bolha mensagem={msg({ direcao: 'entrada', origem: 'lead', status: 'recebida' })} />)
    expect(screen.queryByLabelText(/Enviada|Lida|Entregue|Pendente/)).not.toBeInTheDocument()
  })

  it('não suportada sem texto: rótulo padrão em itálico', () => {
    render(<Bolha mensagem={msg({ tipo: 'nao_suportada', texto: null, direcao: 'entrada', origem: 'lead' })} />)
    expect(screen.getByText('Mensagem não suportada')).toHaveClass('italic')
  })

  it('não suportada com tipo original conhecido: nome amigável; desconhecido: aviso genérico, sem nome técnico', () => {
    const { unmount } = render(
      <Bolha
        mensagem={msg({ tipo: 'nao_suportada', texto: 'Mensagem não suportada', dados: { tipo_original: 'ptvMessage' }, direcao: 'entrada', origem: 'lead' })}
      />,
    )
    const el = screen.getByText('Mensagem não suportada (vídeo redondo)')
    expect(el).not.toHaveAttribute('title')
    unmount()
    render(
      <Bolha
        mensagem={msg({ tipo: 'nao_suportada', texto: 'Mensagem não suportada', dados: { tipo_original: 'novoTipoMessage' }, direcao: 'entrada', origem: 'lead' })}
      />,
    )
    expect(screen.getByText('Mensagem não suportada')).not.toHaveAttribute('title')
    expect(document.body.innerHTML).not.toContain('novoTipoMessage')
  })

  it.each(['Figurinha', 'Localização', 'Contato', 'Enquete'])('não suportada mostra o texto da API: %s', (texto) => {
    render(<Bolha mensagem={msg({ tipo: 'nao_suportada', texto, direcao: 'entrada', origem: 'lead' })} />)
    const el = screen.getByText(texto)
    expect(el).toHaveClass('italic')
    expect(el.textContent).toBe(texto)
    expect(screen.queryByText('Mensagem não suportada')).not.toBeInTheDocument()
  })
})
