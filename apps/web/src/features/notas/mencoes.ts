/** Membro que pode ser mencionado (vê a conversa), com o que o avatar precisa. */
export type Mencionavel = { usuario_id: string; nome: string; foto_path: string | null }

/** Menção escolhida na lista: o id vai para a API se o "@Nome" ainda estiver no texto. */
export type MencaoEscolhida = { id: string; nome: string }

export const LIMITE_NOTA = 4000
/** A partir daqui o contador da nota aparece. */
export const AVISO_NOTA = 3800

/** Sem acento e em minúsculas, para filtrar a lista. */
export function normalizar(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/**
 * "@" em digitação antes do cursor: no começo do texto ou depois de espaço/quebra, sem quebra de linha até o
 * cursor. Devolve o início (posição do "@") e o que foi digitado depois dele.
 */
export function mencaoEmDigitacao(texto: string, cursor: number): { inicio: number; busca: string } | null {
  const antes = texto.slice(0, cursor)
  const at = antes.lastIndexOf('@')
  if (at < 0) return null
  if (at > 0 && !/\s/.test(antes[at - 1]!)) return null
  const busca = antes.slice(at + 1)
  if (/[\n\r]/.test(busca) || busca.length > 40) return null
  return { inicio: at, busca }
}

/** Filtra por qualquer trecho do nome (sem acento nem caixa), em ordem alfabética. */
export function filtrarMencionaveis(lista: readonly Mencionavel[], busca: string): Mencionavel[] {
  const b = normalizar(busca.trim())
  return lista
    .filter((m) => !b || normalizar(m.nome).includes(b))
    .sort((a, z) => a.nome.localeCompare(z.nome, 'pt-BR'))
}

/** Troca "@busca" (do `inicio` ao cursor) por "@Nome " e devolve o texto e o cursor novos. */
export function inserirMencao(texto: string, inicio: number, cursor: number, nome: string): { texto: string; cursor: number } {
  const inserido = `@${nome} `
  return { texto: texto.slice(0, inicio) + inserido + texto.slice(cursor), cursor: inicio + inserido.length }
}

const LETRA = /[\p{L}\p{N}_]/u

/** Ocorrências de "@Nome" no texto que não continuam em letra ou número ("@Ana" não casa em "@Anabela"). */
function ocorrencias(texto: string, nome: string): number[] {
  const alvo = `@${nome}`
  const achadas: number[] = []
  let i = texto.indexOf(alvo)
  while (i >= 0) {
    const depois = texto[i + alvo.length]
    if (!depois || !LETRA.test(depois)) achadas.push(i)
    i = texto.indexOf(alvo, i + 1)
  }
  return achadas
}

/** Ids das menções cujo "@Nome" ainda está no texto (sem repetir). */
export function idsMencionados(texto: string, escolhidas: readonly MencaoEscolhida[]): string[] {
  const ids = new Set<string>()
  for (const m of escolhidas) if (ocorrencias(texto, m.nome).length > 0) ids.add(m.id)
  return [...ids]
}

export type ParteNota = { texto: string; mencao: boolean }

/**
 * Divide o texto da nota em trechos comuns e "@Nome" mencionados (para o destaque). Nomes mais longos primeiro,
 * para "@Ana Paula" ganhar de "@Ana".
 */
export function partesDaNota(texto: string, nomes: readonly string[]): ParteNota[] {
  const ordenados = [...new Set(nomes.filter(Boolean))].sort((a, b) => b.length - a.length)
  const marcas: { inicio: number; fim: number }[] = []
  for (const nome of ordenados) {
    for (const i of ocorrencias(texto, nome)) {
      const fim = i + nome.length + 1
      if (marcas.some((m) => i < m.fim && fim > m.inicio)) continue
      marcas.push({ inicio: i, fim })
    }
  }
  marcas.sort((a, b) => a.inicio - b.inicio)
  const partes: ParteNota[] = []
  let pos = 0
  for (const m of marcas) {
    if (m.inicio > pos) partes.push({ texto: texto.slice(pos, m.inicio), mencao: false })
    partes.push({ texto: texto.slice(m.inicio, m.fim), mencao: true })
    pos = m.fim
  }
  if (pos < texto.length) partes.push({ texto: texto.slice(pos), mencao: false })
  return partes
}

/** Nome acessível do sino, com o total de menções não lidas. */
export function rotuloSino(naoLidas: number): string {
  if (naoLidas <= 0) return 'Menções'
  return `Menções, ${naoLidas} ${naoLidas === 1 ? 'não lida' : 'não lidas'}`
}

/** Id da opção `i` da lista de menções (para o `aria-activedescendant` do campo). */
export const idOpcaoMencao = (base: string, i: number) => `${base}-opcao-${i}`
