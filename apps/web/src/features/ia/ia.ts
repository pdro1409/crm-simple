/** Tipos e textos da IA no atendimento (Melhorar texto, copiloto e transcrição). */

export const MODOS_MELHORAR = [
  { modo: 'corrigir', rotulo: 'Corrigir', descricao: 'Ortografia e pontuação' },
  { modo: 'claro', rotulo: 'Mais claro', descricao: 'Direto e fácil de entender' },
  { modo: 'formal', rotulo: 'Mais formal', descricao: 'Profissional, sem exagero' },
  { modo: 'simpatico', rotulo: 'Mais simpático', descricao: 'Acolhedor e caloroso' },
] as const

export type ModoMelhorar = (typeof MODOS_MELHORAR)[number]['modo']

export const rotuloModo = (m: ModoMelhorar) => MODOS_MELHORAR.find((x) => x.modo === m)!.rotulo

/** Status da IA vindo da API (nunca a chave). */
export type StatusIa = { texto: boolean; transcricao: boolean; usosMelhorar: number }

export const MSG_IA_NAO_CONFIGURADA = 'IA não configurada'
/** O selo "Novo" some depois deste número de usos do Melhorar. */
export const USOS_SELO_NOVO = 3
/** Texto acima disto faz o botão ✨ pulsar uma vez (convite discreto). */
export const CARACTERES_PULSO = 40

/** Liga o ✨ e o copiloto na caixa de envio. */
export type IaCaixa = {
  /** `false`: botões desabilitados com a dica "IA não configurada". */
  configurada: boolean
  usosMelhorar: number
  /** A dica da primeira vez já foi vista (guardada por usuário). */
  dicaVista: boolean
  aoVerDica: () => void
  melhorar: (texto: string, modo: ModoMelhorar) => Promise<string>
  /** Copiloto (só numa conversa que já existe). */
  sugerir?: () => Promise<string[]>
}

/** Chave da dica do ✨ no localStorage, por usuário. */
export const chaveDicaIa = (usuarioId: string) => `atendy:ia-dica-vista:${usuarioId}`

export function lerDicaVista(usuarioId: string): boolean {
  try {
    return localStorage.getItem(chaveDicaIa(usuarioId)) === '1'
  } catch {
    return false
  }
}

export function gravarDicaVista(usuarioId: string) {
  try {
    localStorage.setItem(chaveDicaIa(usuarioId), '1')
  } catch {
    // Sem localStorage (modo privado): a dica volta na próxima visita, sem erro.
  }
}
