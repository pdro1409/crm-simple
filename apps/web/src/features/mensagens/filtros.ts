import { EMBED_PREVIA } from '@/lib/previas'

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

/** Dígito verificador de CPF/CNPJ: soma ponderada módulo 11. */
function digitoVerificador(digitos: string, pesos: number[]): number {
  const soma = pesos.reduce((acc, peso, i) => acc + Number(digitos[i]) * peso, 0)
  const resto = soma % 11
  return resto < 2 ? 0 : 11 - resto
}

function documentoValido(d: string): boolean {
  if (/^(\d)\1+$/.test(d)) return false
  if (d.length === 11) {
    const p1 = [10, 9, 8, 7, 6, 5, 4, 3, 2]
    const p2 = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]
    return digitoVerificador(d, p1) === Number(d[9]) && digitoVerificador(d, p2) === Number(d[10])
  }
  const p1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
  const p2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
  return digitoVerificador(d, p1) === Number(d[12]) && digitoVerificador(d, p2) === Number(d[13])
}

/**
 * Dígitos do texto de busca quando ele é um CPF (11) ou CNPJ (14) válido; senão, null. O dígito verificador
 * evita tratar como documento um celular digitado sem parênteses (11 dígitos também).
 */
export function documentoDaBusca(busca: string): string | null {
  const d = busca.replace(/\D/g, '')
  if (d.length !== 11 && d.length !== 14) return null
  // Só dígitos e separadores de máscara: "Maria 12345678909" não é busca por documento.
  if (!/^[\d\s./-]+$/.test(busca.trim())) return null
  return documentoValido(d) ? d : null
}

/**
 * Partes do filtro `or` da busca de leads: nome, e-mail e telefone (com 2 dígitos ou mais).
 * Texto que é um CPF/CNPJ válido: o id do lead que a API achou e, também, `telefone.like` com os dígitos,
 * porque um celular de 11 dígitos pode bater com o dígito verificador de um CPF e precisa continuar sendo
 * achado. Isso não expõe o documento de um jeito novo: qualquer texto de 11 dígitos já ia como telefone.
 * Sem `nome.ilike` com os dígitos.
 */
export function partesBuscaLead(busca: string, documentoLeadId?: string | null): string[] {
  const documento = documentoDaBusca(busca)
  if (documento) {
    const partes = [`telefone.like.*${documento}*`]
    if (documentoLeadId && /^[0-9a-f-]{36}$/i.test(documentoLeadId)) partes.unshift(`id.eq.${documentoLeadId}`)
    return partes
  }
  const termo = sanitizarBusca(busca)
  const partes: string[] = []
  if (termo) partes.push(`nome.ilike.*${termo}*`)
  const email = termoEmail(busca)
  if (email) partes.push(`email.ilike.*${email}*`)
  const digitos = termo.replace(/\D/g, '')
  if (digitos.length >= 2) partes.push(`telefone.like.*${digitos}*`)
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

/** Select das conversas (com a prévia de `conversa_previas`); o embed `filtro` só existe quando há filtro por tag. */
export function selectConversas(comFiltroTag: boolean): string {
  const lead = `id, nome, telefone, foto_path, etapa_id, aniversario_dia, aniversario_mes, lead_tags(tag_id)${comFiltroTag ? ', filtro:lead_tags!inner(tag_id)' : ''}`
  return `id, lead_id, conexao_id, responsavel_id, nao_lidas, ultima_mensagem_em, ${EMBED_PREVIA}, lead:leads!inner(${lead})`
}

export function filtrosAtivos(f: FiltrosInbox): boolean {
  return Boolean(f.busca.trim() || f.conexaoId || f.tagId || f.aba !== 'todas')
}
