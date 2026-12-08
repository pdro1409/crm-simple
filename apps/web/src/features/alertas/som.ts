/**
 * "Plim" de duas notas (~250 ms) sintetizado com a Web Audio API: sem arquivo de áudio.
 * Política de autoplay: o `AudioContext` só é criado (ou retomado) no primeiro clique ou tecla.
 * Antes disso, `tocarPlim` não faz nada e não lança erro.
 */
let contexto: AudioContext | null = null
let preparado = false

type CtorAudio = typeof AudioContext

function construtor(): CtorAudio | undefined {
  if (typeof window === 'undefined') return undefined
  return window.AudioContext ?? (window as unknown as { webkitAudioContext?: CtorAudio }).webkitAudioContext
}

function desbloquear() {
  try {
    const Ctor = construtor()
    if (!Ctor) return
    contexto ??= new Ctor()
    if (contexto.state === 'suspended') void contexto.resume().catch(() => {})
  } catch {
    // navegador sem Web Audio: segue sem som
  }
}

/** Liga os ouvintes de primeiro gesto (idempotente). */
export function prepararSom(): void {
  if (preparado || typeof window === 'undefined') return
  preparado = true
  const aoGesto = () => {
    desbloquear()
    if (contexto) {
      window.removeEventListener('pointerdown', aoGesto, true)
      window.removeEventListener('keydown', aoGesto, true)
    }
  }
  window.addEventListener('pointerdown', aoGesto, true)
  window.addEventListener('keydown', aoGesto, true)
}

/** Toca o plim. Devolve `false` se ainda não pode (sem gesto do usuário ou sem Web Audio). */
export function tocarPlim(): boolean {
  const ctx = contexto
  if (!ctx || ctx.state !== 'running') return false
  try {
    const inicio = ctx.currentTime + 0.01
    const notas: [freq: number, atraso: number, duracao: number][] = [
      [1046.5, 0, 0.14], // C6
      [1568, 0.1, 0.15], // G6
    ]
    for (const [freq, atraso, duracao] of notas) {
      const osc = ctx.createOscillator()
      const ganho = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      const t = inicio + atraso
      ganho.gain.setValueAtTime(0.0001, t)
      ganho.gain.exponentialRampToValueAtTime(0.12, t + 0.012)
      ganho.gain.exponentialRampToValueAtTime(0.0001, t + duracao)
      osc.connect(ganho).connect(ctx.destination)
      osc.start(t)
      osc.stop(t + duracao + 0.02)
    }
    return true
  } catch {
    return false
  }
}
