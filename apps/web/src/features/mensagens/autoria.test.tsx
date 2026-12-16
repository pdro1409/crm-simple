import type { ReactNode } from 'react'
import { render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { MensagemVista } from './reconciliar-mensagens'

const h = vi.hoisted(() => ({
  paginas: [] as { itens: unknown[]; proximo: unknown }[],
  membros: new Map<string, { nome: string; usuario_id?: string; foto_path?: string | null }>(),
}))

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/lib/api', () => ({
  api: { post: vi.fn() },
  ApiError: class extends Error {},
  avisarErro: vi.fn(),
  mensagemDeErro: (e: unknown) => String(e),
}))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/online', () => ({ useRede: () => ({ online: true }) }))
vi.mock('../config/hooks', () => ({ useMapaMembros: () => h.membros }))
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
vi.mock('./hooks-mensagens', async (original) => ({
  ...(await original<typeof import('./hooks-mensagens')>()),
  useMensagens: () => ({
    data: { pages: h.paginas, pageParams: [] },
    isPending: false,
    isError: false,
    hasNextPage: false,
    isFetchingNextPage: false,
    isFetching: false,
    isFetchedAfterMount: true,
    fetchNextPage: vi.fn(),
  }),
  useMensagensTempoReal: () => {},
  useEnviarMensagem: () => ({ enviar: vi.fn() }),
  useReenviar: () => ({ mutate: vi.fn() }),
}))

import { Bolha } from './Bolha'
import { Historico } from './Chat'
import { avatarAutor, chaveAutor, rotuloAutor, type ContextoAutoria } from './autoria'

let seq = 0
const msg = (extra: Partial<MensagemVista> = {}): MensagemVista => {
  seq += 1
  return {
    id: `m${seq}`,
    conta_id: 'ct',
    conversa_id: 'cv',
    direcao: 'saida',
    origem: 'crm',
    tipo: 'texto',
    texto: `texto ${seq}`,
    midia_path: null,
    midia_mime: null,
    midia_nome: null,
    status: 'enviada',
    externo_id: `X${seq}`,
    enviado_por: 'u2',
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
    criado_em: `2026-12-08T10:00:${String(seq % 60).padStart(2, '0')}+00:00`,
    tentado_em: '2026-12-08T10:00:00+00:00',
    ...extra,
  }
}

const ctx: ContextoAutoria = {
  euId: 'u1',
  nomeMembro: (id) => ({ u1: 'Ana Souza', u2: 'Bruna Lima' })[id] ?? null,
  membrosCarregados: true,
}

describe('rotuloAutor', () => {
  it('atendente: o nome do membro, assinada ou não (o cabeçalho do grupo sempre mostra quem enviou)', () => {
    expect(rotuloAutor(msg(), ctx)).toEqual({ tipo: 'membro', texto: 'Bruna Lima' })
    expect(rotuloAutor(msg({ assinatura: 'Bruna · Vendas' }), ctx)).toEqual({ tipo: 'membro', texto: 'Bruna Lima' })
  })
  it('automação e celular', () => {
    expect(rotuloAutor(msg({ origem: 'automacao', enviado_por: null }), ctx)).toEqual({ tipo: 'automacao', texto: 'Automação' })
    expect(rotuloAutor(msg({ origem: 'celular', enviado_por: null }), ctx)).toEqual({ tipo: 'celular', texto: 'Pelo celular' })
  })
  it('resposta fora do horário: "Fora do horário" (o relógio vai na foto), mesmo sem membros carregados', () => {
    const m = msg({ origem: 'fora_horario', enviado_por: null })
    expect(rotuloAutor(m, ctx)).toEqual({ tipo: 'fora_horario', texto: 'Fora do horário' })
    expect(rotuloAutor(m, { ...ctx, membrosCarregados: false })).toEqual({ tipo: 'fora_horario', texto: 'Fora do horário' })
    expect(chaveAutor(m, 'u1')).toBe('fora_horario')
  })
  it('membro removido vira "Ex-atendente", mas só depois de carregar os membros', () => {
    expect(rotuloAutor(msg({ enviado_por: 'u9' }), ctx)).toEqual({ tipo: 'ex', texto: 'Ex-atendente' })
    expect(rotuloAutor(msg({ enviado_por: null }), ctx)).toEqual({ tipo: 'ex', texto: 'Ex-atendente' })
    expect(rotuloAutor(msg({ enviado_por: 'u9' }), { ...ctx, membrosCarregados: false })).toBeNull()
  })
  it('membros carregando: a assinatura, se houver, faz as vezes do nome', () => {
    expect(rotuloAutor(msg({ enviado_por: 'u9', assinatura: 'Bia' }), { ...ctx, membrosCarregados: false })).toEqual({
      tipo: 'membro',
      texto: 'Bia',
    })
  })
  it('bolha otimista (sem enviado_por) é de quem envia', () => {
    const tmp = msg({ id: 'tmp-1', enviado_por: null })
    expect(rotuloAutor(tmp, ctx)).toEqual({ tipo: 'membro', texto: 'Ana Souza' })
    expect(chaveAutor(tmp, 'u1')).toBe(chaveAutor(msg({ enviado_por: 'u1' }), 'u1'))
  })
  it('recebida não tem rótulo', () => {
    expect(rotuloAutor(msg({ direcao: 'entrada', origem: 'lead', enviado_por: null }), ctx)).toBeNull()
  })
})

describe('Bolha sem o autor dentro', () => {
  it('sem rótulo interno: o autor fica no cabeçalho do grupo', () => {
    render(<Bolha mensagem={msg()} />)
    expect(screen.queryByTestId('autor-bolha')).toBeNull()
    expect(screen.queryByTestId('assinatura')).toBeNull()
  })
  it('assinada: a linha da assinatura (o que o lead vê) continua', () => {
    render(<Bolha mensagem={msg({ assinatura: 'Bruna · Vendas' })} />)
    expect(screen.getByTestId('assinatura')).toHaveTextContent('Bruna · Vendas:')
  })
})

describe('avatarAutor', () => {
  it('foto do atendente mesmo assinada; ícone para automação, fora do horário, celular e ex-atendente', () => {
    expect(avatarAutor(msg({ assinatura: 'Bruna' }), ctx)).toEqual({ tipo: 'membro', usuarioId: 'u2' })
    expect(avatarAutor(msg({ origem: 'automacao', enviado_por: null }), ctx)).toEqual({ tipo: 'automacao' })
    expect(avatarAutor(msg({ origem: 'fora_horario', enviado_por: null }), ctx)).toEqual({ tipo: 'fora_horario' })
    expect(avatarAutor(msg({ origem: 'celular', enviado_por: null }), ctx)).toEqual({ tipo: 'celular' })
    expect(avatarAutor(msg({ enviado_por: 'u9' }), ctx)).toEqual({ tipo: 'ex' })
    expect(avatarAutor(msg({ enviado_por: 'u9' }), { ...ctx, membrosCarregados: false })).toBeNull()
    expect(avatarAutor(msg({ direcao: 'entrada', origem: 'lead', enviado_por: null }), ctx)).toBeNull()
  })
})

function comQuery(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>{ui}</TooltipProvider>
    </QueryClientProvider>,
  )
}

describe('agrupamento por autor no histórico', () => {
  beforeEach(() => {
    h.membros = new Map([
      ['u1', { nome: 'Ana Souza' }],
      ['u2', { nome: 'Bruna Lima' }],
    ])
  })
  const renderHistorico = () =>
    comQuery(<Historico conversaId="cv" bloqueada={false} podeEnviar leadId="lead-1" nomeLead="Maria Cliente" euId="u1" />)
  const cabecalhoDe = (m: MensagemVista) => document.querySelector<HTMLElement>(`[data-grupo-de="${m.id}"]`)
  const nomeDo = (m: MensagemVista) => cabecalhoDe(m)?.querySelector('[data-testid="nome-grupo"]')?.textContent ?? null

  it('cabeçalho (foto, nome e hora) só na primeira de cada grupo; troca de autor abre grupo novo', () => {
    const a1 = msg({ enviado_por: 'u2' })
    const a2 = msg({ enviado_por: 'u2' })
    const b1 = msg({ enviado_por: 'u1' })
    const auto1 = msg({ origem: 'automacao', enviado_por: null })
    const auto2 = msg({ origem: 'automacao', enviado_por: null })
    const cel = msg({ origem: 'celular', enviado_por: null })
    // Páginas: mais nova primeiro.
    h.paginas = [{ itens: [cel, auto2, auto1, b1, a2, a1], proximo: null }]
    renderHistorico()
    expect(nomeDo(a1)).toBe('Bruna Lima')
    expect(cabecalhoDe(a2)).toBeNull()
    expect(nomeDo(b1)).toBe('Ana Souza')
    expect(nomeDo(auto1)).toBe('Automação')
    expect(cabecalhoDe(auto2)).toBeNull()
    expect(nomeDo(cel)).toBe('Pelo celular')
    expect(cabecalhoDe(auto1)!.querySelector('[data-autor="automacao"]')).not.toBeNull()
    expect(cabecalhoDe(a1)!.querySelector('time')).toHaveTextContent(/^\d{2}:\d{2}$/)
    // Nada de nome dentro da bolha nem coluna de foto ao lado.
    expect(screen.queryByTestId('autor-bolha')).toBeNull()
    expect(screen.queryByTestId('coluna-avatar')).toBeNull()
  })

  it('assinada: nome no cabeçalho e a assinatura na bolha', () => {
    const a1 = msg({ enviado_por: 'u2' })
    const a2 = msg({ enviado_por: 'u2', assinatura: 'Bruna' })
    h.paginas = [{ itens: [a2, a1], proximo: null }]
    renderHistorico()
    expect(nomeDo(a1)).toBe('Bruna Lima')
    expect(within(document.querySelector<HTMLElement>(`[data-mensagem-id="${a2.id}"]`)!).getByTestId('assinatura')).toHaveTextContent(
      'Bruna:',
    )
  })

  it('recebidas: cabeçalho com o nome do lead à esquerda', () => {
    const l1 = msg({ direcao: 'entrada', origem: 'lead', enviado_por: null })
    const l2 = msg({ direcao: 'entrada', origem: 'lead', enviado_por: null })
    h.paginas = [{ itens: [l2, l1], proximo: null }]
    renderHistorico()
    expect(nomeDo(l1)).toBe('Maria Cliente')
    expect(cabecalhoDe(l1)).not.toHaveClass('flex-row-reverse')
    expect(cabecalhoDe(l2)).toBeNull()
  })

  it('separador de não lidas antes da primeira não lida, que abre grupo novo', () => {
    const l1 = msg({ direcao: 'entrada', origem: 'lead', enviado_por: null })
    const l2 = msg({ direcao: 'entrada', origem: 'lead', enviado_por: null })
    const l3 = msg({ direcao: 'entrada', origem: 'lead', enviado_por: null })
    h.paginas = [{ itens: [l3, l2, l1], proximo: null }]
    comQuery(<Historico conversaId="cv" bloqueada={false} podeEnviar leadId="lead-1" nomeLead="Maria" euId="u1" naoLidas={2} />)
    const sep = screen.getByRole('separator', { name: '2 mensagens não lidas' })
    expect(sep.nextElementSibling).toHaveAttribute('data-grupo-de', l2.id)
    expect(cabecalhoDe(l3)).toBeNull()
  })

  it('membros ainda carregando: ninguém aparece como "Ex-atendente"', () => {
    h.membros = new Map()
    const a1 = msg({ enviado_por: 'u2' })
    h.paginas = [{ itens: [a1], proximo: null }]
    renderHistorico()
    expect(nomeDo(a1)).toBeNull()
    expect(screen.queryByText('Ex-atendente')).toBeNull()
  })

  it('avisos do sistema entram por horário e quebram o grupo', () => {
    const a1 = msg({ enviado_por: 'u2', criado_em: '2026-12-08T10:00:00Z' })
    const a2 = msg({ enviado_por: 'u2', criado_em: '2026-12-08T10:10:00Z' })
    h.paginas = [{ itens: [a2, a1], proximo: null }]
    comQuery(
      <Historico
        conversaId="cv"
        bloqueada={false}
        podeEnviar
        leadId="lead-1"
        nomeLead="Maria"
        euId="u1"
        avisos={[{ id: 'e1', criado_em: '2026-12-08T10:05:00Z', conteudo: 'Atendimento #14812 iniciado' }]}
      />,
    )
    expect(screen.getByTestId('aviso-sistema')).toHaveTextContent('Atendimento #14812 iniciado')
    expect(cabecalhoDe(a1)).not.toBeNull()
    expect(cabecalhoDe(a2)).not.toBeNull()
  })
})
