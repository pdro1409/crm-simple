/**
 * Lógica do player de áudio das mensagens (sem React): forma de onda, velocidade e
 * a regra de "só um áudio toca por vez".
 */

/** Quantidade de barras da forma de onda. */
export const BARRAS = 44
/** Altura mínima de uma barra (fração), para o silêncio continuar visível. */
export const ALTURA_MIN = 0.12

// ---------------------------------------------------------------------------
// Forma de onda
// ---------------------------------------------------------------------------

/**
 * Picos RMS por segmento, normalizados para [ALTURA_MIN, 1].
 * Divide as amostras em `barras` segmentos, tira o RMS de cada um e escala pelo maior.
 */
export function calcularPicos(amostras: Float32Array, barras = BARRAS): number[] {
  if (barras <= 0) return []
  const rms: number[] = []
  const tamanho = amostras.length / barras
  for (let b = 0; b < barras; b++) {
    const inicio = Math.floor(b * tamanho)
    const fim = Math.max(inicio + 1, Math.floor((b + 1) * tamanho))
    let soma = 0
    let n = 0
    for (let i = inicio; i < fim && i < amostras.length; i++) {
      const v = amostras[i]!
      soma += v * v
      n++
    }
    rms.push(n ? Math.sqrt(soma / n) : 0)
  }
  const maior = Math.max(...rms)
  if (!(maior > 0)) return rms.map(() => ALTURA_MIN)
  return rms.map((v) => ALTURA_MIN + (1 - ALTURA_MIN) * (v / maior))
}

/** Hash 32 bits estável de uma string. */
function hash(texto: string): number {
  let h = 2166136261
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Barras-placeholder com alturas pseudoaleatórias, sempre as mesmas para o mesmo id. */
export function picosPlaceholder(semente: string, barras = BARRAS): number[] {
  let estado = hash(semente) || 1
  // mulberry32
  const aleatorio = () => {
    estado = (estado + 0x6d2b79f5) | 0
    let t = estado
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const brutos = Array.from({ length: barras }, aleatorio)
  // Suaviza um pouco para parecer fala, não ruído.
  return brutos.map((v, i) => {
    const media = (v * 2 + (brutos[i - 1] ?? v) + (brutos[i + 1] ?? v)) / 4
    return ALTURA_MIN + (1 - ALTURA_MIN) * (0.25 + 0.75 * media)
  })
}

export type OndaCalculada = {
  /** null: não deu para decodificar (CORS, formato não suportado); fica o placeholder. */
  picos: number[] | null
  /** Duração vinda do arquivo decodificado (o webm do MediaRecorder às vezes chega com duração infinita). */
  duracao: number | null
}

/** Cache em memória, por id da mensagem (a URL assinada muda ao renovar). */
export const cacheOndas = new Map<string, OndaCalculada>()
const emAndamento = new Map<string, Promise<OndaCalculada>>()

type ContextoAudio = { decodeAudioData(dados: ArrayBuffer): Promise<AudioBuffer>; close?: () => Promise<void> }

function criarContexto(): ContextoAudio | null {
  const w = globalThis as unknown as {
    AudioContext?: new () => ContextoAudio
    webkitAudioContext?: new () => ContextoAudio
  }
  const Ctor = w.AudioContext ?? w.webkitAudioContext
  return Ctor ? new Ctor() : null
}

/** Mistura os canais em um só (média). */
function mono(buffer: AudioBuffer): Float32Array {
  if (buffer.numberOfChannels <= 1) return buffer.getChannelData(0)
  const saida = new Float32Array(buffer.length)
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const canal = buffer.getChannelData(c)
    for (let i = 0; i < canal.length; i++) saida[i]! += canal[i]! / buffer.numberOfChannels
  }
  return saida
}

/**
 * Baixa o arquivo, decodifica e calcula os picos. Resultado (mesmo falha) fica no cache:
 * não tenta de novo o mesmo áudio. Sem Web Audio no ambiente, nem baixa.
 */
export function carregarOnda(chave: string, url: string): Promise<OndaCalculada> {
  const pronto = cacheOndas.get(chave)
  if (pronto) return Promise.resolve(pronto)
  const andando = emAndamento.get(chave)
  if (andando) return andando
  const promessa = (async (): Promise<OndaCalculada> => {
    const ctx = criarContexto()
    if (!ctx) return { picos: null, duracao: null }
    try {
      const resposta = await fetch(url)
      if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`)
      const buffer = await ctx.decodeAudioData(await resposta.arrayBuffer())
      return { picos: calcularPicos(mono(buffer)), duracao: buffer.duration }
    } catch {
      return { picos: null, duracao: null }
    } finally {
      void ctx.close?.().catch(() => {})
    }
  })().then((r) => {
    cacheOndas.set(chave, r)
    emAndamento.delete(chave)
    return r
  })
  emAndamento.set(chave, promessa)
  return promessa
}

// ---------------------------------------------------------------------------
// Velocidade (vale para todos os áudios, salva no localStorage)
// ---------------------------------------------------------------------------

export const VELOCIDADES = [1, 1.5, 2] as const
export type Velocidade = (typeof VELOCIDADES)[number]
export const CHAVE_VELOCIDADE = 'atendy:velocidade-audio'

export function proximaVelocidade(v: number): Velocidade {
  const i = VELOCIDADES.indexOf(v as Velocidade)
  return VELOCIDADES[(i + 1) % VELOCIDADES.length]!
}

export function rotuloVelocidade(v: number): string {
  return `${String(v).replace('.', ',')}×`
}

function lerVelocidade(): Velocidade {
  try {
    const v = Number(localStorage.getItem(CHAVE_VELOCIDADE))
    return VELOCIDADES.includes(v as Velocidade) ? (v as Velocidade) : 1
  } catch {
    return 1
  }
}

let velocidadeAtual: Velocidade | null = null
const ouvintesVelocidade = new Set<() => void>()

export const velocidadeAudio = {
  get(): Velocidade {
    velocidadeAtual ??= lerVelocidade()
    return velocidadeAtual
  },
  set(v: Velocidade) {
    velocidadeAtual = v
    try {
      localStorage.setItem(CHAVE_VELOCIDADE, String(v))
    } catch {
      // modo privado sem storage: vale só nesta aba
    }
    for (const f of ouvintesVelocidade) f()
  },
  assinar(f: () => void) {
    ouvintesVelocidade.add(f)
    return () => {
      ouvintesVelocidade.delete(f)
    }
  },
  /** Só para testes: esquece o valor lido. */
  reiniciar() {
    velocidadeAtual = null
  },
}

// ---------------------------------------------------------------------------
// Só um áudio toca por vez
// ---------------------------------------------------------------------------

let tocandoAgora: HTMLMediaElement | null = null

/** Chamar no evento `play`: pausa o áudio que estava tocando. */
export function aoComecarATocar(el: HTMLMediaElement) {
  if (tocandoAgora && tocandoAgora !== el) tocandoAgora.pause()
  tocandoAgora = el
}

/** Chamar no `pause`/`ended` e ao desmontar. */
export function aoPararDeTocar(el: HTMLMediaElement) {
  if (tocandoAgora === el) tocandoAgora = null
}
