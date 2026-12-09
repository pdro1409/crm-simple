export type Aba = 'minhas' | 'sem_responsavel' | 'todas'

export type FiltrosInbox = {
  aba: Aba
  busca: string
  conexaoId: string | null
  tagId: string | null
}

export const FILTROS_INICIAIS: FiltrosInbox = { aba: 'todas', busca: '', conexaoId: null, tagId: null }

export const ROTULO_ABA: Record<Aba, string> = {
  minhas: 'Minhas',
  sem_responsavel: 'Sem responsável',
  todas: 'Todas',
}

/** Tira caracteres que quebram o filtro `or` do PostgREST. */
export function sanitizarBusca(texto: string): string {
  return texto
    .replace(/[,()*%\\:"'.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
}

/**
 * Termo para buscar no e-mail: só quando o texto não tem espaço e tem letra ou "@". O ponto vira "_"
 * (curinga de um caractere do ilike), porque o filtro `or` do PostgREST não aceita ponto no valor.
 */
export function termoEmail(texto: string): string {
  const t = texto.trim().slice(0, 60)
  if (!t || /\s/.test(t) || !/[\p{L}@]/u.test(t)) return ''
  const limpo = t.replace(/[,()*%\\:"']/g, '').replace(/\./g, '_').toLowerCase()
  return limpo.replace(/[^\p{L}\p{N}]/gu, '').length >= 2 ? limpo : ''
}

/**
 * Partes do filtro `or` da busca de leads: nome, e-mail, telefone (com 2 dígitos ou mais) e, quando o
 * texto é um CPF/CNPJ que a API achou, o id do lead (a busca por documento nunca vai para o PostgREST).
 */
export function partesBuscaLead(busca: string, documentoLeadId?: string | null): string[] {
  const termo = sanitizarBusca(busca)
  const partes: string[] = []
  if (termo) partes.push(`nome.ilike.*${termo}*`)
  const email = termoEmail(busca)
  if (email) partes.push(`email.ilike.*${email}*`)
  const digitos = termo.replace(/\D/g, '')
  if (digitos.length >= 2) partes.push(`telefone.like.*${digitos}*`)
  if (documentoLeadId && /^[0-9a-f-]{36}$/i.test(documentoLeadId)) partes.push(`id.eq.${documentoLeadId}`)
  return partes
}

/** Interface mínima do builder do supabase-js usada pelos filtros (facilita teste). */
export interface ConsultaFiltravel<Q> {
  eq(coluna: string, valor: string): Q
  is(coluna: string, valor: null): Q
  or(filtros: string, opcoes?: { referencedTable?: string }): Q
}

export function aplicarFiltrosConversas<Q extends ConsultaFiltravel<Q>>(
  consulta: Q,
  filtros: FiltrosInbox,
  usuarioId: string,
  documentoLeadId?: string | null,
): Q {
  let q = consulta
  if (filtros.aba === 'minhas') q = q.eq('responsavel_id', usuarioId)
  else if (filtros.aba === 'sem_responsavel') q = q.is('responsavel_id', null)

  if (filtros.conexaoId) q = q.eq('conexao_id', filtros.conexaoId)
  if (filtros.tagId) q = q.eq('lead.filtro.tag_id', filtros.tagId)

  const partes = partesBuscaLead(filtros.busca, documentoLeadId)
  if (partes.length) q = q.or(partes.join(','), { referencedTable: 'lead' })
  return q
}

/** Select das conversas; o embed `filtro` só existe quando há filtro por tag. */
export function selectConversas(comFiltroTag: boolean): string {
  const lead = `id, nome, telefone, foto_path, aniversario_dia, aniversario_mes, lead_tags(tag_id)${comFiltroTag ? ', filtro:lead_tags!inner(tag_id)' : ''}`
  return `id, lead_id, conexao_id, responsavel_id, nao_lidas, ultima_mensagem_em, ultima_mensagem_previa, lead:leads!inner(${lead})`
}

export function filtrosAtivos(f: FiltrosInbox): boolean {
  return Boolean(f.busca.trim() || f.conexaoId || f.tagId || f.aba !== 'todas')
}
