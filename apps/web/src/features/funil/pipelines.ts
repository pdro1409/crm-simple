import type { FunilComEtapas, GrupoFunil } from './hooks-funis'

/** Id do item ordenável (diferente do alvo de soltar card, `funil:<id>`). */
export const idPipeline = (funilId: string) => `pipeline:${funilId}`
export const TIPO_PIPELINE = 'pipeline'

export const SEM_GRUPO = '__sem_grupo__'
export const CHAVE_RECOLHIDOS = 'funil:grupos-recolhidos'

/** Texto sem acento e em minúsculas, para a busca. */
const normalizar = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()

export function lerRecolhidos(): Set<string> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(CHAVE_RECOLHIDOS) ?? '[]')
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

export type SecaoPipelines = { id: string; grupo: GrupoFunil | null; funis: FunilComEtapas[] }

/**
 * Seções da barra: um grupo por vez (na ordem dos grupos) e "Sem grupo" no fim. Com busca, só os
 * funis cujo nome bate e só as seções com algum; sem busca, grupos vazios também aparecem.
 * "Sem grupo" só existe quando há grupos ou quando tem funis.
 */
export function secoesPipelines(funis: FunilComEtapas[], grupos: GrupoFunil[], busca: string): SecaoPipelines[] {
  const termo = normalizar(busca)
  const visiveis = termo ? funis.filter((f) => normalizar(f.nome).includes(termo)) : funis
  const idsGrupos = new Set(grupos.map((g) => g.id))
  const secoes: SecaoPipelines[] = grupos.map((g) => ({ id: g.id, grupo: g, funis: visiveis.filter((f) => f.grupo_id === g.id) }))
  const soltos = visiveis.filter((f) => !f.grupo_id || !idsGrupos.has(f.grupo_id))
  secoes.push({ id: SEM_GRUPO, grupo: null, funis: soltos })
  return secoes.filter((s) => (termo ? s.funis.length > 0 : s.grupo !== null || s.funis.length > 0))
}

