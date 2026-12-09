/**
 * Prévia da última mensagem: fica em `conversa_previas` (RLS: só quem tem `mensagens.ver`; a linha só existe
 * depois da 1ª mensagem). Embed usado nos selects de conversas.
 */
export const EMBED_PREVIA = 'previas:conversa_previas(previa)'

type Embed = { previa: string | null } | { previa: string | null }[] | null | undefined

/** O PostgREST pode devolver o embed como objeto ou lista (a FK é composta); sem linha, `null`. */
export function previaDoEmbed(embed: Embed): string | null {
  if (!embed) return null
  if (Array.isArray(embed)) return embed[0]?.previa ?? null
  return embed.previa ?? null
}
