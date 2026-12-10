import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mensagem } from '@/lib/tipos'
import type { CacheMensagens } from './reconciliar-mensagens'

type Assinatura = { filtro: Record<string, unknown>; handler: (p: unknown) => void }

const h = vi.hoisted(() => {
  class ApiError extends Error {
    constructor(
      readonly status: number,
      readonly codigo: string,
      mensagem: string,
    ) {
      super(mensagem)
    }
  }
  return { assinaturas: [] as Assinatura[], post: vi.fn(), toastErro: vi.fn(), ApiError }
})

vi.mock('sonner', () => ({ toast: { error: h.toastErro } }))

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
  ApiError: h.ApiError,
  mensagemDeErro: (e: unknown) => (e instanceof Error ? e.message : String(e)),
}))

import { useEnviarMensagem, useMensagensTempoReal, useReenviar } from './hooks-mensagens'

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
  dados: null,
  apagada_em: null,
  editada_em: null,
  texto_anterior: null,
  transcricao: null,
  transcricao_status: null,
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
  h.toastErro.mockReset()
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

describe('URL local da figurinha otimista', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })
  function comUrls() {
    let n = 0
    const criar = vi.fn(() => `blob:fig-${++n}`)
    const revogar = vi.fn()
    vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: criar, revokeObjectURL: revogar }))
    return { criar, revogar }
  }
  const arquivo = () => new File([new Uint8Array([1, 2, 3])], 'fig.png', { type: 'image/png' })
  const itens = (qc: QueryClient) => qc.getQueryData<CacheMensagens>(['mensagens', 'cv'])!.pages.flatMap((p) => p.itens)

  it('é liberada quando a bolha temporária é trocada pela linha da API', async () => {
    const { revogar } = comUrls()
    let responder: (v: unknown) => void = () => {}
    h.post.mockReturnValue(new Promise((r) => (responder = r)))
    const { qc, r, ids } = montar()
    act(() => r.result.current.enviar({ tipo: 'figurinha', arquivo: arquivo() }))
    expect(itens(qc)[0]!.local?.urlLocal).toBe('blob:fig-1')
    expect(revogar).not.toHaveBeenCalled()
    await act(async () => responder(linha({ tipo: 'figurinha', texto: null, status: 'enviada', midia_path: 'ct/cv/f.webp' })))
    expect(ids()).toEqual(['r1'])
    expect(revogar).toHaveBeenCalledWith('blob:fig-1')
  })

  it('fica na falha; é liberada quando a bolha é descartada pelo "Tentar de novo"', async () => {
    const { revogar } = comUrls()
    h.post.mockRejectedValueOnce(new Error('sem rede')).mockReturnValue(new Promise(() => {}))
    const { qc, r } = montar()
    act(() => r.result.current.enviar({ tipo: 'figurinha', arquivo: arquivo() }))
    await act(async () => {})
    const falhou = itens(qc)[0]!
    expect(falhou).toMatchObject({ status: 'falhou', local: { urlLocal: 'blob:fig-1', erro: 'sem rede' } })
    expect(revogar).not.toHaveBeenCalled()
    act(() => falhou.local!.reenviar!())
    expect(revogar).toHaveBeenCalledWith('blob:fig-1')
    expect(itens(qc).map((m) => m.local?.urlLocal)).toEqual(['blob:fig-2'])
  })
})

describe('useReenviar', () => {
  function montarReenvio() {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    qc.setQueryData<CacheMensagens>(['mensagens', 'cv'], {
      pages: [{ itens: [linha({ origem: 'fora_horario', status: 'falhou', enviado_por: null })], proximo: null }],
      pageParams: [null],
    })
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    return { qc, r: renderHook(() => useReenviar('cv'), { wrapper }) }
  }

  it('resposta fora do horário expirada: toast com a mensagem da API e a bolha volta a falhou', async () => {
    h.post.mockRejectedValue(
      new h.ApiError(409, 'resposta_fora_horario_expirada', 'O atendimento já abriu. Responda pelo chat.'),
    )
    const { qc, r } = montarReenvio()
    await act(async () => {
      await r.result.current.mutateAsync('r1').catch(() => {})
    })
    expect(h.toastErro).toHaveBeenCalledWith('O atendimento já abriu. Responda pelo chat.')
    expect(qc.getQueryData<CacheMensagens>(['mensagens', 'cv'])!.pages[0]!.itens[0]).toMatchObject({ status: 'falhou' })
  })

  it('outros erros do reenvio ficam só na bolha', async () => {
    h.post.mockRejectedValue(new h.ApiError(409, 'status_invalido', 'Só é possível reenviar…'))
    const { r } = montarReenvio()
    await act(async () => {
      await r.result.current.mutateAsync('r1').catch(() => {})
    })
    expect(h.toastErro).not.toHaveBeenCalled()
  })
})
