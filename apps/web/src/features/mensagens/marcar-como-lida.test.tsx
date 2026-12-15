import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  mutate: vi.fn(),
  mencionadas: new Set<string>(),
  otimista: vi.fn(),
  confirmar: vi.fn(),
}))

vi.mock('./hooks-conversas', () => ({ useMarcarLida: () => ({ mutate: h.mutate }) }))
const mencoes = { otimista: h.otimista, confirmar: h.confirmar }
vi.mock('../notas/hooks', () => ({
  useConversasComMencao: () => h.mencionadas,
  useAoMarcarMencoesLidas: () => mencoes,
}))

import { useMarcarComoLida } from './marcar-como-lida'

type Opcoes = { onSuccess?: () => void; onError?: () => void; onSettled?: () => void }

/** POST que falha na hora. */
function falhar() {
  h.mutate.mockImplementation((_id: string, o: Opcoes) => {
    o.onError?.()
    o.onSettled?.()
  })
}

beforeEach(() => {
  h.mutate.mockReset()
  h.mencionadas = new Set()
})

describe('useMarcarComoLida', () => {
  it('com o POST falhando, recargas em ordens diferentes não repetem o POST', () => {
    falhar()
    h.mencionadas = new Set(['cv1'])
    const r = renderHook(({ n }) => useMarcarComoLida('cv1', n), { initialProps: { n: 3 as number | undefined } })
    expect(h.mutate).toHaveBeenCalledTimes(1)

    // A conversa volta antes do sino: não lidas 3, menção ainda fora.
    h.mencionadas = new Set()
    r.rerender({ n: 3 })
    // O sino volta depois: menção de novo.
    h.mencionadas = new Set(['cv1'])
    r.rerender({ n: 3 })
    // Ordem trocada e conversa zerada por outra aba.
    r.rerender({ n: 0 })
    r.rerender({ n: 3 })
    expect(h.mutate).toHaveBeenCalledTimes(1)
  })

  it('depois da falha, mensagem nova (mais não lidas) tenta de novo', () => {
    falhar()
    const r = renderHook(({ n }) => useMarcarComoLida('cv1', n), { initialProps: { n: 2 as number | undefined } })
    expect(h.mutate).toHaveBeenCalledTimes(1)
    r.rerender({ n: 3 })
    expect(h.mutate).toHaveBeenCalledTimes(2)
  })

  it('a falha numa conversa não bloqueia outra', () => {
    falhar()
    const r = renderHook(({ id }) => useMarcarComoLida(id, 2), { initialProps: { id: 'cv1' } })
    r.rerender({ id: 'cv2' })
    expect(h.mutate).toHaveBeenCalledTimes(2)
    expect(h.mutate.mock.calls.map((c) => c[0])).toEqual(['cv1', 'cv2'])
  })

  it('sem não lidas nem menção, não chama; espera a contagem', () => {
    renderHook(() => useMarcarComoLida('cv1', undefined))
    renderHook(() => useMarcarComoLida('cv1', 0))
    expect(h.mutate).not.toHaveBeenCalled()
  })
})
