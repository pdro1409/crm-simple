import type { ReactNode } from 'react'
import { render, renderHook, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { MensagemVista } from './reconciliar-mensagens'

// Voltar a uma conversa com o cache vivo: a contagem e as mensagens guardadas são de quando se saiu dela.
const h = vi.hoisted(() => ({
  conversa: null as unknown,
  consulta: {
    paginas: [] as { itens: unknown[]; proximo: unknown }[],
    isFetching: false,
    isFetchedAfterMount: true,
  },
}))

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }))
vi.mock('@/lib/api', () => ({
  api: { post: vi.fn() },
  ApiError: class extends Error {},
  avisarErro: vi.fn(),
  mensagemDeErro: (e: unknown) => String(e),
}))
vi.mock('@/lib/supabase', () => {
  const cadeia = {
    select: () => cadeia,
    eq: () => cadeia,
    maybeSingle: async () => ({ data: h.conversa, error: null }),
  }
  const canal = { on: () => canal, subscribe: () => canal }
  return { supabase: { from: () => cadeia, channel: () => canal, removeChannel: () => Promise.resolve('ok') } }
})
vi.mock('@/lib/online', () => ({ useRede: () => ({ online: true }) }))
vi.mock('../config/hooks', () => ({ useMapaMembros: () => new Map([['u1', { usuario_id: 'u1', nome: 'Ana', foto_path: null }]]) }))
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
    data: { pages: h.consulta.paginas, pageParams: [] },
    isPending: false,
    isError: false,
    isFetching: h.consulta.isFetching,
    isFetchedAfterMount: h.consulta.isFetchedAfterMount,
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
  }),
  useMensagensTempoReal: () => {},
  useEnviarMensagem: () => ({ enviar: vi.fn() }),
  useReenviar: () => ({ mutate: vi.fn() }),
}))

import { Historico } from './Chat'
import { naoLidasAtuais, useConversa } from './hooks-conversas'

let seq = 0
const entrada = (): MensagemVista => {
  seq += 1
  const criado_em = new Date(Date.UTC(2026, 11, 8, 10, seq)).toISOString()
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
    criado_em,
    tentado_em: criado_em,
  }
}

const cliente = () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })

beforeEach(() => {
  h.consulta = { paginas: [], isFetching: false, isFetchedAfterMount: true }
})

describe('voltar à conversa com cache', () => {
  it('a contagem de não lidas só vale depois da busca da abertura', async () => {
    const qc = cliente()
    // Cache de quando a conversa foi lida e fechada; no servidor chegaram 3 mensagens depois.
    qc.setQueryData(['conversa', 'cv'], { id: 'cv', nao_lidas: 0, lead_id: 'l1', lead: { id: 'l1' } })
    h.conversa = { id: 'cv', nao_lidas: 3, lead_id: 'l1', lead: { id: 'l1' } }
    const vistos: (number | undefined)[] = []
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    const { result } = renderHook(
      () => {
        const n = naoLidasAtuais(useConversa('cv'))
        vistos.push(n)
        return n
      },
      { wrapper },
    )
    await waitFor(() => expect(result.current).toBe(3))
    expect(vistos).not.toContain(0)
  })

  it('trocando de conversa com o cache fresco (menos de 30 s), busca de novo e devolve a contagem atual', async () => {
    const qc = cliente()
    qc.setQueryData(['conversa', 'outra'], { id: 'outra', nao_lidas: 0, lead_id: 'l2', lead: { id: 'l2' } })
    // Atualizada há pouco (envio recente): fresca para o staleTime padrão de 30 s.
    qc.setQueryData(['conversa', 'cv'], { id: 'cv', nao_lidas: 0, lead_id: 'l1', lead: { id: 'l1' } })
    h.conversa = { id: 'cv', nao_lidas: 1, lead_id: 'l1', lead: { id: 'l1' } }
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    const { result, rerender } = renderHook(({ id }: { id: string }) => naoLidasAtuais(useConversa(id)), {
      wrapper,
      initialProps: { id: 'outra' },
    })
    rerender({ id: 'cv' })
    await waitFor(() => expect(result.current).toBe(1))
  })

  it('o separador espera a contagem atual e as mensagens recarregadas, e fica na posição certa', () => {
    const velha = entrada()
    const qc = cliente()
    const ui = (naoLidas: number | undefined) => (
      <QueryClientProvider client={qc}>
        <TooltipProvider>
          <Historico conversaId="cv" bloqueada={false} podeEnviar leadId="l1" nomeLead="Maria" euId="u1" naoLidas={naoLidas} />
        </TooltipProvider>
      </QueryClientProvider>
    )
    const separador = () => screen.queryByRole('separator', { name: /não lida/ })

    // Abertura com cache: mensagens velhas, buscando de novo, contagem ainda não confirmada.
    h.consulta = { paginas: [{ itens: [velha], proximo: null }], isFetching: true, isFetchedAfterMount: false }
    const { rerender } = render(ui(undefined))
    expect(separador()).toBeNull()

    // Contagem atual chegou, mas as mensagens ainda são as do cache.
    rerender(ui(2))
    expect(separador()).toBeNull()

    // Mensagens recarregadas: duas novas depois da velha.
    const n1 = entrada()
    const n2 = entrada()
    h.consulta = { paginas: [{ itens: [n2, n1, velha], proximo: null }], isFetching: false, isFetchedAfterMount: true }
    rerender(ui(2))
    const sep = screen.getByRole('separator', { name: '2 mensagens não lidas' })
    // Depois do separador vem o cabeçalho do grupo que a primeira não lida abre.
    expect(sep.nextElementSibling).toHaveAttribute('data-grupo-de', n1.id)

    // A leitura zera a contagem: o separador continua onde estava.
    rerender(ui(0))
    expect(screen.getByRole('separator', { name: '2 mensagens não lidas' }).nextElementSibling).toHaveAttribute(
      'data-grupo-de',
      n1.id,
    )
  })
})
