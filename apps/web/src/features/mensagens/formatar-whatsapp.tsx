import { isValidElement, type ReactNode } from 'react'

/**
 * Formatação do WhatsApp em nós React (nunca HTML cru): `*negrito*`, `_itálico_`, `~riscado~`,
 * ```` ```monoespaçado``` ````, `` `código` ``, `> citação`, listas (`- `, `* `, `1. `) e links
 * `http(s)://` e `www.`. Regras do WhatsApp: o marcador precisa de fronteira de palavra (`a*b*c` não
 * formata), nada é formatado dentro de monoespaçado e as quebras de linha se mantêm (o contêiner usa
 * `whitespace-pre-wrap`).
 *
 * Custo linear no tamanho do texto. Acima de `limite` caracteres (padrão `LIMITE_FORMATACAO`) o texto
 * vai puro, com as quebras de linha, sem formatar.
 */
export function formatarWhatsApp(
  texto: string | null | undefined,
  { limite = LIMITE_FORMATACAO }: { limite?: number } = {},
): ReactNode[] {
  if (!texto) return []
  if (texto.length > limite) return [texto]
  return renderizarGrupos(agrupar(linhasComMono(texto)))
}

/** Acima disto a mensagem aparece sem formatação (texto puro). */
export const LIMITE_FORMATACAO = 4000

/**
 * Texto sem os marcadores do WhatsApp (`*`, `_`, `~`, `` ` ``, ```` ``` ````), para prévias de uma
 * linha: mesmas regras de `formatarWhatsApp`, só que devolve texto puro.
 */
export function textoSemMarcadores(texto: string | null | undefined): string {
  if (!texto) return ''
  if (texto.length > LIMITE_FORMATACAO) return texto
  return textoDosNos(inline(texto.replace(FENCE, '$1'), 'p'))
}

function textoDosNos(nos: ReactNode): string {
  if (nos === null || nos === undefined || typeof nos === 'boolean') return ''
  if (typeof nos === 'string' || typeof nos === 'number') return String(nos)
  if (Array.isArray(nos)) return nos.map(textoDosNos).join('')
  if (isValidElement<{ children?: ReactNode }>(nos)) return textoDosNos(nos.props.children)
  return ''
}

// ---------------------------------------------------------------------------------------------
// Etapa 1: ``` monoespaçado ``` (pode atravessar linhas). Dentro dele nada é formatado.

type Peca = string | { mono: string }
type Item = { linha: Peca[] } | { bloco: string }

const FENCE = /```([\s\S]+?)```/g

/** Quebra o texto em linhas, com os trechos ``` ``` já isolados. Mono com quebra de linha vira bloco. */
function linhasComMono(texto: string): Item[] {
  const itens: Item[] = []
  let atual: Peca[] = []
  let depoisDeBloco = false

  const empurrarTexto = (t: string) => {
    if (!t) return
    let partes = t.split('\n')
    // A quebra logo depois de um bloco é a que separa o bloco da linha seguinte: o bloco já quebra.
    if (depoisDeBloco && partes.length > 1 && partes[0] === '') partes = partes.slice(1)
    depoisDeBloco = false
    partes.forEach((p, i) => {
      if (i > 0) {
        itens.push({ linha: atual })
        atual = []
      }
      if (p) atual.push(p)
    })
  }

  let ultimo = 0
  for (const m of texto.matchAll(FENCE)) {
    const inicio = m.index
    empurrarTexto(texto.slice(ultimo, inicio))
    const conteudo = m[1]!
    if (conteudo.includes('\n')) {
      // Bloco: a linha em andamento termina antes dele (se tiver algo).
      if (atual.length > 0) itens.push({ linha: atual })
      atual = []
      itens.push({ bloco: conteudo.replace(/^\n/, '').replace(/\n$/, '') })
      depoisDeBloco = true
    } else {
      atual.push({ mono: conteudo })
    }
    ultimo = inicio + m[0].length
  }
  empurrarTexto(texto.slice(ultimo))
  if (atual.length > 0 || !depoisDeBloco) itens.push({ linha: atual })
  return itens
}

// ---------------------------------------------------------------------------------------------
// Etapa 2: blocos de linha (citação e listas).

type Grupo =
  | { tipo: 'linhas'; linhas: Peca[][] }
  | { tipo: 'citacao'; linhas: Peca[][] }
  | { tipo: 'lista'; ordenada: boolean; inicio: number; itens: Peca[][] }
  | { tipo: 'mono'; texto: string }

const RE_CITACAO = /^> (.*)$/s
const RE_LISTA = /^\s*[-*] (.+)$/s
const RE_NUMERADA = /^\s*(\d{1,3})\. (.+)$/s

/** Troca o começo da linha (prefixo do bloco) mantendo os trechos mono intactos. */
function semPrefixo(linha: Peca[], resto: string): Peca[] {
  const primeira = linha[0]
  if (typeof primeira !== 'string') return linha
  return resto ? [resto, ...linha.slice(1)] : linha.slice(1)
}

function agrupar(itens: Item[]): Grupo[] {
  const grupos: Grupo[] = []
  const ultimo = () => grupos[grupos.length - 1]

  for (const item of itens) {
    if ('bloco' in item) {
      grupos.push({ tipo: 'mono', texto: item.bloco })
      continue
    }
    const linha = item.linha
    const inicio = typeof linha[0] === 'string' ? linha[0] : ''
    const cit = RE_CITACAO.exec(inicio)
    const lis = RE_LISTA.exec(inicio)
    const num = RE_NUMERADA.exec(inicio)
    const g = ultimo()

    if (cit) {
      const conteudo = semPrefixo(linha, cit[1]!)
      if (g?.tipo === 'citacao') g.linhas.push(conteudo)
      else grupos.push({ tipo: 'citacao', linhas: [conteudo] })
    } else if (lis) {
      const conteudo = semPrefixo(linha, lis[1]!)
      if (g?.tipo === 'lista' && !g.ordenada) g.itens.push(conteudo)
      else grupos.push({ tipo: 'lista', ordenada: false, inicio: 1, itens: [conteudo] })
    } else if (num) {
      const conteudo = semPrefixo(linha, num[2]!)
      if (g?.tipo === 'lista' && g.ordenada) g.itens.push(conteudo)
      else grupos.push({ tipo: 'lista', ordenada: true, inicio: Number(num[1]), itens: [conteudo] })
    } else if (g?.tipo === 'linhas') {
      g.linhas.push(linha)
    } else {
      grupos.push({ tipo: 'linhas', linhas: [linha] })
    }
  }
  return grupos
}

function renderizarGrupos(grupos: Grupo[]): ReactNode[] {
  return grupos.map((g, i) => {
    const k = `g${i}`
    switch (g.tipo) {
      case 'mono':
        return (
          <code key={k} className="my-1 block whitespace-pre-wrap rounded-[6px] bg-hover/70 px-2 py-1 font-mono text-[13px] leading-[18px]">
            {g.texto}
          </code>
        )
      case 'citacao':
        return (
          <blockquote key={k} className="my-0.5 border-l-[3px] border-borda-forte pl-2 text-texto-2">
            {juntarLinhas(g.linhas, k)}
          </blockquote>
        )
      case 'lista': {
        const itens = g.itens.map((pecas, j) => <li key={j}>{renderizarPecas(pecas, `${k}-${j}`)}</li>)
        return g.ordenada ? (
          <ol key={k} start={g.inicio} className="my-0.5 list-decimal pl-6">
            {itens}
          </ol>
        ) : (
          <ul key={k} className="my-0.5 list-disc pl-5">
            {itens}
          </ul>
        )
      }
      default:
        return <span key={k}>{juntarLinhas(g.linhas, k)}</span>
    }
  })
}

/** Linhas separadas por '\n' (o contêiner preserva as quebras). */
function juntarLinhas(linhas: Peca[][], k: string): ReactNode[] {
  const nos: ReactNode[] = []
  linhas.forEach((pecas, i) => {
    if (i > 0) nos.push('\n')
    nos.push(...renderizarPecas(pecas, `${k}-${i}`))
  })
  return nos
}

function renderizarPecas(pecas: Peca[], k: string): ReactNode[] {
  return pecas.flatMap((p, i): ReactNode[] =>
    typeof p === 'string'
      ? inline(p, `${k}-${i}`)
      : [
          <code key={`${k}-${i}`} className="font-mono text-[13px]">
            {p.mono}
          </code>,
        ],
  )
}

// ---------------------------------------------------------------------------------------------
// Etapa 3: inline (código, links, negrito, itálico, riscado).

const LETRA_OU_NUMERO = /[\p{L}\p{N}]/u
const ESPACO = /\s/
const MARCADORES = { '*': 'strong', _: 'em', '~': 's' } as const
type Marcador = keyof typeof MARCADORES

/** Sticky: casa a partir de `lastIndex`, sem copiar o resto do texto. */
const RE_LINK = /(?:https?:\/\/|www\.)[^\s<>"]+/iy
/** Pontuação no fim do link é do texto, não do endereço ("veja www.a.com."). */
const PONTUACAO_FINAL = /[.,;:!?)\]}'"*_~]+$/

const ehPalavra = (c: string | undefined) => c !== undefined && LETRA_OU_NUMERO.test(c)
const ehEspaco = (c: string | undefined) => c === undefined || ESPACO.test(c)

/** Endereço seguro para `href`: só http e https. `null` = não vira link. */
export function hrefSeguro(bruto: string): string | null {
  const comProtocolo = /^https?:\/\//i.test(bruto) ? bruto : `https://${bruto}`
  try {
    const url = new URL(comProtocolo)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (!url.hostname.includes('.')) return null
    return url.href
  } catch {
    return null
  }
}

/**
 * Fechamentos possíveis, numa passada de trás para frente: `proximo[m][j]` é a primeira posição ≥ j
 * onde o marcador `m` fecha (depois de um não-espaço e antes de fronteira), ou -1. Sem isto, cada
 * marcador aberto sem par varria o resto do texto (custo quadrático).
 */
function fechamentos(texto: string): Record<Marcador, Int32Array> {
  const n = texto.length
  const proximo = { '*': new Int32Array(n + 1), _: new Int32Array(n + 1), '~': new Int32Array(n + 1) }
  for (const m of Object.keys(proximo) as Marcador[]) proximo[m][n] = -1
  for (let j = n - 1; j >= 0; j--) {
    const c = texto[j]!
    for (const m of Object.keys(proximo) as Marcador[]) {
      const fecha = c === m && !ehEspaco(texto[j - 1]) && !ehPalavra(texto[j + 1])
      proximo[m][j] = fecha ? j : proximo[m][j + 1]!
    }
  }
  return proximo
}

function inline(texto: string, k: string): ReactNode[] {
  const nos: ReactNode[] = []
  let literal = ''
  const soltar = () => {
    if (literal) nos.push(literal)
    literal = ''
  }

  let proximo: Record<Marcador, Int32Array> | null = null
  // Fim do último `código` procurado sem sucesso: nenhuma crase depois dele fecha.
  let semCraseDepois = -1

  let i = 0
  while (i < texto.length) {
    const c = texto[i]!
    const antes = texto[i - 1]

    // `código` inline: nada formatado dentro.
    if (c === '`' && i > semCraseDepois) {
      const fim = texto.indexOf('`', i + 1)
      if (fim === -1) semCraseDepois = texto.length
      if (fim > i + 1) {
        soltar()
        nos.push(
          <code key={`${k}-${i}`} className="rounded-[4px] bg-hover px-1 py-px font-mono text-[13px]">
            {texto.slice(i + 1, fim)}
          </code>,
        )
        i = fim + 1
        continue
      }
    }

    // Link: só começa em fronteira de palavra.
    if ((c === 'h' || c === 'H' || c === 'w' || c === 'W') && !ehPalavra(antes)) {
      RE_LINK.lastIndex = i
      const m = RE_LINK.exec(texto)
      if (m) {
        const bruto = m[0].replace(PONTUACAO_FINAL, '')
        const href = bruto.length > 4 ? hrefSeguro(bruto) : null
        if (href) {
          soltar()
          nos.push(
            <a
              key={`${k}-${i}`}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="break-all text-primaria-texto underline underline-offset-2 hover:no-underline"
            >
              {bruto}
            </a>,
          )
          i += bruto.length
          continue
        }
        // Parece link mas não é endereço válido: fica literal inteiro (senão cada letra seguinte
        // tentaria de novo, varrendo o mesmo trecho).
        literal += m[0]
        i += m[0].length
        continue
      }
    }

    // *negrito*, _itálico_, ~riscado~: abre em fronteira, conteúdo começa e termina sem espaço.
    if (c in MARCADORES && !ehPalavra(antes) && !ehEspaco(texto[i + 1])) {
      proximo ??= fechamentos(texto)
      const fim = i + 2 <= texto.length ? proximo[c as Marcador][i + 2]! : -1
      if (fim > i + 1) {
        soltar()
        const Tag = MARCADORES[c as Marcador]
        nos.push(<Tag key={`${k}-${i}`}>{inline(texto.slice(i + 1, fim), `${k}-${i}`)}</Tag>)
        i = fim + 1
        continue
      }
    }

    literal += c
    i++
  }
  soltar()
  return nos
}
