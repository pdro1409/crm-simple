import type { ReactNode } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { MensagemVista } from './reconciliar-mensagens'

const h = vi.hoisted(() => ({
  paginas: [] as { itens: unknown[]; proximo: unknown }[],
  notas: [] as unknown[],
  enviarNota: vi.fn(),
  enviar: vi.fn(),
  modoNota: [] as boolean[],
  avisarErro: vi.fn(),
}))

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }))
vi.mock('@/lib/api', () => ({
  api: { post: vi.fn() },
  ApiError: class extends Error {},
  avisarErro: h.avisarErro,
  mensagemDeErro: (e: unknown) => String(e),
}))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('@/lib/online', () => ({ useRede: () => ({ online: true }) }))
vi.mock('../config/hooks', () => ({
  useMapaMembros: () =>
    new Map([
      ['u1', { usuario_id: 'u1', nome: 'Ana Souza', foto_path: null }],
      ['u2', { usuario_id: 'u2', nome: 'Bruna Lima', foto_path: null }],
      ['u3', { usuario_id: 'u3', nome: 'Carlos Dias', foto_path: null }],
    ]),
}))
vi.mock('../perfil/hooks', () => ({ useAssinar: () => ({ estado: 'pronto', ligado: false, nome: null }) }))
vi.mock('../agendadas/hooks', () => ({ useCriarAgendada: () => ({ mutateAsync: vi.fn() }) }))
vi.mock('../notas/hooks', () => ({
  useNotas: () => ({ data: h.notas }),
  useNotasTempoReal: () => {},
  useEnviarNota: () => ({ mutateAsync: h.enviarNota }),
  useMencionaveis: (_c: string, _eu: string, ativo: boolean) => {
    h.modoNota.push(ativo)
    return [
      { usuario_id: 'u2', nome: 'Bruna Lima', foto_path: null },
      { usuario_id: 'u3', nome: 'Carlos Dias', foto_path: null },
    ]
  },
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
  useEnviarMensagem: () => ({ enviar: h.enviar }),
  useReenviar: () => ({ mutate: vi.fn() }),
}))

import { toast } from 'sonner'
import { Historico } from './Chat'

let seq = 0
const msg = (criado_em: string, extra: Partial<MensagemVista> = {}): MensagemVista => {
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
    criado_em,
    tentado_em: criado_em,
    ...extra,
  }
}
const nota = (id: string, criado_em: string, extra: object = {}) => ({
  id,
  conta_id: 'ct',
  conversa_id: 'cv',
  autor_id: 'u1',
  texto: `nota ${id}`,
  mencoes: [],
  criado_em,
  ...extra,
})

function montar(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>{ui}</TooltipProvider>
    </QueryClientProvider>,
  )
}
const historico = () =>
  montar(<Historico conversaId="cv" bloqueada={false} podeEnviar leadId="lead-1" nomeLead="Maria Cliente" euId="u1" />)

beforeEach(() => {
  h.notas = []
  h.paginas = []
  h.modoNota = []
  h.enviarNota.mockReset()
  h.enviar.mockReset()
  vi.mocked(toast.warning).mockClear()
})

describe('notas internas no histórico', () => {
  it('intercala por horário e a nota quebra o bloco do autor (foto antes, rabinho depois)', () => {
    const a1 = msg('2026-12-08T10:00:00Z')
    const a2 = msg('2026-12-08T10:05:00Z')
    const a3 = msg('2026-12-08T10:06:00Z')
    h.paginas = [{ itens: [a3, a2, a1], proximo: null }]
    h.notas = [nota('n1', '2026-12-08T10:02:00Z')]
    historico()
    const ordem = [...document.querySelectorAll('[data-mensagem-id], [data-nota-id]')].map(
      (el) => el.getAttribute('data-mensagem-id') ?? `nota:${el.getAttribute('data-nota-id')}`,
    )
    expect(ordem).toEqual([a1.id, 'nota:n1', a2.id, a3.id])
    const coluna = (m: MensagemVista) => document.querySelector(`[data-mensagem-id="${m.id}"] [data-testid="coluna-avatar"]`)
    // a1 fecha o bloco antes da nota (foto); a2 abre outro (rabinho, espaço maior); a3 fecha.
    expect(coluna(a1)).not.toBeNull()
    expect(document.querySelector(`[data-mensagem-id="${a2.id}"]`)).toHaveClass('mt-2')
    expect(coluna(a2)).toBeNull()
    expect(coluna(a3)).not.toBeNull()
    expect(screen.getByRole('article', { name: 'Nota interna de Ana Souza' })).toBeInTheDocument()
  })

  it('nota num dia novo leva o separador de dia', () => {
    h.paginas = [{ itens: [msg('2026-12-07T12:00:00')], proximo: null }]
    h.notas = [nota('n1', '2026-12-08T12:00:00')]
    historico()
    const separadores = screen.getAllByRole('separator')
    expect(separadores).toHaveLength(2)
    expect(separadores[1]!.nextElementSibling).toHaveAttribute('data-nota-id', 'n1')
  })

  it('envia a nota com as menções; quem não vê a conversa vira aviso', async () => {
    h.paginas = [{ itens: [msg('2026-12-08T10:00:00Z')], proximo: null }]
    h.enviarNota.mockResolvedValue({ nota: nota('n9', '2026-12-08T10:10:00Z'), mencoesIgnoradas: ['u3'] })
    historico()
    await userEvent.click(screen.getByRole('button', { name: 'Nota interna' }))
    expect(h.modoNota.at(-1)).toBe(true)
    const campo = screen.getByLabelText('Texto da nota')
    await userEvent.type(campo, '@car{Enter}ligar amanhã{Enter}')
    expect(h.enviarNota).toHaveBeenCalledWith({ texto: '@Carlos Dias ligar amanhã', mencoes: ['u3'] })
    expect(h.enviar).not.toHaveBeenCalled()
    await waitFor(() => expect(toast.warning).toHaveBeenCalledWith('Carlos Dias não vê esta conversa e não foi avisado'))
  })

  it('sem mensagens.enviar: a caixa abre no modo nota, com o aviso, e envia a nota', async () => {
    h.paginas = [{ itens: [msg('2026-12-08T10:00:00Z')], proximo: null }]
    h.enviarNota.mockResolvedValue({ nota: nota('n9', '2026-12-08T10:10:00Z'), mencoesIgnoradas: [] })
    montar(<Historico conversaId="cv" bloqueada={false} podeEnviar={false} leadId="lead-1" nomeLead="Maria Cliente" euId="u1" />)
    expect(screen.queryByText('Seu cargo não permite responder.')).toBeNull()
    expect(screen.getByRole('note')).toHaveTextContent(
      'Seu cargo não envia mensagens ao cliente; você pode escrever notas internas.',
    )
    expect(screen.queryByRole('button', { name: 'Mensagem' })).toBeNull()
    expect(h.modoNota.at(-1)).toBe(true)
    await userEvent.type(screen.getByLabelText('Texto da nota'), 'retornar amanhã{Enter}')
    expect(h.enviarNota).toHaveBeenCalledWith({ texto: 'retornar amanhã', mencoes: [] })
    expect(h.enviar).not.toHaveBeenCalled()
  })

  it('erro ao enviar: aviso de erro e o texto volta', async () => {
    h.paginas = [{ itens: [msg('2026-12-08T10:00:00Z')], proximo: null }]
    const erro = new Error('Muitas requisições')
    h.enviarNota.mockRejectedValue(erro)
    historico()
    await userEvent.click(screen.getByRole('button', { name: 'Nota interna' }))
    await userEvent.type(screen.getByLabelText('Texto da nota'), 'oi{Enter}')
    await waitFor(() => expect(h.avisarErro).toHaveBeenCalledWith(erro))
    await waitFor(() => expect(screen.getByLabelText('Texto da nota')).toHaveValue('oi'))
  })
})
