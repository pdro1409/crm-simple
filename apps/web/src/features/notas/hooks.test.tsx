import type { ReactNode } from 'react'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  canais: [] as { tabela: string; f: (p: unknown) => void; o: { filtro?: string; ativo?: boolean; eventos?: string[] } }[],
  // Banco falso de notas: guarda as chamadas da cadeia e devolve as linhas na ordem pedida.
  chamadas: [] as unknown[][],
  linhas: [] as unknown[],
}))
vi.mock('@/lib/realtime', () => ({
  useRealtime: (tabela: string, f: (p: unknown) => void, o: { filtro?: string; ativo?: boolean; eventos?: string[] }) => {
    h.canais.push({ tabela, f, o })
  },
}))
vi.mock('@/lib/supabase', () => {
  const cadeia = {
    select: (...a: unknown[]) => (h.chamadas.push(['select', ...a]), cadeia),
    eq: (...a: unknown[]) => (h.chamadas.push(['eq', ...a]), cadeia),
    order: (...a: unknown[]) => (h.chamadas.push(['order', ...a]), cadeia),
    limit: (...a: unknown[]) => (h.chamadas.push(['limit', ...a]), cadeia),
    abortSignal: async () => ({ data: [...h.linhas], error: null }),
  }
  return { supabase: { from: () => cadeia } }
})
vi.mock('../alertas/som', () => ({ prepararSom: vi.fn(), tocarPlim: vi.fn() }))
vi.mock('../config/hooks', () => ({ useMapaMembros: () => new Map() }))

import {
  juntarNota,
  LIMITE_NOTAS,
  useConversasComMencao,
  useMencoesTempoReal,
  useNotas,
  useNotasTempoReal,
} from './hooks'
import type { NotaInterna } from './tipos'

function ambiente() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  return { qc, wrapper }
}

const ultimo = (tabela: string) => [...h.canais].reverse().find((c) => c.tabela === tabela)!
const insert = (n: object) => ({ eventType: 'INSERT', new: n })

const nota = (id: string, criado_em: string): NotaInterna => ({
  id,
  conta_id: 'ct',
  conversa_id: 'cv',
  autor_id: 'u2',
  texto: id,
  mencoes: [],
  criado_em,
})

beforeEach(() => {
  h.canais = []
  h.chamadas = []
  h.linhas = []
})

describe('notas no cache', () => {
  it('juntarNota não repete e mantém a ordem', () => {
    const a = nota('a', '2026-12-08T10:00:00Z')
    const b = nota('b', '2026-12-08T09:00:00Z')
    expect(juntarNota([a], a)).toEqual([a])
    expect(juntarNota([a], b).map((n) => n.id)).toEqual(['b', 'a'])
  })

  it('INSERT do Realtime (filtrado pela conversa) entra no cache', () => {
    const { qc, wrapper } = ambiente()
    qc.setQueryData(['notas', 'cv'], [])
    renderHook(() => useNotasTempoReal('cv'), { wrapper })
    const canal = ultimo('notas_internas')
    expect(canal.o.filtro).toBe('conversa_id=eq.cv')
    act(() => canal.f(insert(nota('n1', '2026-12-08T10:00:00Z'))))
    expect(qc.getQueryData<NotaInterna[]>(['notas', 'cv'])!.map((n) => n.id)).toEqual(['n1'])
  })
})

describe('useNotas', () => {
  it('busca as mais recentes (desc + limite) e devolve em ordem cronológica', async () => {
    // O banco devolve na ordem pedida: da mais nova para a mais antiga.
    h.linhas = [nota('n3', '2026-12-08T12:00:00Z'), nota('n2', '2026-12-08T11:00:00Z'), nota('n1', '2026-12-08T10:00:00Z')]
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useNotas('cv'), { wrapper })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data!.map((n) => n.id)).toEqual(['n1', 'n2', 'n3'])
    expect(h.chamadas).toContainEqual(['order', 'criado_em', { ascending: false }])
    expect(h.chamadas).toContainEqual(['limit', LIMITE_NOTAS])
  })
})

describe('useConversasComMencao', () => {
  it('conjunto das conversas com menção não lida', () => {
    const { qc, wrapper } = ambiente()
    qc.setQueryData(['mencoes', 'nao-lidas'], [
      { nota_id: 'n1', conversa_id: 'cv1' },
      { nota_id: 'n2', conversa_id: 'cv1' },
      { nota_id: 'n3', conversa_id: 'cv2' },
    ])
    const { result } = renderHook(() => useConversasComMencao(), { wrapper })
    expect([...result.current]).toEqual(['cv1', 'cv2'])
  })
})

describe('useMencoesTempoReal', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('assina só as do usuário; INSERT de outra conversa toca o plim (no máximo um a cada 3 s) e atualiza o sino', () => {
    const { qc, wrapper } = ambiente()
    const invalidar = vi.spyOn(qc, 'invalidateQueries')
    const tocar = vi.fn()
    renderHook(() => useMencoesTempoReal({ usuarioId: 'u1', som: true, conversaAberta: 'cv1', tocar }), { wrapper })
    const canal = ultimo('nota_mencoes')
    expect(canal.o.filtro).toBe('usuario_id=eq.u1')
    canal.f(insert({ usuario_id: 'u1', conversa_id: 'cv2' }))
    canal.f(insert({ usuario_id: 'u1', conversa_id: 'cv3' }))
    expect(tocar).toHaveBeenCalledTimes(1)
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ['mencoes'] })
    vi.advanceTimersByTime(3000)
    canal.f(insert({ usuario_id: 'u1', conversa_id: 'cv2' }))
    expect(tocar).toHaveBeenCalledTimes(2)
  })

  it('conversa aberta com a aba visível, UPDATE (lida) ou som desligado: não toca', () => {
    const { wrapper } = ambiente()
    const tocar = vi.fn()
    const { rerender } = renderHook(({ som }) => useMencoesTempoReal({ usuarioId: 'u1', som, conversaAberta: 'cv1', tocar }), {
      wrapper,
      initialProps: { som: true },
    })
    ultimo('nota_mencoes').f(insert({ usuario_id: 'u1', conversa_id: 'cv1' }))
    ultimo('nota_mencoes').f({ eventType: 'UPDATE', new: { usuario_id: 'u1', conversa_id: 'cv2' } })
    rerender({ som: false })
    ultimo('nota_mencoes').f(insert({ usuario_id: 'u1', conversa_id: 'cv2' }))
    expect(tocar).not.toHaveBeenCalled()
  })

  it('conversa aberta com a aba oculta: toca', () => {
    const { wrapper } = ambiente()
    const tocar = vi.fn()
    const oculta = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    renderHook(() => useMencoesTempoReal({ usuarioId: 'u1', som: true, conversaAberta: 'cv1', tocar }), { wrapper })
    ultimo('nota_mencoes').f(insert({ usuario_id: 'u1', conversa_id: 'cv1' }))
    expect(tocar).toHaveBeenCalledTimes(1)
    oculta.mockRestore()
  })
})
