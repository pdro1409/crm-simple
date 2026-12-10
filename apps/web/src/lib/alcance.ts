/**
 * Alcance do cargo (migration 20261210080159_acesso_por_funil.sql). Igual a apps/api/src/alcance.ts e aos checks
 * `cargos_alcance_*` do banco.
 *   funis: 'todos' (padrão) ou 'proprios' (só os funis em que a pessoa está).
 *   leads: 'todos' (padrão), 'funis' (lead com negócio num funil do alcance) ou 'meus' (atendente principal).
 * Só estreita a listagem (seletor de funil, quadro, filtros, tela de Leads). Quem vê a conversa continua vendo o
 * lead dela (ficha dentro da conversa, chip de etapa): a RLS de leads segue a regra da conversa.
 */
export const ALCANCES_FUNIS = ['todos', 'proprios'] as const
export const ALCANCES_LEADS = ['todos', 'funis', 'meus'] as const
export type AlcanceFunis = (typeof ALCANCES_FUNIS)[number]
export type AlcanceLeads = (typeof ALCANCES_LEADS)[number]

export const ROTULOS_ALCANCE_FUNIS: Record<AlcanceFunis, { rotulo: string; descricao: string }> = {
  todos: { rotulo: 'Vê todos os funis', descricao: 'Todos os funis da conta.' },
  proprios: { rotulo: 'Só os funis em que está', descricao: 'Inclua a pessoa em Configurações › Funis.' },
}

/** Título e explicação da escolha de leads no editor de cargo. */
export const TITULO_ALCANCE_LEADS = 'Leads listados em Leads e Funil'
export const DICA_ALCANCE_LEADS =
  'Vale para a tela de Leads e os cards do Funil. Quem vê a conversa sempre vê o lead dela; o acesso às conversas vem dos números da pessoa e de "Ver conversas de outros".'

export const ROTULOS_ALCANCE_LEADS: Record<AlcanceLeads, { rotulo: string; descricao: string }> = {
  todos: { rotulo: 'Todos os leads', descricao: 'Sem restrição além das conversas que a pessoa vê.' },
  funis: { rotulo: 'Leads dos funis em que está', descricao: 'Leads com negócio num funil que a pessoa vê.' },
  meus: { rotulo: 'Leads em que é o atendente principal', descricao: 'Só os leads com a pessoa como atendente principal.' },
}

/** Alcance do usuário logado (`GET /api/eu`). `funilIds` null = todos os funis. */
export type Alcance = { leads: AlcanceLeads; funilIds: string[] | null }

/** Sem alcance na resposta (API antiga durante o deploy): o comportamento de antes. */
export const ALCANCE_TOTAL: Alcance = { leads: 'todos', funilIds: null }

/** O funil aparece no seletor, no quadro e nos filtros? */
export function funilNoAlcance(alcance: Alcance, funilId: string): boolean {
  return alcance.funilIds === null || alcance.funilIds.includes(funilId)
}

/** Funis da listagem, na ordem recebida. `extra`: um funil a mais que fica (o do lead aberto na ficha). */
export function funisNoAlcance<F extends { id: string }>(funis: F[], alcance: Alcance, extra?: string | null): F[] {
  if (alcance.funilIds === null) return funis
  return funis.filter((f) => f.id === extra || funilNoAlcance(alcance, f.id))
}

/** Id que nunca existe: `in.()` vazio não é aceito em todo PostgREST. */
const NENHUM = '00000000-0000-0000-0000-000000000000'
const idsOuNenhum = (ids: readonly string[]) => (ids.length > 0 ? ids : [NENHUM])

export interface ConsultaAlcance<Q> {
  eq(coluna: string, valor: string): Q
  in(coluna: string, valores: readonly string[]): Q
}

/** Alias do embed de negócios que o alcance "dos funis" usa na consulta de `leads`. */
export const ALIAS_ALCANCE_NEGOCIO = 'alcance_negocio'

/**
 * Embed `!inner` que a consulta de `leads` precisa no select para `aplicarAlcanceLeads` ("dos funis"). Sozinho (cargo
 * que vê todos os funis), ele já deixa só os leads com algum negócio.
 */
export function embedAlcanceLeads(alcance: Alcance): string {
  return alcance.leads === 'funis' ? `, ${ALIAS_ALCANCE_NEGOCIO}:negocios!inner(funil_id)` : ''
}

/**
 * Filtra uma consulta de `leads` (tela de Leads, busca do "Novo negócio") pelo alcance. "Dos funis": o lead tem algum
 * negócio num funil do alcance (o select precisa de `embedAlcanceLeads`; vendo todos os funis, basta ter negócio).
 * "Meus": atendente principal = o usuário.
 */
export function aplicarAlcanceLeads<Q extends ConsultaAlcance<Q>>(q: Q, alcance: Alcance, usuarioId: string): Q {
  if (alcance.leads === 'meus') return q.eq('responsavel_id', usuarioId)
  if (alcance.leads === 'funis' && alcance.funilIds !== null) {
    return q.in(`${ALIAS_ALCANCE_NEGOCIO}.funil_id`, idsOuNenhum(alcance.funilIds))
  }
  return q
}

/**
 * Filtra uma consulta de `negocios` (colunas, somas, contagens e tabela do Funil) pelo alcance: negócio num funil do
 * alcance e, em "meus", lead com o usuário como atendente principal (o select precisa do embed `lead:leads!inner`).
 */
export function aplicarAlcanceNegocios<Q extends ConsultaAlcance<Q>>(q: Q, alcance: Alcance, usuarioId: string): Q {
  let r = q
  if (alcance.funilIds !== null) r = r.in('funil_id', idsOuNenhum(alcance.funilIds))
  if (alcance.leads === 'meus') r = r.eq('lead.responsavel_id', usuarioId)
  return r
}

/** Parte da chave das consultas filtradas pelo alcance: muda quando o alcance de leads ou os funis mudam. */
export function chaveAlcance(alcance: Alcance): string {
  return `${alcance.leads}:${alcance.funilIds === null ? '*' : alcance.funilIds.join(',')}`
}
