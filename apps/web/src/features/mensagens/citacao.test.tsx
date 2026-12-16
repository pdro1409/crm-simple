import type { ReactNode } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { Mensagem } from '@/lib/tipos'
import type { CacheMensagens, MensagemVista } from './reconciliar-mensagens'

const h = vi.hoisted(() => ({
  post: vi.fn(),
  paginas: [] as { itens: unknown[]; proximo: unknown }[],
  temMais: false,
  fetchNextPage: vi.fn(),
  enviar: vi.fn(),
}))

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/lib/api', () => ({
  api: { post: h.post },
  ApiError: class extends Error {},
  avisarErro: vi.fn(),
  mensagemDeErro: (e: unknown) => String(e),
}))
vi.mock('@/lib/supabase', () => ({
  supabase: { storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: 'https://x' }, error: null }) }) } },
}))
vi.mock('@/lib/online', () => ({ useRede: () => ({ online: true }) }))
vi.mock('../config/hooks', () => ({ useMapaMembros: () => new Map([['u2', { nome: 'Bruna' }]]) }))
vi.mock('../perfil/hooks', () => ({ useAssinar: () => ({ estado: 'pronto', ligado: false, nome: null }) }))
vi.mock('../agendadas/hooks', () => ({ useCriarAgendada: () => ({ mutateAsync: vi.fn() }) }))
vi.mock('../notas/hooks', () => ({
  useNotas: () => ({ data: [] }),
  useNotasTempoReal: () => {},
  useEnviarNota: () => ({ mutateAsync: vi.fn() }),
  useMencionaveis: () => [],
}))
vi.mock('./hooks-reacoes', async (original) => ({
  ...(await original<typeof import('./hooks-reacoes')>()),
  useReacoes: () => new Map(),
  useReagir: () => ({ mutate: vi.fn() }),
}))
vi.mock('./hooks-mensagens', async (original) => {
  const real = await original<typeof import('./hooks-mensagens')>()
  return {
    ...real,
    useMensagens: () => ({
      data: { pages: h.paginas, pageParams: [] },
      isPending: false,
      isError: false,
      hasNextPage: h.temMais,
      isFetchingNextPage: false,
    isFetching: false,
    isFetchedAfterMount: true,
      fetchNextPage: h.fetchNextPage,
    }),
    useMensagensTempoReal: () => {},
    useEnviarMensagem: () => ({ enviar: h.enviar }),
    useReenviar: () => ({ mutate: vi.fn() }),
  }
})

import { toast } from 'sonner'
import { Bolha } from './Bolha'
import { CaixaEnvio } from './CaixaEnvio'
import { Historico } from './Chat'
import { ProvedorCitacao, resumoMensagem, type ContextoCitacao } from './citacao'
import { corpoEnvio, enviarMensagem } from './hooks-mensagens'

let seq = 0
const msg = (extra: Partial<MensagemVista> = {}): MensagemVista => {
  seq += 1
  return {
    id: `m${seq}`,
    conta_id: 'ct',
    conversa_id: 'cv',
    direcao: 'entrada',
    origem: 'lead',
    tipo: 'texto',
    texto: `texto ${seq}`,
    midia_path: null,
    midia_mime: null,
    midia_nome: null,
    status: 'recebida',
    externo_id: `X${seq}`,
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
    criado_em: `2026-12-08T10:00:${String(seq).padStart(2, '0')}+00:00`,
    tentado_em: '2026-12-08T10:00:00+00:00',
    ...extra,
  }
}

function contexto(mensagens: Mensagem[], extra: Partial<ContextoCitacao> = {}): ContextoCitacao {
  return {
    porId: new Map(mensagens.map((m) => [m.id, m])),
    leadId: 'lead-1',
    nomeLead: 'Maria Cliente',
    euId: 'u1',
    nomeMembro: (id) => (id === 'u2' ? 'Bruna' : null),
    irPara: vi.fn(),
    destacada: null,
    ...extra,
  }
}

function comQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>{ui}</TooltipProvider>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  seq = 0
  h.post.mockReset()
  h.enviar.mockReset()
  h.fetchNextPage.mockReset()
  h.paginas = []
  h.temMais = false
  vi.mocked(toast.error).mockClear()
})

describe('resumoMensagem', () => {
  it('texto, foto, áudio e documento', () => {
    expect(resumoMensagem({ tipo: 'texto', texto: 'oi', midia_nome: null })).toBe('oi')
    expect(resumoMensagem({ tipo: 'imagem', texto: null, midia_nome: 'a.jpg' })).toBe('📷 Foto')
    expect(resumoMensagem({ tipo: 'imagem', texto: 'veja', midia_nome: null })).toBe('📷 veja')
    expect(resumoMensagem({ tipo: 'audio', texto: null, midia_nome: null })).toBe('🎤 Áudio')
    expect(resumoMensagem({ tipo: 'documento', texto: 'leg', midia_nome: 'proposta.pdf' })).toBe('📄 proposta.pdf')
  })
})

describe('faixa de citação na caixa de envio', () => {
  const respondendo = { mensagemId: 'm1', nome: 'Maria Cliente', trecho: 'Tem azul?', cor: 'var(--color-etapa-2)' }

  it('mostra nome e trecho; × e Esc cancelam', async () => {
    const aoCancelar = vi.fn()
    render(
      <CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} respondendo={respondendo} aoCancelarResposta={aoCancelar} />,
    )
    const faixa = screen.getByRole('group', { name: 'Respondendo a' })
    expect(faixa).toHaveTextContent('Maria Cliente')
    expect(faixa).toHaveTextContent('Tem azul?')
    expect(screen.getByLabelText('Mensagem')).toHaveFocus()

    await userEvent.click(screen.getByRole('button', { name: 'Cancelar resposta' }))
    expect(aoCancelar).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(screen.getByLabelText('Mensagem'), { key: 'Escape' })
    expect(aoCancelar).toHaveBeenCalledTimes(2)
  })

  it('sem resposta, não há faixa e Esc não faz nada', () => {
    const aoCancelar = vi.fn()
    render(<CaixaEnvio aoEnviarTexto={vi.fn()} aoEnviarArquivo={vi.fn()} aoCancelarResposta={aoCancelar} />)
    expect(screen.queryByRole('group', { name: 'Respondendo a' })).toBeNull()
    fireEvent.keyDown(screen.getByLabelText('Mensagem'), { key: 'Escape' })
    expect(aoCancelar).not.toHaveBeenCalled()
  })
})

describe('envio com respondeA', () => {
  it('corpo: JSON no texto e campo do multipart na mídia', () => {
    expect(corpoEnvio({ tipo: 'texto', texto: 'oi', respondeA: 'm1' })).toEqual({
      caminho: 'mensagens',
      corpo: { texto: 'oi', respondeA: 'm1' },
    })
    expect(corpoEnvio({ tipo: 'texto', texto: 'oi' }).corpo).toEqual({ texto: 'oi' })
    const midia = corpoEnvio({ tipo: 'audio', arquivo: new File(['x'], 'a.webm'), respondeA: 'm1' })
    expect((midia.corpo as FormData).get('respondeA')).toBe('m1')
  })

  it('a bolha otimista já leva a citação', () => {
    const qc = new QueryClient()
    qc.setQueryData<CacheMensagens>(['mensagens', 'cv'], { pages: [{ itens: [], proximo: null }], pageParams: [null] })
    h.post.mockReturnValue(new Promise(() => {}))
    enviarMensagem(qc, 'cv', { tipo: 'texto', texto: 'claro', respondeA: 'm1', citada: { externoId: 'X1', previa: 'Tem azul?' } })
    expect(h.post).toHaveBeenCalledWith('/api/conversas/cv/mensagens', { texto: 'claro', respondeA: 'm1' })
    const temp = qc.getQueryData<CacheMensagens>(['mensagens', 'cv'])!.pages[0]!.itens[0]!
    expect(temp).toMatchObject({ responde_a_id: 'm1', citacao_externo_id: 'X1', citacao_previa: 'Tem azul?' })
  })
})

describe('bloco citado na bolha', () => {
  it('com a original carregada: nome do lead e trecho; clicar vai até ela', async () => {
    const original = msg({ texto: 'Tem azul?' })
    const resposta = msg({ direcao: 'saida', origem: 'crm', status: 'enviada', texto: 'Tem!', responde_a_id: original.id })
    const ctx = contexto([original, resposta])
    comQuery(
      <ProvedorCitacao value={ctx}>
        <Bolha mensagem={resposta} />
      </ProvedorCitacao>,
    )
    const bloco = screen.getByTestId('bloco-citado')
    expect(bloco).toHaveTextContent('Maria Cliente')
    expect(bloco).toHaveTextContent('Tem azul?')
    await userEvent.click(bloco)
    expect(ctx.irPara).toHaveBeenCalledWith(original.id)
  })

  it('"Você" para a minha, nome do atendente para a de outro', () => {
    const minha = msg({ direcao: 'saida', origem: 'crm', enviado_por: 'u1', texto: 'a' })
    const deOutro = msg({ direcao: 'saida', origem: 'crm', enviado_por: 'u2', texto: 'b' })
    const r1 = msg({ responde_a_id: minha.id })
    const r2 = msg({ responde_a_id: deOutro.id })
    comQuery(
      <ProvedorCitacao value={contexto([minha, deOutro])}>
        <Bolha mensagem={r1} />
        <Bolha mensagem={r2} />
      </ProvedorCitacao>,
    )
    const [b1, b2] = screen.getAllByTestId('bloco-citado')
    expect(b1).toHaveTextContent('Você')
    expect(b2).toHaveTextContent('Bruna')
  })

  it('sem a original no CRM: só a prévia, sem link', () => {
    const resposta = msg({ citacao_externo_id: 'ANTIGA', citacao_previa: 'mensagem de antes' })
    comQuery(
      <ProvedorCitacao value={contexto([])}>
        <Bolha mensagem={resposta} />
      </ProvedorCitacao>,
    )
    const bloco = screen.getByTestId('bloco-citado')
    expect(bloco.tagName).toBe('DIV')
    expect(bloco).toHaveTextContent('mensagem de antes')
    expect(screen.queryByRole('button', { name: /Ir para a mensagem citada/ })).toBeNull()
  })

  it('mídia citada e citação numa bolha de mídia com legenda', () => {
    const foto = msg({ tipo: 'imagem', texto: null, midia_path: 'x/cv/f.png' })
    const doc = msg({ tipo: 'documento', texto: null, midia_nome: 'proposta.pdf', midia_path: 'x/cv/p.pdf' })
    const r1 = msg({ responde_a_id: foto.id })
    const r2 = msg({ tipo: 'imagem', texto: 'esta?', midia_path: 'x/cv/g.png', responde_a_id: doc.id })
    comQuery(
      <ProvedorCitacao value={contexto([foto, doc])}>
        <Bolha mensagem={r1} />
        <Bolha mensagem={r2} />
      </ProvedorCitacao>,
    )
    const [b1, b2] = screen.getAllByTestId('bloco-citado')
    expect(b1).toHaveTextContent('📷 Foto')
    expect(b2).toHaveTextContent('📄 proposta.pdf')
  })

  it('Responder: desabilitado sem externo_id; ligado chama aoResponder', async () => {
    const aoResponder = vi.fn()
    const { rerender } = comQuery(<Bolha mensagem={msg({ externo_id: null })} aoResponder={aoResponder} />)
    expect(screen.getByRole('button', { name: /Responder \(aguardando/ })).toBeDisabled()
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <TooltipProvider>
          <Bolha mensagem={msg()} aoResponder={aoResponder} />
        </TooltipProvider>
      </QueryClientProvider>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Responder' }))
    expect(aoResponder).toHaveBeenCalled()
  })
})

describe('histórico: responder e ir até a original', () => {
  const renderHistorico = () =>
    comQuery(<Historico conversaId="cv" bloqueada={false} podeEnviar leadId="lead-1" nomeLead="Maria Cliente" euId="u1" />)

  it('Responder abre a faixa, o envio leva respondeA e limpa a faixa', async () => {
    const original = msg({ texto: 'Tem azul?' })
    h.paginas = [{ itens: [original], proximo: null }]
    renderHistorico()
    await userEvent.click(screen.getByRole('button', { name: 'Responder' }))
    expect(screen.getByRole('group', { name: 'Respondendo a' })).toHaveTextContent('Tem azul?')
    await userEvent.type(screen.getByLabelText('Mensagem'), 'Tem sim{Enter}')
    expect(h.enviar).toHaveBeenCalledWith(
      expect.objectContaining({ tipo: 'texto', texto: 'Tem sim', respondeA: original.id, citada: { externoId: 'X1', previa: 'Tem azul?' } }),
    )
    expect(screen.queryByRole('group', { name: 'Respondendo a' })).toBeNull()
  })

  it('conversa arquivada: sem Responder nem Reagir', () => {
    h.paginas = [{ itens: [msg({ texto: 'Tem azul?' })], proximo: null }]
    comQuery(<Historico conversaId="cv" bloqueada={false} podeEnviar arquivada leadId="lead-1" nomeLead="Maria Cliente" euId="u1" />)
    expect(screen.getByText('Tem azul?')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Responder' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Reagir/ })).toBeNull()
  })

  it('clicar na citação rola até a original carregada e a destaca', async () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    const original = msg({ texto: 'Tem azul?' })
    const resposta = msg({ texto: 'esse', responde_a_id: original.id })
    // Páginas: mais nova primeiro.
    h.paginas = [{ itens: [resposta, original], proximo: null }]
    renderHistorico()
    await userEvent.click(screen.getByTestId('bloco-citado'))
    await waitFor(() => expect(scroll).toHaveBeenCalled())
    const alvo = scroll.mock.contexts[0] as HTMLElement
    expect(alvo.dataset.mensagemId).toBe(original.id)
    expect(alvo).toHaveAttribute('data-destacada')
    expect(h.fetchNextPage).not.toHaveBeenCalled()
  })

  it('original fora das páginas: carrega as anteriores até achar', async () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    const original = msg({ texto: 'antiga' })
    const resposta = msg({ texto: 'esse', responde_a_id: original.id })
    h.paginas = [{ itens: [resposta], proximo: {} }]
    h.temMais = true
    let chamadas = 0
    h.fetchNextPage.mockImplementation(async () => {
      chamadas += 1
      if (chamadas === 1) {
        h.paginas = [...h.paginas, { itens: [msg()], proximo: {} }]
        return { data: { pages: h.paginas }, hasNextPage: true }
      }
      h.paginas = [...h.paginas, { itens: [original], proximo: null }]
      h.temMais = false
      return { data: { pages: h.paginas }, hasNextPage: false }
    })
    const { rerender } = renderHistorico()
    await act(async () => {
      fireEvent.click(screen.getByTestId('bloco-citado'))
    })
    await waitFor(() => expect(h.fetchNextPage).toHaveBeenCalledTimes(2))
    // O componente real recebe as páginas novas pelo cache; aqui, por novo render.
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <TooltipProvider>
          <Historico conversaId="cv" bloqueada={false} podeEnviar leadId="lead-1" nomeLead="Maria Cliente" euId="u1" />
        </TooltipProvider>
      </QueryClientProvider>,
    )
    await waitFor(() => expect(scroll).toHaveBeenCalled())
    expect((scroll.mock.contexts.at(-1) as HTMLElement).dataset.mensagemId).toBe(original.id)
  })

  it('não achou (fim da conversa ou limite): toast', async () => {
    const resposta = msg({ responde_a_id: 'sumiu', citacao_previa: 'algo' })
    h.paginas = [{ itens: [resposta], proximo: null }]
    renderHistorico()
    await userEvent.click(screen.getByTestId('bloco-citado'))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Mensagem original não está mais disponível'))
  })
})
