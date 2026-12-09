import { EMBED_PREVIA } from '@/lib/previas'
import type { CorTag } from '@/lib/tipos'
import { partesBuscaLead, sanitizarBusca } from '../mensagens/filtros'

/** Valor de `responsavel` que pede só leads cuja conversa não tem responsável. */
export const SEM_RESPONSAVEL = 'nenhum'

/** Opções de "Sem interação há N dias". */
export const DIAS_SEM_INTERACAO = [3, 7, 15, 30] as const

/** Filtros do quadro. Vêm da URL (`?q=&resp=&etapa=&tag=&conexao=&parado=`). */
export type FiltrosQuadro = {
  busca: string
  /** `usuario_id` do responsável pela conversa, ou `SEM_RESPONSAVEL`. */
  responsavel: string | null
  /** Mostra só a coluna dessa etapa. */
  etapaId: string | null
  tagId: string | null
  /** Conexão (instância) da conversa. */
  conexaoId: string | null
  /** Última mensagem há mais de N dias. */
  semInteracaoDias: number | null
}

export type ChaveFiltro = Exclude<keyof FiltrosQuadro, 'busca'>

export const SEM_FILTROS: FiltrosQuadro = {
  busca: '',
  responsavel: null,
  etapaId: null,
  tagId: null,
  conexaoId: null,
  semInteracaoDias: null,
}

const CHAVE_URL: Record<keyof FiltrosQuadro, string> = {
  busca: 'q',
  responsavel: 'resp',
  etapaId: 'etapa',
  tagId: 'tag',
  conexaoId: 'conexao',
  semInteracaoDias: 'parado',
}

const ID_VALIDO = /^[\w-]{1,64}$/

function idDaUrl(p: URLSearchParams, chave: string): string | null {
  const v = p.get(chave)
  return v && ID_VALIDO.test(v) ? v : null
}

export function filtrosDaUrl(p: URLSearchParams): FiltrosQuadro {
  const dias = Number(p.get(CHAVE_URL.semInteracaoDias))
  return {
    busca: (p.get(CHAVE_URL.busca) ?? '').slice(0, 60),
    responsavel: idDaUrl(p, CHAVE_URL.responsavel),
    etapaId: idDaUrl(p, CHAVE_URL.etapaId),
    tagId: idDaUrl(p, CHAVE_URL.tagId),
    conexaoId: idDaUrl(p, CHAVE_URL.conexaoId),
    semInteracaoDias: Number.isInteger(dias) && dias > 0 && dias <= 365 ? dias : null,
  }
}

/** Escreve os filtros na URL e mantém as outras chaves (ex.: `funil`). */
export function urlComFiltros(atual: URLSearchParams, f: FiltrosQuadro): URLSearchParams {
  const p = new URLSearchParams(atual)
  for (const [k, chave] of Object.entries(CHAVE_URL) as [keyof FiltrosQuadro, string][]) {
    const v = f[k]
    const texto = k === 'busca' ? sanitizarBusca(String(v ?? '')) : v === null ? '' : String(v)
    if (texto) p.set(chave, texto)
    else p.delete(chave)
  }
  return p
}

/** Quantos filtros do painel estão ativos (a busca fica de fora: tem campo próprio). */
export function contarFiltros(f: FiltrosQuadro): number {
  return (['responsavel', 'etapaId', 'tagId', 'conexaoId', 'semInteracaoDias'] as const).filter((k) => f[k] !== null)
    .length
}

export function temFiltro(f: FiltrosQuadro): boolean {
  return contarFiltros(f) > 0 || Boolean(sanitizarBusca(f.busca))
}

/** Chave estável dos filtros que mudam a consulta (a etapa só esconde colunas). */
export function chaveFiltros(f: FiltrosQuadro): (string | number | null)[] {
  return [sanitizarBusca(f.busca), f.responsavel, f.tagId, f.conexaoId, f.semInteracaoDias]
}

/* ---------- Chips ---------- */

export type FamiliaFiltro = 'pessoas' | 'andamento' | 'lead'

/** Cor de cada família de filtro (paleta das tags). */
export const COR_FAMILIA: Record<FamiliaFiltro, CorTag> = {
  pessoas: 'roxo',
  andamento: 'laranja',
  lead: 'azul',
}

const FAMILIA: Record<ChaveFiltro, FamiliaFiltro> = {
  responsavel: 'pessoas',
  etapaId: 'andamento',
  semInteracaoDias: 'andamento',
  tagId: 'lead',
  conexaoId: 'lead',
}

export type NomesFiltros = {
  membro: (id: string) => string | undefined
  etapa: (id: string) => string | undefined
  tag: (id: string) => string | undefined
  conexao: (id: string) => string | undefined
}

export type ChipFiltro = { chave: ChaveFiltro; familia: FamiliaFiltro; rotulo: string }

export function chipsAtivos(f: FiltrosQuadro, nomes: NomesFiltros): ChipFiltro[] {
  const chips: ChipFiltro[] = []
  const add = (chave: ChaveFiltro, rotulo: string) => chips.push({ chave, familia: FAMILIA[chave], rotulo })
  if (f.responsavel)
    add(
      'responsavel',
      f.responsavel === SEM_RESPONSAVEL ? 'Sem responsável' : `Responsável: ${nomes.membro(f.responsavel) ?? 'Removido'}`,
    )
  if (f.etapaId) add('etapaId', `Etapa: ${nomes.etapa(f.etapaId) ?? 'Removida'}`)
  if (f.semInteracaoDias) add('semInteracaoDias', `Sem interação há ${f.semInteracaoDias}+ dias`)
  if (f.tagId) add('tagId', `Tag: ${nomes.tag(f.tagId) ?? 'Removida'}`)
  if (f.conexaoId) add('conexaoId', `Conexão: ${nomes.conexao(f.conexaoId) ?? 'Removida'}`)
  return chips
}

/* ---------- Consulta ---------- */

/** Filtro `or` do PostgREST para buscar leads por nome, e-mail, telefone ou documento; `null` sem termo. */
export function filtroBuscaLeads(busca: string, documentoLeadId?: string | null): string | null {
  const partes = partesBuscaLead(busca, documentoLeadId)
  return partes.length ? partes.join(',') : null
}

const camposCard = (comPrevia: boolean) =>
  `id, nome, telefone, etapa_id, funil_id, ultima_mensagem_em, foto_path, responsavel_id, lead_tags(tag_id), conversas(id, conexao_id, ${comPrevia ? `${EMBED_PREVIA}, ` : ''}ultima_mensagem_em, responsavel_id, conexoes(nome))`

/**
 * `select` dos cards. Filtros por tag e por conversa usam embed `!inner` com alias próprio.
 * A prévia (`conversa_previas`) só entra com `mensagens.ver`: sem ela, a tabela nem é consultada.
 */
export function selectCards(f: FiltrosQuadro, comPrevia = true): string {
  let s = camposCard(comPrevia)
  if (f.tagId) s += ', filtro_tag:lead_tags!inner(tag_id)'
  if (f.responsavel || f.conexaoId) s += ', filtro_conversa:conversas!inner(responsavel_id, conexao_id)'
  return s
}

/** Interface mínima do builder do supabase-js usada pelos filtros (facilita teste). */
export interface ConsultaQuadro<Q> {
  eq(coluna: string, valor: string): Q
  is(coluna: string, valor: null): Q
  lt(coluna: string, valor: string): Q
  or(filtro: string): Q
}

export function aplicarFiltrosQuadro<Q extends ConsultaQuadro<Q>>(
  consulta: Q,
  f: FiltrosQuadro,
  agora: Date,
  documentoLeadId?: string | null,
): Q {
  let q = consulta
  if (f.tagId) q = q.eq('filtro_tag.tag_id', f.tagId)
  if (f.responsavel === SEM_RESPONSAVEL) q = q.is('filtro_conversa.responsavel_id', null)
  else if (f.responsavel) q = q.eq('filtro_conversa.responsavel_id', f.responsavel)
  if (f.conexaoId) q = q.eq('filtro_conversa.conexao_id', f.conexaoId)
  if (f.semInteracaoDias) {
    const limite = new Date(agora.getTime() - f.semInteracaoDias * 86_400_000)
    q = q.lt('ultima_mensagem_em', limite.toISOString())
  }
  const busca = filtroBuscaLeads(f.busca, documentoLeadId)
  if (busca) q = q.or(busca)
  return q
}
