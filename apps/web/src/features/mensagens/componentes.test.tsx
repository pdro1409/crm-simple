import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { Tag } from '@/lib/tipos'
import { Bolha } from './Bolha'
import { FILTROS_INICIAIS, type FiltrosInbox as Filtros } from './filtros'
import { FiltrosInbox } from './FiltrosInbox'
import type { ConversaItem } from './hooks-conversas'
import type { MensagemVista } from './hooks-mensagens'
import { ItemConversa } from './ItemConversa'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

function FiltrosControlado({ aoMudar }: { aoMudar: (f: Filtros) => void }) {
  const [f, setF] = useState(FILTROS_INICIAIS)
  return (
    <FiltrosInbox
      filtros={f}
      aoMudar={(n) => {
        setF(n)
        aoMudar(n)
      }}
      conexoes={[{ id: 'c1', nome: 'Comercial' }]}
      tags={[{ id: 't1', nome: 'VIP' }]}
    />
  )
}

describe('FiltrosInbox', () => {
  it('troca de aba', async () => {
    const aoMudar = vi.fn()
    render(<FiltrosControlado aoMudar={aoMudar} />)
    await userEvent.click(screen.getByRole('tab', { name: 'Sem responsável' }))
    expect(aoMudar).toHaveBeenLastCalledWith(expect.objectContaining({ aba: 'sem_responsavel' }))
    expect(screen.getByRole('tab', { name: 'Sem responsável' })).toHaveAttribute('aria-selected', 'true')
    await userEvent.click(screen.getByRole('tab', { name: 'Minhas' }))
    expect(aoMudar).toHaveBeenLastCalledWith(expect.objectContaining({ aba: 'minhas' }))
  })

  it('busca e limpar busca', async () => {
    const aoMudar = vi.fn()
    render(<FiltrosControlado aoMudar={aoMudar} />)
    await userEvent.type(screen.getByLabelText('Buscar por nome, telefone, e-mail ou CPF'), 'ana')
    expect(aoMudar).toHaveBeenLastCalledWith(expect.objectContaining({ busca: 'ana' }))
    await userEvent.click(screen.getByRole('button', { name: 'Limpar busca' }))
    expect(aoMudar).toHaveBeenLastCalledWith(expect.objectContaining({ busca: '' }))
  })

  it('mostra os filtros de conexão e tag com "todas" por padrão', () => {
    render(<FiltrosControlado aoMudar={vi.fn()} />)
    expect(screen.getByRole('combobox', { name: 'Filtrar por conexão' })).toHaveTextContent('Todas as conexões')
    expect(screen.getByRole('combobox', { name: 'Filtrar por tag' })).toHaveTextContent('Todas as tags')
  })
})

const conversa: ConversaItem = {
  id: 'cv1',
  lead_id: 'l1',
  conexao_id: 'c1',
  responsavel_id: null,
  nao_lidas: 3,
  ultima_mensagem_em: new Date(2026, 11, 8, 9, 5).toISOString(),
  previa: 'Oi, quero um orçamento',
  lead: { id: 'l1', nome: null, telefone: '5511987654321', foto_path: null, lead_tags: [] },
}

const tag = (id: string, nome: string): Tag => ({ id, nome, cor: 'azul', conta_id: 'x', criado_em: '' })

describe('ItemConversa', () => {
  it('mostra telefone formatado, prévia, tempo, não lidas e até 2 tags', () => {
    render(
      <MemoryRouter>
        <ul>
          <ItemConversa
            conversa={conversa}
            selecionada={false}
            agora={new Date(2026, 11, 8, 15, 0)}
            tags={[tag('1', 'VIP'), tag('2', 'Quente'), tag('3', 'SP'), tag('4', 'Indicação')]}
          />
        </ul>
      </MemoryRouter>,
    )
    expect(screen.getByText('(11) 98765-4321')).toBeInTheDocument()
    expect(screen.getByText('Oi, quero um orçamento')).toBeInTheDocument()
    expect(screen.getByText('09:05')).toBeInTheDocument()
    expect(screen.getByLabelText('3 não lidas')).toHaveTextContent('3')
    expect(screen.getByText('VIP')).toBeInTheDocument()
    expect(screen.getByText('Quente')).toBeInTheDocument()
    expect(screen.queryByText('SP')).not.toBeInTheDocument()
    expect(screen.getByText('+2')).toBeInTheDocument()
    expect(screen.getByRole('link')).toHaveAttribute('href', '/mensagens/cv1')
  })

  it('chip da etapa, mini-avatar do responsável e ícone do tipo no lugar do emoji da prévia', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <ul>
            <ItemConversa
              conversa={{ ...conversa, previa: '📷 Foto do produto', previaTipo: 'imagem' }}
              selecionada={false}
              agora={new Date(2026, 11, 8, 15, 0)}
              tags={[]}
              etapa={{ nome: 'Proposta', cor: 'var(--color-etapa-2)' }}
              responsavel={{ usuario_id: 'u2', nome: 'Bruna Lima', foto_path: null } as never}
            />
          </ul>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(screen.getByTestId('chip-etapa')).toHaveTextContent('Proposta')
    expect(screen.getByRole('img', { name: 'Responsável: Bruna Lima' })).toHaveTextContent('BL')
    expect(screen.getByRole('img', { name: 'Foto' })).toHaveAttribute('data-tipo', 'imagem')
    expect(screen.getByText('Foto do produto')).toBeInTheDocument()
    expect(screen.queryByText(/📷/)).not.toBeInTheDocument()
  })

  it('apagada: sem ícone do tipo, com o aviso', () => {
    render(
      <MemoryRouter>
        <ul>
          <ItemConversa
            conversa={{ ...conversa, previa: '🚫 Mensagem apagada', previaTipo: 'audio' }}
            selecionada={false}
            agora={new Date(2026, 11, 8, 15, 0)}
            tags={[]}
          />
        </ul>
      </MemoryRouter>,
    )
    expect(screen.getByText('🚫 Mensagem apagada')).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'Áudio' })).not.toBeInTheDocument()
  })

  it('prévia sem os marcadores do WhatsApp, só texto (sem formatar)', () => {
    const { container } = render(
      <MemoryRouter>
        <ul>
          <ItemConversa
            conversa={{ ...conversa, previa: 'O *frete é grátis* e _rápido_' }}
            selecionada={false}
            agora={new Date(2026, 11, 8, 15, 0)}
            tags={[]}
          />
        </ul>
      </MemoryRouter>,
    )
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

  it.each(['Figurinha', 'Localização', 'Contato', 'Enquete'])('não suportada mostra o texto da API: %s', (texto) => {
    render(<Bolha mensagem={msg({ tipo: 'nao_suportada', texto, direcao: 'entrada', origem: 'lead' })} />)
    const el = screen.getByText(texto)
    expect(el).toHaveClass('italic')
    expect(el.textContent).toBe(texto)
    expect(screen.queryByText('Mensagem não suportada')).not.toBeInTheDocument()
  })
})
