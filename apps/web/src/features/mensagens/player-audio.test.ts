import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ALTURA_MIN,
  BARRAS,
  CHAVE_VELOCIDADE,
  aoComecarATocar,
  aoPararDeTocar,
  calcularPicos,
  carregarOnda,
  cacheOndas,
  picosPlaceholder,
  proximaVelocidade,
  rotuloVelocidade,
  velocidadeAudio,
} from './player-audio'

describe('calcularPicos', () => {
  it('tira o RMS de cada segmento e normaliza pelo maior', () => {
    // 4 segmentos de 100 amostras: amplitudes 0.5, 0.25, 1 (alternando o sinal) e 0.
    const amostras = new Float32Array(400)
    const amp = [0.5, 0.25, 1, 0]
    for (let i = 0; i < 400; i++) amostras[i] = amp[Math.floor(i / 100)]! * (i % 2 ? -1 : 1)
    const picos = calcularPicos(amostras, 4)
    expect(picos).toHaveLength(4)
    expect(picos[2]).toBeCloseTo(1)
    expect(picos[0]).toBeCloseTo(ALTURA_MIN + (1 - ALTURA_MIN) * 0.5)
    expect(picos[1]).toBeCloseTo(ALTURA_MIN + (1 - ALTURA_MIN) * 0.25)
    expect(picos[3]).toBeCloseTo(ALTURA_MIN)
  })

  it('silêncio vira barras mínimas, sem dividir por zero', () => {
    expect(calcularPicos(new Float32Array(1000), 10)).toEqual(Array(10).fill(ALTURA_MIN))
  })

  it('funciona com menos amostras que barras e usa 44 barras por padrão', () => {
    expect(calcularPicos(new Float32Array([0.2, 0.4]), 5)).toHaveLength(5)
    expect(calcularPicos(new Float32Array(10_000).fill(0.1))).toHaveLength(BARRAS)
  })
})

describe('picosPlaceholder', () => {
  it('é determinístico pelo id', () => {
    expect(picosPlaceholder('msg-1')).toEqual(picosPlaceholder('msg-1'))
    expect(picosPlaceholder('msg-1')).not.toEqual(picosPlaceholder('msg-2'))
  })

  it('tem a quantidade de barras pedida e alturas em [ALTURA_MIN, 1]', () => {
    const p = picosPlaceholder('abc', 30)
    expect(p).toHaveLength(30)
    for (const v of p) {
      expect(v).toBeGreaterThanOrEqual(ALTURA_MIN)
      expect(v).toBeLessThanOrEqual(1)
    }
  })
})

describe('carregarOnda', () => {
  it('sem Web Audio no ambiente, não baixa e guarda a falha no cache', async () => {
    const busca = vi.spyOn(globalThis, 'fetch')
    const r = await carregarOnda('sem-web-audio', 'https://storage.test/a.ogg')
    expect(r).toEqual({ picos: null, duracao: null })
    expect(cacheOndas.get('sem-web-audio')).toEqual(r)
    expect(busca).not.toHaveBeenCalled()
    busca.mockRestore()
  })

  it('com Web Audio, baixa, decodifica e calcula os picos uma vez só (cache por id)', async () => {
    const canal = new Float32Array(880).fill(0.3)
    const decode = vi.fn(async () => ({ numberOfChannels: 1, length: 880, duration: 12, getChannelData: () => canal }))
    class Ctx {
      decodeAudioData = decode
      close = async () => {}
    }
    vi.stubGlobal('AudioContext', Ctx)
    const busca = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new ArrayBuffer(8)))
    const [a, b] = await Promise.all([
      carregarOnda('com-web-audio', 'https://storage.test/b.ogg'),
      carregarOnda('com-web-audio', 'https://storage.test/b.ogg'),
    ])
    expect(a).toBe(b)
    expect(a.duracao).toBe(12)
    expect(a.picos).toHaveLength(BARRAS)
    expect(busca).toHaveBeenCalledTimes(1)
    await carregarOnda('com-web-audio', 'https://storage.test/outra-url.ogg')
    expect(busca).toHaveBeenCalledTimes(1)
    busca.mockRestore()
    vi.unstubAllGlobals()
  })

  it('formato não suportado (decode falha) cai no placeholder', async () => {
    class Ctx {
      decodeAudioData = async () => {
        throw new Error('EncodingError')
      }
    }
    vi.stubGlobal('AudioContext', Ctx)
    const busca = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new ArrayBuffer(8)))
    expect(await carregarOnda('ogg-safari', 'https://storage.test/c.ogg')).toEqual({ picos: null, duracao: null })
    busca.mockRestore()
    vi.unstubAllGlobals()
  })
})

describe('velocidade', () => {
  afterEach(() => {
    localStorage.clear()
    velocidadeAudio.reiniciar()
  })

  it('cicla 1× → 1,5× → 2× → 1×', () => {
    expect(proximaVelocidade(1)).toBe(1.5)
    expect(proximaVelocidade(1.5)).toBe(2)
    expect(proximaVelocidade(2)).toBe(1)
    expect([1, 1.5, 2].map(rotuloVelocidade)).toEqual(['1×', '1,5×', '2×'])
  })

  it('salva no localStorage e lê de volta; valor inválido vira 1×', () => {
    velocidadeAudio.set(2)
    expect(localStorage.getItem(CHAVE_VELOCIDADE)).toBe('2')
    velocidadeAudio.reiniciar()
    expect(velocidadeAudio.get()).toBe(2)
    localStorage.setItem(CHAVE_VELOCIDADE, '7')
    velocidadeAudio.reiniciar()
    expect(velocidadeAudio.get()).toBe(1)
  })
})

describe('só um toca por vez', () => {
  it('ao começar um, pausa o que estava tocando', () => {
    const a = { pause: vi.fn() } as unknown as HTMLMediaElement
    const b = { pause: vi.fn() } as unknown as HTMLMediaElement
    aoComecarATocar(a)
    aoComecarATocar(b)
    expect(a.pause).toHaveBeenCalledTimes(1)
    expect(b.pause).not.toHaveBeenCalled()
    aoPararDeTocar(b)
    aoComecarATocar(a)
    expect(b.pause).not.toHaveBeenCalled()
    aoPararDeTocar(a)
  })
})
