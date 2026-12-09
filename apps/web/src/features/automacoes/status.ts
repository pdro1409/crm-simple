/**
 * Instante do Postgres ("2026-12-08T13:54:12.123456+00:00", "…Z", com ou sem fração) em microssegundos desde a
 * época, como bigint. `Date` guarda só milissegundos; os microssegundos decidem "alterações não publicadas".
 */
export function instanteMicros(iso: string): bigint | null {
  const m = /^(.*?T\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}(?::?\d{2})?)?$/.exec(iso.trim().replace(' ', 'T'))
  if (!m) return null
  const fuso = m[3] ?? 'Z'
  const ms = Date.parse(`${m[1]}${fuso}`)
  if (Number.isNaN(ms)) return null
  const fracao = (m[2] ?? '').padEnd(6, '0').slice(0, 6)
  return BigInt(ms) * 1000n + BigInt(fracao || '0')
}

/** a > b, comparando até o microssegundo. Valor inválido → false. */
export function instanteDepois(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  const x = instanteMicros(a)
  const y = instanteMicros(b)
  return x !== null && y !== null && x > y
}

/** Rascunho salvo depois da versão publicada. Nunca publicado não conta (é "Rascunho"). */
export function temAlteracoesNaoPublicadas(
  versaoPublicadaId: string | null,
  rascunhoAtualizadoEm: string | null | undefined,
  versaoPublicadoEm: string | null | undefined,
): boolean {
  return Boolean(versaoPublicadaId) && instanteDepois(rascunhoAtualizadoEm, versaoPublicadoEm)
}

/** PostgREST devolve a relação 1:1 como objeto ou como lista de um item, conforme a FK. */
export function umOuNada<T>(v: T | T[] | null | undefined): T | null {
  if (Array.isArray(v)) return v[0] ?? null
  return v ?? null
}

const dois = (n: number) => String(n).padStart(2, '0')

/** "08/12 13:54" (ano só quando é outro). */
export function dataHoraCurta(iso: string, agora: Date = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const base = `${dois(d.getDate())}/${dois(d.getMonth() + 1)}`
  const ano = d.getFullYear() === agora.getFullYear() ? '' : `/${String(d.getFullYear()).slice(2)}`
  return `${base}${ano} ${dois(d.getHours())}:${dois(d.getMinutes())}`
}
