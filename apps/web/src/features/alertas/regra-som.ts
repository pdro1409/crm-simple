/** Intervalo mínimo entre dois sons de alerta. */
export const INTERVALO_SOM_MS = 3000

export type MensagemNova = {
  direcao?: string | null
  origem?: string | null
  tipo?: string | null
  conversa_id?: string | null
}

/**
 * Toca o alerta? Só para mensagem do lead (entrada, origem `lead`: nada do CRM, eco do celular ou
 * status) e só se a aba está oculta ou a mensagem é de outra conversa que não a aberta.
 * O evento já vem filtrado pela RLS (só conversas que o usuário vê). Reações não são mensagens.
 */
export function deveTocarSom({
  mensagem,
  conversaAberta,
  abaOculta,
  ligado,
}: {
  mensagem: MensagemNova
  conversaAberta: string | null | undefined
  abaOculta: boolean
  ligado: boolean
}): boolean {
  if (!ligado) return false
  if (mensagem.direcao !== 'entrada') return false
  if (mensagem.origem && mensagem.origem !== 'lead') return false
  if (mensagem.tipo === 'reacao') return false
  if (!mensagem.conversa_id) return false
  return abaOculta || mensagem.conversa_id !== conversaAberta
}

/** Devolve `true` no máximo uma vez a cada `intervaloMs` (vários eventos juntos = um som). */
export function criarLimitador(intervaloMs = INTERVALO_SOM_MS, agora: () => number = Date.now): () => boolean {
  let ultimo = -Infinity
  return () => {
    const t = agora()
    if (t - ultimo < intervaloMs) return false
    ultimo = t
    return true
  }
}

export function chaveSom(usuarioId: string): string {
  return `atendy:som-novas-mensagens:${usuarioId}`
}

/** Ligado por padrão; só "0" desliga. */
export function lerSomLigado(usuarioId: string): boolean {
  try {
    return localStorage.getItem(chaveSom(usuarioId)) !== '0'
  } catch {
    return true
  }
}

export function salvarSomLigado(usuarioId: string, ligado: boolean): void {
  try {
    localStorage.setItem(chaveSom(usuarioId), ligado ? '1' : '0')
  } catch {
    // sem localStorage: vale só nesta sessão
  }
}
