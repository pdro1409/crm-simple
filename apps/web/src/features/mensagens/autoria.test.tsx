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
  it('atendente sem assinatura: o nome do membro', () => {
    expect(rotuloAutor(msg(), ctx)).toEqual({ tipo: 'membro', texto: 'Bruna Lima' })
  })
  it('assinada: nenhum rótulo (o nome já está na assinatura)', () => {
    expect(rotuloAutor(msg({ assinatura: 'Bruna · Vendas' }), ctx)).toBeNull()
  })
  it('automação e celular', () => {
    expect(rotuloAutor(msg({ origem: 'automacao', enviado_por: null }), ctx)).toEqual({ tipo: 'automacao', texto: 'Automação' })
    expect(rotuloAutor(msg({ origem: 'celular', enviado_por: null }), ctx)).toEqual({ tipo: 'celular', texto: 'Pelo celular' })
  })
  it('resposta fora do horário: "⏰ Fora do horário" no lugar do atendente, mesmo sem membros carregados', () => {
    const m = msg({ origem: 'fora_horario', enviado_por: null })
    expect(rotuloAutor(m, ctx)).toEqual({ tipo: 'fora_horario', texto: '⏰ Fora do horário' })
    expect(rotuloAutor(m, { ...ctx, membrosCarregados: false })).toEqual({ tipo: 'fora_horario', texto: '⏰ Fora do horário' })
    expect(chaveAutor(m, 'u1')).toBe('fora_horario')
  })
  it('membro removido vira "Ex-atendente", mas só depois de carregar os membros', () => {
    expect(rotuloAutor(msg({ enviado_por: 'u9' }), ctx)).toEqual({ tipo: 'ex', texto: 'Ex-atendente' })
    expect(rotuloAutor(msg({ enviado_por: null }), ctx)).toEqual({ tipo: 'ex', texto: 'Ex-atendente' })
    expect(rotuloAutor(msg({ enviado_por: 'u9' }), { ...ctx, membrosCarregados: false })).toBeNull()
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

describe('Bolha com o autor', () => {
  it('atendente sem assinatura: o nome vai na linha da hora ("Bruna Lima · 10:00")', () => {
    render(<Bolha mensagem={msg()} autoria={{ tipo: 'membro', texto: 'Bruna Lima' }} />)
    const autor = screen.getByTestId('autor-bolha')
    expect(autor).toHaveTextContent('Bruna Lima ·')
    expect(autor.parentElement!.querySelector('time')).not.toBeNull()
    expect(screen.queryByTestId('assinatura')).toBeNull()
  })
  it('assinada: o nome aparece uma vez só, na assinatura', () => {
    const m = msg({ assinatura: 'Bruna · Vendas' })
    render(<Bolha mensagem={m} autoria={rotuloAutor(m, ctx)} />)
    expect(screen.queryByTestId('autor-bolha')).toBeNull()
    expect(screen.getByTestId('assinatura')).toHaveTextContent('Bruna · Vendas:')
    expect(screen.getAllByText(/Bruna/)).toHaveLength(1)
  })
  it('automação, fora do horário, celular e ex-atendente: o rótulo na meta', () => {
    for (const [extra, texto] of [
      [{ origem: 'automacao', enviado_por: null }, 'Automação'],
      [{ origem: 'fora_horario', enviado_por: null }, '⏰ Fora do horário'],
      [{ origem: 'celular', enviado_por: null }, 'Pelo celular'],
      [{ enviado_por: 'u9' }, 'Ex-atendente'],
    ] as const) {
      const m = msg(extra)
      const { unmount } = render(<Bolha mensagem={m} autoria={rotuloAutor(m, ctx)} />)
      expect(screen.getByTestId('autor-bolha')).toHaveTextContent(texto)
      unmount()
    }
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
  const autorDa = (m: MensagemVista) =>
    within(document.querySelector<HTMLElement>(`[data-mensagem-id="${m.id}"]`)!).queryByTestId('autor-bolha')?.textContent ?? null

  it('nome e foto só na última de cada bloco do mesmo autor; troca de autor abre bloco novo', () => {
    const a1 = msg({ enviado_por: 'u2' })
    const a2 = msg({ enviado_por: 'u2' })
    const b1 = msg({ enviado_por: 'u1' })
    const auto1 = msg({ origem: 'automacao', enviado_por: null })
    const auto2 = msg({ origem: 'automacao', enviado_por: null })
    const cel = msg({ origem: 'celular', enviado_por: null })
    // Páginas: mais nova primeiro.
    h.paginas = [{ itens: [cel, auto2, auto1, b1, a2, a1], proximo: null }]
    renderHistorico()
    expect(autorDa(a1)).toBeNull()
    expect(autorDa(a2)).toBe('Bruna Lima ·')
    expect(autorDa(b1)).toBe('Ana Souza ·')
    expect(autorDa(auto1)).toBeNull()
    expect(autorDa(auto2)).toBe('Automação ·')
    expect(autorDa(cel)).toBe('Pelo celular ·')
    // Foto (ou ícone) só na última do bloco; as outras guardam o espaço.
    const coluna = (m: MensagemVista) => document.querySelector(`[data-mensagem-id="${m.id}"] [data-testid="coluna-avatar"]`)
    expect(coluna(a1)).toBeNull()
    expect(coluna(a2)).not.toBeNull()
    expect(coluna(auto2)!.querySelector('[data-autor="automacao"]')).not.toBeNull()
    // A troca de autor do mesmo lado também leva o rabinho (primeira do grupo).
    expect(document.querySelector(`[data-mensagem-id="${b1.id}"]`)).toHaveClass('mt-2')
    expect(document.querySelector(`[data-mensagem-id="${a2.id}"]`)).toHaveClass('mt-0.5')
  })

  it('assinada no fim do bloco: só a assinatura, sem repetir o nome na hora', () => {
    const a1 = msg({ enviado_por: 'u2' })
    const a2 = msg({ enviado_por: 'u2', assinatura: 'Bruna' })
    h.paginas = [{ itens: [a2, a1], proximo: null }]
    renderHistorico()
    expect(autorDa(a1)).toBeNull()
    expect(autorDa(a2)).toBeNull()
    expect(screen.getAllByText(/Bruna/)).toHaveLength(1)
  })

  it('separador de não lidas antes da primeira não lida, que abre bloco novo', () => {
    const l1 = msg({ direcao: 'entrada', origem: 'lead', enviado_por: null })
    const l2 = msg({ direcao: 'entrada', origem: 'lead', enviado_por: null })
    const l3 = msg({ direcao: 'entrada', origem: 'lead', enviado_por: null })
    h.paginas = [{ itens: [l3, l2, l1], proximo: null }]
    comQuery(<Historico conversaId="cv" bloqueada={false} podeEnviar leadId="lead-1" nomeLead="Maria" euId="u1" naoLidas={2} />)
    const sep = screen.getByRole('separator', { name: '2 mensagens não lidas' })
    expect(sep.nextElementSibling).toHaveAttribute('data-mensagem-id', l2.id)
    expect(document.querySelector(`[data-mensagem-id="${l2.id}"]`)).toHaveClass('mt-2')
  })

  it('membros ainda carregando: ninguém aparece como "Ex-atendente"', () => {
    h.membros = new Map()
    const a1 = msg({ enviado_por: 'u2' })
    h.paginas = [{ itens: [a1], proximo: null }]
    renderHistorico()
    expect(autorDa(a1)).toBeNull()
  })
})
