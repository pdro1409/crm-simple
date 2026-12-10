import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mensagem, MensagemReacao } from '@/lib/tipos'
import type { CacheMensagens } from './reconciliar-mensagens'

// Banco falso: o que cada tabela devolve na próxima consulta.
const h = vi.hoisted(() => ({ tabelas: {} as Record<string, unknown[]>, post: vi.fn() }))

vi.mock('@/lib/supabase', () => {
  const consulta = (tabela: string) => {
    const cadeia = {
      select: () => cadeia,
      eq: () => cadeia,
      or: () => cadeia,
      order: () => cadeia,
      limit: () => cadeia,
      abortSignal: async () => ({ data: [...(h.tabelas[tabela] ?? [])], error: null }),
    }
    return cadeia
  }
  const canal = { on: () => canal, subscribe: () => canal }
  return { supabase: { from: consulta, channel: () => canal, removeChannel: () => Promise.resolve('ok') } }
})
vi.mock('@/lib/api', () => ({
  api: { post: h.post },
  ApiError: class extends Error {},
  avisarErro: vi.fn(),
  mensagemDeErro: (e: unknown) => String(e),
}))

import { enviarMensagem, useMensagens } from './hooks-mensagens'
import { useReacoes } from './hooks-reacoes'

const msg = (id: string, criado_em: string): Mensagem => ({
  id,
  conta_id: 'ct',
  conversa_id: 'cv',
  direcao: 'entrada',
  origem: 'lead',
  tipo: 'texto',
  texto: id,
  midia_path: null,
  midia_mime: null,
  midia_nome: null,
  status: 'recebida',
  externo_id: `x-${id}`,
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
})

const reacao = (id: string, emoji: string): MensagemReacao => ({
  id,
  conta_id: 'ct',
  mensagem_id: 'm1',
  conversa_id: 'cv',
  autor: 'lead',
  usuario_id: null,
  emoji,
  criado_em: '2026-12-08T10:00:00Z',
  atualizado_em: '2026-12-08T10:00:00Z',
})

function cliente() {
  // gcTime padrão (5 min): o cache sobrevive entre sair e voltar para a conversa.
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
}

function abrir<T>(qc: QueryClient, hook: () => T) {
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  return renderHook(hook, { wrapper })
}

const textos = (qc: QueryClient) =>
  qc.getQueryData<CacheMensagens>(['mensagens', 'cv'])!.pages.flatMap((p) => p.itens).map((m) => m.texto)

beforeEach(() => {
  h.tabelas = {}
  h.post.mockReset()
})

describe('voltar para uma conversa com o cache ainda vivo', () => {
  it('mensagens recebidas com a conversa fechada aparecem ao voltar', async () => {
    const qc = cliente()
    h.tabelas.mensagens = [msg('m1', '2026-12-08T10:00:00Z')]
    const primeira = abrir(qc, () => useMensagens('cv'))
    await waitFor(() => expect(primeira.result.current.isSuccess).toBe(true))
    primeira.unmount()

    // Chegou mensagem com a conversa fechada (sem Realtime assinado).
    h.tabelas.mensagens = [msg('m2', '2026-12-08T10:05:00Z'), msg('m1', '2026-12-08T10:00:00Z')]
    const volta = abrir(qc, () => useMensagens('cv'))
    await waitFor(() => expect(textos(qc)).toEqual(['m2', 'm1']))
    expect(volta.result.current.isSuccess).toBe(true)
  })

  it('a busca ao voltar mantém a bolha otimista que ainda espera a API', async () => {
    const qc = cliente()
    h.tabelas.mensagens = [msg('m1', '2026-12-08T10:00:00Z')]
    const primeira = abrir(qc, () => useMensagens('cv'))
    await waitFor(() => expect(primeira.result.current.isSuccess).toBe(true))
    primeira.unmount()

    h.post.mockReturnValue(new Promise(() => {})) // a API não responde ainda
    act(() => enviarMensagem(qc, 'cv', { tipo: 'texto', texto: 'saindo' }))
    h.tabelas.mensagens = [msg('m2', '2026-12-08T10:05:00Z'), msg('m1', '2026-12-08T10:00:00Z')]
    abrir(qc, () => useMensagens('cv'))
    await waitFor(() => expect(textos(qc)).toEqual(['saindo', 'm2', 'm1']))
  })

  it('reações feitas com a conversa fechada aparecem ao voltar', async () => {
    const qc = cliente()
    h.tabelas.mensagem_reacoes = [reacao('r1', '👍')]
    const primeira = abrir(qc, () => useReacoes('cv'))
    await waitFor(() => expect(primeira.result.current.get('m1')?.lead?.emoji).toBe('👍'))
    primeira.unmount()

    h.tabelas.mensagem_reacoes = [reacao('r1', '❤️')]
    const volta = abrir(qc, () => useReacoes('cv'))
    await waitFor(() => expect(volta.result.current.get('m1')?.lead?.emoji).toBe('❤️'))
  })
})
