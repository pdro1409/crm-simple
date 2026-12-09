import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mensagem } from '@/lib/tipos'
import type { CacheMensagens } from './reconciliar-mensagens'

type Assinatura = { filtro: Record<string, unknown>; handler: (p: unknown) => void }

const h = vi.hoisted(() => ({ assinaturas: [] as Assinatura[], post: vi.fn() }))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    channel: () => {
      const canal = {
        on: (_t: string, filtro: Record<string, unknown>, handler: (p: unknown) => void) => {
          h.assinaturas.push({ filtro, handler })
          return canal
        },
        subscribe: () => canal,
      }
      return canal
    },
    removeChannel: () => Promise.resolve('ok'),
  },
}))

vi.mock('@/lib/api', () => ({
  api: { post: h.post },
  mensagemDeErro: (e: unknown) => String(e),
}))

import { useEnviarMensagem, useMensagensTempoReal } from './hooks-mensagens'

const linha = (over: Partial<Mensagem>): Mensagem => ({
  id: 'r1',
  conta_id: 'ct',
  conversa_id: 'cv',
  direcao: 'saida',
  origem: 'crm',
  tipo: 'texto',
  texto: 'oi',
  midia_path: null,
  midia_mime: null,
  midia_nome: null,
  status: 'pendente',
  externo_id: null,
  enviado_por: 'u1',
  erro: null,
  assinatura: null,
  responde_a_id: null,
  citacao_externo_id: null,
  citacao_previa: null,
  criado_em: '2026-12-08T10:00:00+00:00',
  tentado_em: '2026-12-08T10:00:00+00:00',
  ...over,
})

function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  qc.setQueryData<CacheMensagens>(['mensagens', 'cv'], { pages: [{ itens: [], proximo: null }], pageParams: [null] })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  const r = renderHook(
    () => {
      useMensagensTempoReal('cv')
      return useEnviarMensagem('cv')
    },
    { wrapper },
  )
  const ids = () => qc.getQueryData<CacheMensagens>(['mensagens', 'cv'])!.pages.flatMap((p) => p.itens).map((m) => m.id)
  const emitir = (evento: string, p: Record<string, unknown>) => {
    for (const a of h.assinaturas) if (a.filtro.event === evento) a.handler({ eventType: evento, ...p })
  }
  return { qc, r, ids, emitir }
}

beforeEach(() => {
  h.assinaturas = []
  h.post.mockReset()
})

describe('useMensagensTempoReal', () => {
  it('assina DELETE sem filtro, separado de INSERT/UPDATE filtrados', () => {
    montar()
    const del = h.assinaturas.filter((a) => a.filtro.event === 'DELETE')
    expect(del).toHaveLength(1)
    expect(del[0]!.filtro.filter).toBeUndefined()
    expect(h.assinaturas.filter((a) => a.filtro.filter === 'conversa_id=eq.cv').map((a) => a.filtro.event)).toEqual([
      'INSERT',
      'UPDATE',
    ])
  })

  it('eco "pelo celular" some quando chega o DELETE; DELETE de outra conversa é ignorado', () => {
    const { ids, emitir } = montar()
    act(() => emitir('INSERT', { new: linha({ id: 'eco', origem: 'celular' }) }))
    expect(ids()).toEqual(['eco'])
    act(() => emitir('DELETE', { old: { id: 'de-outra-conversa' } }))
    expect(ids()).toEqual(['eco'])
    act(() => emitir('DELETE', { old: { id: 'eco' } }))
    expect(ids()).toEqual([])
  })
})

describe('useEnviarMensagem', () => {
  it('troca a bolha pela linha devolvida pela API; o INSERT depois não duplica', async () => {
    let responder: (v: unknown) => void = () => {}
    h.post.mockReturnValue(new Promise((r) => (responder = r)))
    const { qc, r, ids, emitir } = montar()
    act(() => r.result.current.enviar({ tipo: 'texto', texto: 'oi' }))
    expect(ids()[0]).toMatch(/^tmp-/)
    await act(async () => responder(linha({ status: 'enviada', externo_id: 'ext' })))
    expect(ids()).toEqual(['r1'])
    act(() => emitir('INSERT', { new: linha({}) }))
    expect(ids()).toEqual(['r1'])
    const m = qc.getQueryData<CacheMensagens>(['mensagens', 'cv'])!.pages[0]!.itens[0]!
    expect(m).toMatchObject({ status: 'enviada', externo_id: 'ext', local: undefined })
  })

  it('INSERT antes da resposta: a bolha casa com a linha e a resposta só atualiza', async () => {
    let responder: (v: unknown) => void = () => {}
    h.post.mockReturnValue(new Promise((r) => (responder = r)))
    const { qc, r, ids, emitir } = montar()
    act(() => r.result.current.enviar({ tipo: 'texto', texto: 'oi' }))
    act(() => emitir('INSERT', { new: linha({}) }))
    expect(ids()).toEqual(['r1'])
    await act(async () => responder(linha({ status: 'falhou', erro: 'Sem WhatsApp' })))
    expect(ids()).toEqual(['r1'])
    expect(qc.getQueryData<CacheMensagens>(['mensagens', 'cv'])!.pages[0]!.itens[0]).toMatchObject({
      status: 'falhou',
      erro: 'Sem WhatsApp',
    })
  })
})
