import type { ReactNode } from 'react'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Bolha } from './Bolha'
import { resumoMensagem } from './citacao'
import type { MensagemVista } from './hooks-mensagens'

const h = vi.hoisted(() => ({ createSignedUrl: vi.fn() }))

vi.mock('@/lib/supabase', () => ({
  supabase: { storage: { from: () => ({ createSignedUrl: h.createSignedUrl }) } },
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))

beforeEach(() => {
  h.createSignedUrl.mockReset()
  h.createSignedUrl.mockResolvedValue({ data: { signedUrl: 'https://storage.test/fig.webp' }, error: null })
})

function comQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>)
}

const msg = (extra: Partial<MensagemVista>): MensagemVista => ({
  id: 'm1',
  conta_id: 'conta-1',
  conversa_id: 'cv1',
  direcao: 'entrada',
  origem: 'lead',
  tipo: 'texto',
  texto: null,
  midia_path: null,
  midia_mime: null,
  midia_nome: null,
  status: 'recebida',
  externo_id: 'EXT1',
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
  criado_em: '2026-12-08T17:32:00+00:00',
  tentado_em: '2026-12-08T17:32:00+00:00',
  ...extra,
})

describe('bolhas dos tipos novos', () => {
  it('figurinha: imagem de 160 px sem fundo de bolha, hora sobreposta', async () => {
    comQuery(<Bolha mensagem={msg({ tipo: 'figurinha', midia_path: 'conta-1/cv1/f.webp', dados: { animada: true } })} />)
    const img = await screen.findByTestId('figurinha')
    expect(img).toHaveAttribute('src', 'https://storage.test/fig.webp')
    expect(img).toHaveClass('size-40')
    const moldura = document.querySelector('[data-tipo="figurinha"]')!
    expect(moldura.className).not.toMatch(/bg-bolha-entrada/)
    expect(within(moldura as HTMLElement).getByText(/\d{2}:\d{2}/)).toBeInTheDocument()
  })

  it('figurinha: estrela de favoritar no hover; marcada quando já é favorita', async () => {
    const aoFavoritar = vi.fn()
    const { rerender } = comQuery(
      <Bolha mensagem={msg({ tipo: 'figurinha', midia_path: 'conta-1/cv1/f.webp' })} aoFavoritar={aoFavoritar} />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Favoritar figurinha' }))
    expect(aoFavoritar).toHaveBeenCalledTimes(1)
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <Bolha mensagem={msg({ tipo: 'figurinha', midia_path: 'conta-1/cv1/f.webp' })} aoFavoritar={aoFavoritar} favorita />
      </QueryClientProvider>,
    )
    expect(screen.getByRole('button', { name: 'Remover das favoritas' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('figurinha otimista usa a URL local do arquivo', () => {
    comQuery(<Bolha mensagem={msg({ id: 'tmp-1', tipo: 'figurinha', direcao: 'saida', status: 'pendente', local: { urlLocal: 'blob:x' } })} />)
    expect(screen.getByTestId('figurinha')).toHaveAttribute('src', 'blob:x')
  })

  it('localização: nome, endereço e link do Google Maps em nova aba', () => {
    comQuery(
      <Bolha
        mensagem={msg({
          tipo: 'localizacao',
          texto: 'Loja',
          dados: { latitude: -23.5613, longitude: -46.6565, nome: 'Loja Exemplo', endereco: 'Av. Exemplo, 1000', ao_vivo: false },
        })}
      />,
    )
    expect(screen.getByText('Loja Exemplo')).toBeInTheDocument()
    expect(screen.getByText('Av. Exemplo, 1000')).toBeInTheDocument()
    const link = screen.getByRole('link', { name: /Abrir no Google Maps/ })
    expect(link).toHaveAttribute('href', 'https://www.google.com/maps?q=-23.5613,-46.6565')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('localização em tempo real mostra o rótulo e a última posição', () => {
    comQuery(<Bolha mensagem={msg({ tipo: 'localizacao', dados: { latitude: 1, longitude: 2, nome: null, endereco: null, ao_vivo: true } })} />)
    expect(screen.getByText('Localização em tempo real')).toBeInTheDocument()
    expect(screen.getByText('Última posição recebida')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Abrir no Google Maps/ })).toHaveAttribute('href', 'https://www.google.com/maps?q=1,2')
  })

  it('contato: nome, telefone formatado e "Abrir conversa" só com a ação', async () => {
    const dados = {
      contatos: [
        { nome: 'João Exemplo', telefones: [{ exibicao: '+55 11 91234-5678', numero: '5511912345678', whatsapp: true }] },
        { nome: 'Bruno Fixo', telefones: [{ exibicao: '(11) 3333-4444', numero: null, whatsapp: false }] },
      ],
    }
    const { unmount } = comQuery(<Bolha mensagem={msg({ tipo: 'contato', texto: 'João Exemplo e mais 1', dados })} />)
    expect(screen.getByText('João Exemplo')).toBeInTheDocument()
    expect(screen.getByText('(11) 91234-5678')).toBeInTheDocument()
    expect(screen.getByText('(11) 3333-4444')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Abrir conversa/ })).toBeNull()
    unmount()

    const abrir = vi.fn()
    comQuery(<Bolha mensagem={msg({ tipo: 'contato', dados })} aoAbrirContato={abrir} />)
    const botoes = screen.getAllByRole('button', { name: /Abrir conversa/ })
    expect(botoes).toHaveLength(1)
    await userEvent.click(botoes[0]!)
    expect(abrir).toHaveBeenCalledWith('5511912345678', 'João Exemplo')
  })

  it('enquete: pergunta e opções, só leitura', () => {
    comQuery(
      <Bolha mensagem={msg({ tipo: 'enquete', texto: 'Qual cor?', dados: { pergunta: 'Qual cor?', opcoes: ['Azul', 'Verde'], multipla: false } })} />,
    )
    const cartao = screen.getByTestId('cartao-enquete')
    expect(within(cartao).getByText('Qual cor?')).toBeInTheDocument()
    expect(within(cartao).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Azul', 'Verde'])
    expect(within(cartao).queryByRole('button')).toBeNull()
  })

  it('visualização única: aviso pelo tipo de mídia', () => {
    comQuery(<Bolha mensagem={msg({ tipo: 'visualizacao_unica', dados: { midia: 'video' } })} />)
    expect(screen.getByText('🎥 Vídeo de visualização única')).toBeInTheDocument()
  })

  it('chamada perdida: mensagem de sistema centralizada com a hora, sem reagir nem responder', () => {
    comQuery(<Bolha mensagem={msg({ tipo: 'chamada', dados: { video: false } })} aoReagir={vi.fn()} aoResponder={vi.fn()} />)
    const sistema = screen.getByRole('status')
    expect(sistema).toHaveTextContent(/📞 Chamada de voz perdida · \d{2}:\d{2}/)
    expect(screen.queryByRole('button', { name: 'Reagir' })).toBeNull()
  })

  it('apagada: aviso em itálico e "Ver original" expande o conteúdo', async () => {
    comQuery(<Bolha mensagem={msg({ texto: 'mensagem secreta', apagada_em: '2026-12-08T17:40:00+00:00' })} />)
    expect(screen.getByTestId('apagada')).toHaveTextContent('🚫 Mensagem apagada')
    expect(screen.queryByText('mensagem secreta')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Ver original' }))
    expect(screen.getByText('mensagem secreta')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Ocultar original' })).toHaveAttribute('aria-expanded', 'true')
  })

  it('editada: "editada" é um botão que expande e recolhe o texto anterior, também pelo teclado', async () => {
    comQuery(<Bolha mensagem={msg({ texto: 'quero o azul', editada_em: '2026-12-08T17:35:00+00:00', texto_anterior: 'quero o verde' })} />)
    const botao = screen.getByRole('button', { name: /Mensagem editada. Ver o texto anterior/ })
    expect(botao).toHaveTextContent('editada')
    expect(botao).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('quero o verde')).toBeNull()
    // Alvo de 44 px no toque (pseudo-elemento, sem mexer no layout da hora).
    expect(botao.className).toContain('pointer-coarse:after:size-11')

    await userEvent.click(botao)
    expect(botao).toHaveAttribute('aria-expanded', 'true')
    const anterior = screen.getByTestId('texto-anterior')
    expect(anterior).toHaveTextContent('quero o verde')
    expect(botao).toHaveAttribute('aria-controls', anterior.id)
    await userEvent.click(botao)
    expect(screen.queryByTestId('texto-anterior')).toBeNull()

    // Teclado: Tab até o botão, Enter abre e Espaço fecha.
    botao.blur()
    await userEvent.tab()
    expect(botao).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(screen.getByTestId('texto-anterior')).toHaveTextContent('quero o verde')
    await userEvent.keyboard(' ')
    expect(screen.queryByTestId('texto-anterior')).toBeNull()
  })

  it('editada sem o texto anterior guardado: só o rótulo, sem botão', () => {
    comQuery(<Bolha mensagem={msg({ texto: 'quero o azul', editada_em: '2026-12-08T17:35:00+00:00' })} />)
    expect(screen.getByTestId('editada').tagName).toBe('SPAN')
    expect(screen.queryByRole('button', { name: /editada/ })).toBeNull()
  })

  it('figurinha recebida sem arquivo: skeleton nos primeiros 2 minutos, depois "Figurinha indisponível"', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      vi.setSystemTime(new Date('2026-12-08T17:33:00Z'))
      const recebida = msg({ tipo: 'figurinha', criado_em: '2026-12-08T17:32:00+00:00' })
      comQuery(<Bolha mensagem={recebida} />)
      expect(screen.getByLabelText('Carregando figurinha')).toBeInTheDocument()
      // Montada 1 minuto depois de criado_em: os 2 minutos contam da montagem.
      act(() => {
        vi.advanceTimersByTime(61_000)
      })
      expect(screen.getByLabelText('Carregando figurinha')).toBeInTheDocument()
      act(() => {
        vi.advanceTimersByTime(60_000)
      })
      expect(screen.queryByLabelText('Carregando figurinha')).toBeNull()
      expect(screen.getByText('Figurinha indisponível')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('figurinha antiga sem arquivo: "Figurinha indisponível" já na montagem, sem skeleton', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      // Conversa aberta 1 dia depois: a montagem está fora da folga de relógio, o prazo conta de criado_em.
      vi.setSystemTime(new Date('2026-12-09T17:32:00Z'))
      comQuery(<Bolha mensagem={msg({ tipo: 'figurinha', criado_em: '2026-12-08T17:32:00+00:00' })} />)
      expect(screen.queryByLabelText('Carregando figurinha')).toBeNull()
      expect(screen.getByText('Figurinha indisponível')).toBeInTheDocument()

      // Fora da folga por pouco (5 minutos): também conta de criado_em, e o prazo de 2 minutos já passou.
      vi.setSystemTime(new Date('2026-12-08T17:37:00Z'))
      comQuery(<Bolha mensagem={msg({ id: 'm2', tipo: 'figurinha', criado_em: '2026-12-08T17:32:00+00:00' })} />)
      expect(screen.queryByLabelText('Carregando figurinha')).toBeNull()
      expect(screen.getAllByText('Figurinha indisponível')).toHaveLength(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('figurinha sem arquivo: dentro da folga de 5 minutos, o prazo conta do maior entre criado_em e a montagem', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      // Relógio do aparelho 4 minutos adiantado: criado_em (do servidor) já parece velho na montagem.
      vi.setSystemTime(new Date('2026-12-08T17:36:00Z'))
      const { unmount } = comQuery(<Bolha mensagem={msg({ tipo: 'figurinha', criado_em: '2026-12-08T17:32:00+00:00' })} />)
      expect(screen.getByLabelText('Carregando figurinha')).toBeInTheDocument()
      act(() => {
        vi.advanceTimersByTime(119_000)
      })
      expect(screen.getByLabelText('Carregando figurinha')).toBeInTheDocument()
      act(() => {
        vi.advanceTimersByTime(2_000)
      })
      expect(screen.queryByLabelText('Carregando figurinha')).toBeNull()
      expect(screen.getByText('Figurinha indisponível')).toBeInTheDocument()
      unmount()

      // criado_em no futuro (relógio do aparelho atrasado): conta de criado_em, que é mais tarde que a montagem.
      vi.setSystemTime(new Date('2026-12-08T17:30:00Z'))
      comQuery(<Bolha mensagem={msg({ id: 'm2', tipo: 'figurinha', criado_em: '2026-12-08T17:31:00+00:00' })} />)
      act(() => {
        vi.advanceTimersByTime(150_000)
      })
      expect(screen.getByLabelText('Carregando figurinha')).toBeInTheDocument()
      act(() => {
        vi.advanceTimersByTime(31_000)
      })
      expect(screen.queryByLabelText('Carregando figurinha')).toBeNull()
      expect(screen.getByText('Figurinha indisponível')).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('bloco citado: rótulos dos tipos novos', () => {
    const r = (tipo: MensagemVista['tipo'], texto: string | null = null) => resumoMensagem({ tipo, texto, midia_nome: null })
    expect(r('figurinha')).toBe('🏷️ Figurinha')
    expect(r('localizacao', 'Loja')).toBe('📍 Loja')
    expect(r('contato', 'João')).toBe('👤 João')
    expect(r('enquete', 'Qual cor?')).toBe('📊 Qual cor?')
    expect(r('visualizacao_unica')).toBe('📷 Visualização única')
    expect(r('chamada')).toBe('📞 Chamada')
  })
})
