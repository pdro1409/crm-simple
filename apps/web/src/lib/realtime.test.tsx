import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Assinatura = { topico: string; filtro: Record<string, unknown>; handler: (p: unknown) => void }

const h = vi.hoisted(() => ({
  assinaturas: [] as Assinatura[],
  statusCb: [] as ((s: string) => void)[],
  removidos: 0,
}))

vi.mock('./supabase', () => ({
  supabase: {
    channel: (topico: string) => {
      const canal = {
        on: (_tipo: string, filtro: Record<string, unknown>, handler: (p: unknown) => void) => {
          h.assinaturas.push({ topico, filtro, handler })
          return canal
        },
        subscribe: (cb: (s: string) => void) => {
          h.statusCb.push(cb)
          return canal
        },
      }
      return canal
    },
    removeChannel: () => {
      h.removidos += 1
      return Promise.resolve('ok')
    },
  },
}))

import { monitorDeReconexao, useRealtime } from './realtime'

beforeEach(() => {
  h.assinaturas = []
  h.statusCb = []
  h.removidos = 0
})

describe('monitorDeReconexao', () => {
  it('só ressincroniza quando volta depois de cair', () => {
    const aoReconectar = vi.fn()
    const m = monitorDeReconexao(aoReconectar)
    m('SUBSCRIBED')
    expect(aoReconectar).not.toHaveBeenCalled()
    for (const queda of ['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED']) {
      m(queda)
      m('SUBSCRIBED')
    }
    expect(aoReconectar).toHaveBeenCalledTimes(3)
    m('SUBSCRIBED')
    expect(aoReconectar).toHaveBeenCalledTimes(3)
  })
})

describe('useRealtime', () => {
  it('assina um evento por binding, sem filtro quando não há filtro', () => {
    renderHook(() => useRealtime('mensagens', vi.fn(), { eventos: ['DELETE'] }))
    expect(h.assinaturas).toHaveLength(1)
    expect(h.assinaturas[0]!.filtro).toEqual({ event: 'DELETE', schema: 'public', table: 'mensagens' })
  })

  it('filtro vale para INSERT e UPDATE; tópico com sufixo aleatório', () => {
    renderHook(() => useRealtime('mensagens', vi.fn(), { filtro: 'conversa_id=eq.c1', eventos: ['INSERT', 'UPDATE'] }))
    renderHook(() => useRealtime('mensagens', vi.fn(), { filtro: 'conversa_id=eq.c1', eventos: ['INSERT', 'UPDATE'] }))
    expect(h.assinaturas.map((a) => a.filtro.event)).toEqual(['INSERT', 'UPDATE', 'INSERT', 'UPDATE'])
    expect(h.assinaturas.every((a) => a.filtro.filter === 'conversa_id=eq.c1')).toBe(true)
    expect(h.assinaturas[0]!.topico).not.toBe(h.assinaturas[2]!.topico)
  })

  it('chama aoReconectar quando o canal volta', () => {
    const aoReconectar = vi.fn()
    const { unmount } = renderHook(() => useRealtime('conexoes', vi.fn(), { aoReconectar }))
    const status = h.statusCb[0]!
    status('SUBSCRIBED')
    status('CHANNEL_ERROR')
    status('SUBSCRIBED')
    expect(aoReconectar).toHaveBeenCalledTimes(1)
    unmount()
    expect(h.removidos).toBe(1)
  })
})
