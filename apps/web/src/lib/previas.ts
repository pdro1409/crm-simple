import type { MensagemTipo } from './tipos'

/**
 * Prévia da última mensagem: fica em `conversa_previas` (RLS: só quem tem `mensagens.ver`; a linha só existe
 * depois da 1ª mensagem). Embed usado nos selects de conversas.
 */
export const EMBED_PREVIA = 'previas:conversa_previas(previa, tipo)'

type LinhaPrevia = { previa: string | null; tipo?: MensagemTipo | null }
type Embed = LinhaPrevia | LinhaPrevia[] | null | undefined

/** O PostgREST pode devolver o embed como objeto ou lista (a FK é composta); sem linha, `null`. */
export function previaDoEmbed(embed: Embed): string | null {
  if (!embed) return null
  if (Array.isArray(embed)) return embed[0]?.previa ?? null
  return embed.previa ?? null
}

/** Tipo da última mensagem (`conversa_previas.tipo`, preenchido por trigger); null sem prévia. */
export function tipoPrevia(embed: Embed): MensagemTipo | null {
  if (!embed) return null
  const linha = Array.isArray(embed) ? embed[0] : embed
  return linha?.tipo ?? null
}

/** Emojis que o banco põe no começo da prévia de mídia; a lista troca pelo ícone do tipo. */
const PREFIXO_EMOJI = /^(?:📷|🎤|🎬|📄|🏷️|📍|👤|📊|📞)\s*/u

/** Texto da prévia sem o emoji inicial quando há ícone do tipo (mídia). Apagada ("🚫 …") fica como está. */
export function textoPrevia(previa: string | null, tipo: MensagemTipo | null): string | null {
  if (!previa || !tipo || tipo === 'texto') return previa
  return previa.replace(PREFIXO_EMOJI, '')
}
