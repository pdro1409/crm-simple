/** Quantos emojis ficam em "Recentes". */
export const MAX_RECENTES = 18

/** Chave no `localStorage`, por usuário (cada atendente tem os seus recentes no mesmo navegador). */
export function chaveRecentes(usuarioId: string | null | undefined): string {
  return `atendy:emojis-recentes:${usuarioId || 'anonimo'}`
}

/** Põe o emoji na frente, sem repetir, e corta no máximo. */
export function registrarRecente(lista: readonly string[], emoji: string, max = MAX_RECENTES): string[] {
  return [emoji, ...lista.filter((e) => e !== emoji)].slice(0, max)
}

export function lerRecentes(chave: string): string[] {
  try {
    const bruto = localStorage.getItem(chave)
    const lista: unknown = bruto ? JSON.parse(bruto) : []
    return Array.isArray(lista) ? lista.filter((e): e is string => typeof e === 'string').slice(0, MAX_RECENTES) : []
  } catch {
    return []
  }
}

export function salvarRecentes(chave: string, lista: readonly string[]): void {
  try {
    localStorage.setItem(chave, JSON.stringify(lista))
  } catch {
    // modo privado ou cota cheia: os recentes valem só nesta sessão
  }
}
