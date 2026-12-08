import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { escolherMimeAudio, extensaoAudio, useGravadorAudio } from './gravador'

class FakeRecorder {
  static suportados = new Set(['audio/webm;codecs=opus'])
  static isTypeSupported(m: string) {
    return FakeRecorder.suportados.has(m)
  }
  static ultimo: FakeRecorder | null = null
  state: 'inactive' | 'recording' = 'inactive'
  mimeType: string
  ondataavailable: ((e: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  constructor(_s: unknown, opcoes?: { mimeType?: string }) {
    this.mimeType = opcoes?.mimeType ?? ''
    FakeRecorder.ultimo = this
  }
  start() {
    this.state = 'recording'
  }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['abc'], { type: this.mimeType }) })
    this.onstop?.()
  }
}

const trilha = { stop: vi.fn() }

beforeEach(() => {
  FakeRecorder.suportados = new Set(['audio/webm;codecs=opus'])
  trilha.stop.mockClear()
  vi.stubGlobal('MediaRecorder', FakeRecorder)
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [trilha] }) },
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('escolherMimeAudio', () => {
  it('prefere webm/opus', () => {
    expect(escolherMimeAudio(FakeRecorder)).toBe('audio/webm;codecs=opus')
  })
  it('cai para mp4 (Safari)', () => {
    FakeRecorder.suportados = new Set(['audio/mp4'])
    expect(escolherMimeAudio(FakeRecorder)).toBe('audio/mp4')
  })
  it('sem suporte usa o padrão do navegador', () => {
    FakeRecorder.suportados = new Set()
    expect(escolherMimeAudio(FakeRecorder)).toBe('')
    expect(escolherMimeAudio(undefined)).toBe('')
  })
  it('extensão', () => {
    expect(extensaoAudio('audio/mp4')).toBe('m4a')
    expect(extensaoAudio('audio/webm;codecs=opus')).toBe('webm')
  })
})

describe('useGravadorAudio', () => {
  it('grava, conta o tempo e entrega um arquivo', async () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useGravadorAudio())

    await act(async () => {
      await result.current.iniciar()
    })
    expect(result.current.estado).toBe('gravando')
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({ audio: true })

    act(() => {
      vi.advanceTimersByTime(2100)
    })
    expect(result.current.segundos).toBe(2)

    let arquivo: File | null = null
    await act(async () => {
      arquivo = await result.current.finalizar()
    })
    expect(arquivo).toBeInstanceOf(File)
    expect(arquivo!.type).toBe('audio/webm;codecs=opus')
    expect(arquivo!.name).toMatch(/\.webm$/)
    expect(trilha.stop).toHaveBeenCalled()
    expect(result.current.estado).toBe('ocioso')
  })

  it('cancelar descarta e libera o microfone', async () => {
    const { result } = renderHook(() => useGravadorAudio())
    await act(async () => {
      await result.current.iniciar()
    })
    act(() => result.current.cancelar())
    expect(result.current.estado).toBe('ocioso')
    expect(trilha.stop).toHaveBeenCalled()
  })

  it('permissão negada vira mensagem clara', async () => {
    vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValueOnce(
      new DOMException('Permission denied', 'NotAllowedError'),
    )
    const { result } = renderHook(() => useGravadorAudio())
    let ok = true
    await act(async () => {
      ok = await result.current.iniciar()
    })
    expect(ok).toBe(false)
    expect(result.current.estado).toBe('ocioso')
    expect(result.current.erro).toMatch(/Permissão do microfone negada/)
  })

  it('navegador sem MediaRecorder', async () => {
    vi.stubGlobal('MediaRecorder', undefined)
    const { result } = renderHook(() => useGravadorAudio())
    await act(async () => {
      await result.current.iniciar()
    })
    expect(result.current.erro).toBe('Este navegador não grava áudio.')
  })

  it('desmontou durante o pedido do microfone: solta as faixas e não grava', async () => {
    let liberarMicrofone: (s: unknown) => void = () => {}
    vi.mocked(navigator.mediaDevices.getUserMedia).mockReturnValueOnce(
      new Promise<MediaStream>((r) => (liberarMicrofone = (v) => r(v as MediaStream))),
    )
    FakeRecorder.ultimo = null
    const { result, unmount } = renderHook(() => useGravadorAudio())
    let pedido: Promise<boolean> = Promise.resolve(true)
    act(() => {
      pedido = result.current.iniciar()
    })
    unmount()
    liberarMicrofone({ getTracks: () => [trilha] })
    expect(await pedido).toBe(false)
    expect(trilha.stop).toHaveBeenCalled()
    expect(FakeRecorder.ultimo).toBeNull()
  })

  it('clique duplo em enviar: a mesma promise enquanto finaliza, um só stop', async () => {
    const { result } = renderHook(() => useGravadorAudio())
    await act(async () => {
      await result.current.iniciar()
    })
    const r = FakeRecorder.ultimo!
    const stopOriginal = r.stop.bind(r)
    let terminar: () => void = () => {}
    const stop = vi.fn(() => {
      terminar = stopOriginal
    })
    r.stop = stop
    let p1: Promise<File | null> = Promise.resolve(null)
    let p2: Promise<File | null> = Promise.resolve(null)
    act(() => {
      p1 = result.current.finalizar()
      p2 = result.current.finalizar()
    })
    expect(p2).toBe(p1)
    expect(stop).toHaveBeenCalledTimes(1)
    let arquivo: File | null = null
    await act(async () => {
      terminar()
      arquivo = await p1
    })
    expect(arquivo).toBeInstanceOf(File)
    // Depois de finalizar, uma nova chamada não reaproveita a promise antiga.
    expect(result.current.finalizar()).not.toBe(p1)
  })
})
