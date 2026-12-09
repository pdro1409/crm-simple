import type { AutomacaoLista, GrupoAutomacao, StatusAutomacao } from './tipos'

export type FiltroStatus = 'todos' | StatusAutomacao | 'revisao'

export const FILTROS_STATUS: { valor: FiltroStatus; rotulo: string }[] = [
  { valor: 'todos', rotulo: 'Status: todos' },
  { valor: 'ativa', rotulo: 'Ativas' },
  { valor: 'pausada', rotulo: 'Pausadas' },
  { valor: 'rascunho', rotulo: 'Rascunhos' },
  { valor: 'revisao', rotulo: 'Precisa de revisão' },
]

export type SecaoLista = {
  /** `null` = "Sem grupo". */
  grupo: GrupoAutomacao | null
  chave: string
  nome: string
  itens: AutomacaoLista[]
}

export const CHAVE_SEM_GRUPO = 'sem-grupo'

export function normalizarBusca(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase('pt-BR')
    .trim()
}

const porNome = (a: { nome: string }, b: { nome: string }) => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' })

function passa(a: AutomacaoLista, busca: string, status: FiltroStatus): boolean {
  if (busca && !normalizarBusca(a.nome).includes(busca)) return false
  if (status === 'revisao') return a.precisa_revisao
  if (status !== 'todos') return a.status === status
  return true
}

/**
 * Seções da lista: um grupo por seção (ordem alfabética) e "Sem grupo" por último.
 * - Sem filtro, quem tem `automacoes.ver` (`completo`) vê também os grupos vazios ("Nenhuma automação neste grupo").
 * - Com filtro, ou sem `completo` (só as ativas), seção sem item visível some.
 * - Fluxo apontando para grupo que não está carregado cai em "Sem grupo".
 */
export function montarSecoes(opcoes: {
  automacoes: readonly AutomacaoLista[]
  grupos: readonly GrupoAutomacao[]
  busca: string
  status: FiltroStatus
  completo: boolean
}): SecaoLista[] {
  const { automacoes, grupos, completo } = opcoes
  const busca = normalizarBusca(opcoes.busca)
  const filtrando = Boolean(busca) || opcoes.status !== 'todos'
  const idsGrupos = new Set(grupos.map((g) => g.id))
  const visiveis = automacoes.filter((a) => (completo || a.status === 'ativa') && passa(a, busca, opcoes.status))

  const porGrupo = new Map<string, AutomacaoLista[]>()
  for (const a of visiveis) {
    const chave = a.grupo_id && idsGrupos.has(a.grupo_id) ? a.grupo_id : CHAVE_SEM_GRUPO
    const l = porGrupo.get(chave) ?? []
    l.push(a)
    porGrupo.set(chave, l)
  }

  const secoes: SecaoLista[] = [...grupos].sort(porNome).map((g) => ({
    grupo: g,
    chave: g.id,
    nome: g.nome,
    itens: (porGrupo.get(g.id) ?? []).sort(porNome),
  }))
  secoes.push({ grupo: null, chave: CHAVE_SEM_GRUPO, nome: 'Sem grupo', itens: (porGrupo.get(CHAVE_SEM_GRUPO) ?? []).sort(porNome) })

  return secoes.filter((s) => {
    if (s.itens.length > 0) return true
    if (s.grupo === null) return false
    return completo && !filtrando
  })
}

/** Quantos fluxos de cada grupo existem (para "Os N fluxos vão para Sem grupo"). */
export function contarNoGrupo(automacoes: readonly AutomacaoLista[], grupoId: string): number {
  return automacoes.filter((a) => a.grupo_id === grupoId).length
}

const CHAVE_RECOLHIDOS = 'atendy:automacoes:grupos-recolhidos'

export function lerRecolhidos(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE_RECOLHIDOS) ?? '[]')
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

export function salvarRecolhidos(recolhidos: ReadonlySet<string>) {
  try {
    localStorage.setItem(CHAVE_RECOLHIDOS, JSON.stringify([...recolhidos]))
  } catch {
    // Armazenamento cheio ou bloqueado: o estado vale só nesta sessão.
  }
}

export function textoExcluirGrupo(n: number): string {
  if (n === 0) return 'O grupo está vazio.'
  return n === 1 ? 'O fluxo vai para Sem grupo.' : `Os ${n} fluxos vão para Sem grupo.`
}
