/**
 * Conferência de contraste dos tokens (WCAG 2.x) nos dois temas, lendo o próprio `index.css`.
 * Tema claro: `@theme` + `@theme static`, com a paleta do Tailwind (`tailwindcss/theme.css`, oklch).
 * Tema escuro: o mesmo, com o bloco `:root.dark` por cima.
 * Texto: ≥ 4,5:1 (AA). Elementos gráficos (ícone, barra, série de gráfico, foco): ≥ 3:1 (1.4.11).
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

type Rgba = [number, number, number, number]
type Tema = 'claro' | 'escuro'

const ler = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
const css = ler('../../index.css')
const paletaTw = ler('../../../node_modules/tailwindcss/theme.css')

/** Declarações `--nome: valor;` dos blocos que começam em `abertura` (chaves balanceadas). */
function declaracoes(fonte: string, abertura: RegExp): Map<string, string> {
  const mapa = new Map<string, string>()
  for (const m of fonte.matchAll(abertura)) {
    let i = m.index + m[0].length
    let nivel = 1
    const inicio = i
    while (nivel > 0 && i < fonte.length) {
      if (fonte[i] === '{') nivel++
      else if (fonte[i] === '}') nivel--
      i++
    }
    const corpo = fonte.slice(inicio, i - 1).replace(/\/\*[\s\S]*?\*\//g, '')
    for (const d of corpo.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) mapa.set(d[1]!, d[2]!.trim())
  }
  return mapa
}

const paleta = declaracoes(paletaTw, /@theme[^{]*\{/g)
const claro = declaracoes(css, /@theme(?: static)?\s*\{/g)
const escuro = declaracoes(css, /:root\.dark\s*\{/g)

function valorBruto(nome: string, tema: Tema): string {
  const v = (tema === 'escuro' ? escuro.get(nome) : undefined) ?? claro.get(nome) ?? paleta.get(nome)
  if (!v) throw new Error(`token sem valor: ${nome}`)
  return v
}

/** Divide os argumentos de uma função CSS no nível de cima (ignora vírgulas dentro de parênteses). */
function argumentos(s: string): string[] {
  const partes: string[] = []
  let nivel = 0
  let atual = ''
  for (const c of s) {
    if (c === '(') nivel++
    if (c === ')') nivel--
    if (c === ',' && nivel === 0) {
      partes.push(atual.trim())
      atual = ''
    } else atual += c
  }
  partes.push(atual.trim())
  return partes
}

const linParaSrgb = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055)
const limitar = (x: number) => Math.min(1, Math.max(0, x))

function oklch(l: number, c: number, h: number): [number, number, number] {
  const a = c * Math.cos((h * Math.PI) / 180)
  const b = c * Math.sin((h * Math.PI) / 180)
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  const r = 4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_
  const g = -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_
  const bl = -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_
  return [limitar(linParaSrgb(r)) * 255, limitar(linParaSrgb(g)) * 255, limitar(linParaSrgb(bl)) * 255]
}

/** Avalia o valor de um token em RGBA (sRGB 0–255, alfa 0–1). */
function cor(expr: string, tema: Tema): Rgba {
  const e = expr.trim()
  if (e === 'transparent') return [0, 0, 0, 0]
  let m = /^var\((--[\w-]+)\)$/.exec(e)
  if (m) return cor(valorBruto(m[1]!, tema), tema)
  m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(e)
  if (m) {
    const h = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join('') : m[1]!
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1]
  }
  m = /^rgb\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\s*\)$/.exec(e)
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] ? Number(m[4]) : 1]
  m = /^oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+|none)\s*\)$/.exec(e)
  if (m) return [...oklch(Number(m[1]) / 100, Number(m[2]), m[3] === 'none' ? 0 : Number(m[3])), 1]
  m = /^color-mix\((.*)\)$/.exec(e)
  if (m) {
    const [, a, b] = argumentos(m[1]!)
    const pct = (s: string) => /\s([\d.]+)%$/.exec(s)
    const pa = pct(a!)
    const pb = pct(b!)
    const fa = pa ? Number(pa[1]) / 100 : pb ? 1 - Number(pb[1]) / 100 : 0.5
    const ca = cor(a!.replace(/\s[\d.]+%$/, ''), tema)
    const cb = cor(b!.replace(/\s[\d.]+%$/, ''), tema)
    // Mistura com alfa pré-multiplicado (como o navegador).
    const alfa = ca[3] * fa + cb[3] * (1 - fa)
    if (alfa === 0) return [0, 0, 0, 0]
    const canal = (i: number) => (ca[i]! * ca[3] * fa + cb[i]! * cb[3] * (1 - fa)) / alfa
    return [canal(0), canal(1), canal(2), alfa]
  }
  throw new Error(`valor de cor não suportado: ${e}`)
}

/** Compõe `frente` (com alfa) sobre `fundo` opaco. */
function sobre(frente: Rgba, fundo: Rgba): Rgba {
  const a = frente[3]
  return [0, 1, 2].map((i) => frente[i]! * a + fundo[i]! * (1 - a)).concat(1) as Rgba
}

function luminancia([r, g, b]: Rgba): number {
  const lin = (c: number) => {
    const x = c / 255
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function contraste(a: Rgba, b: Rgba): number {
  const [l1, l2] = [luminancia(a), luminancia(b)].sort((x, y) => y - x)
  return (l1! + 0.05) / (l2! + 0.05)
}

/** Fundo em camadas: a última sobre a anterior, a primeira opaca (ou sobre `superficie`). */
function fundo(camadas: string[], tema: Tema): Rgba {
  return camadas.reduce<Rgba>((acc, c) => sobre(cor(c, tema), acc), cor('var(--color-superficie)', tema))
}

const t = (nome: string) => `var(--color-${nome})`

type Par = { frente: string; fundo: string[]; minimo: number; rotulo: string }
const texto = (frente: string, ...fundos: string[]): Par => ({
  frente: t(frente),
  fundo: fundos.map(t),
  minimo: 4.5,
  rotulo: `${frente} sobre ${fundos.join(' + ')}`,
})
const grafico = (frente: string, ...fundos: string[]): Par => ({ ...texto(frente, ...fundos), minimo: 3 })

const SUPERFICIES = ['fundo', 'superficie', 'superficie-2', 'hover']
const TAGS = ['cinza', 'vermelho', 'laranja', 'amarelo', 'verde', 'azul', 'roxo', 'rosa']
const ETAPAS = ['azul', 'violeta', 'ambar', 'ciano', 'rosa', 'indigo', 'laranja', 'teal', 'roxo', 'celeste', 'verde', 'vermelho']

/** Texto na cor da etapa (`corEscura` de features/funil/cores-etapa.ts) sobre o fundo dela (`corTransparente`). */
const textoEtapa = (nome: string, pctFundo: number, base: string): Par => ({
  frente: `color-mix(in srgb, var(--color-etapa-${nome}) 72%, var(--color-etapa-texto-mistura))`,
  fundo: [t(base), `color-mix(in srgb, var(--color-etapa-${nome}) ${pctFundo}%, transparent)`],
  minimo: 4.5,
  rotulo: `texto da etapa ${nome} sobre ${pctFundo}% em ${base}`,
})

const PARES: Par[] = [
  ...SUPERFICIES.flatMap((s) => [texto('texto', s), texto('texto-2', s), texto('texto-3', s)]),
  texto('texto', 'selecionado'),
  texto('texto-2', 'selecionado'),
  texto('primaria-texto', 'superficie'),
  texto('primaria-texto', 'primaria-suave'),
  texto('primaria-texto', 'primaria-suave-2'),
  // Traço da marca (texto, ícone, borda) sobre as superfícies; o preenchimento `primaria` leva texto branco.
  ...[...SUPERFICIES, 'primaria-suave'].map((s) => texto('primaria-traco', s)),
  texto('primaria-traco-hover', 'superficie'),
  grafico('primaria', 'superficie'),
  texto('sobre-primaria', 'primaria'),
  texto('sobre-primaria', 'primaria-hover'),
  texto('sobre-primaria', 'perigo'),
  texto('sobre-primaria', 'perigo-hover'),
  grafico('sobre-primaria', 'sucesso'),
  texto('perigo-texto', 'superficie'),
  texto('perigo-texto', 'perigo-suave'),
  ...[...SUPERFICIES, 'perigo-suave'].map((s) => texto('perigo-traco', s)),
  grafico('perigo', 'superficie'),
  grafico('sucesso', 'superficie'),
  texto('sucesso-texto', 'sucesso-suave'),
  texto('aviso-texto', 'aviso-suave'),
  texto('texto', 'nota'),
  texto('nota-texto', 'nota'),
  texto('nota-mencao', 'nota'),
  texto('sobre-dica', 'dica'),
  texto('texto', 'chat-pilula'),
  texto('texto-2', 'chat-pilula'),
  // Texto solto sobre o papel de parede do chat (cabeçalho do grupo); a textura a 6–8% fica de fora da conta.
  texto('texto', 'chat-fundo'),
  texto('chat-texto-2', 'chat-fundo'),
  texto('texto', 'bolha-entrada'),
  texto('texto', 'bolha-saida'),
  texto('bolha-meta', 'bolha-entrada'),
  texto('bolha-meta', 'bolha-saida'),
  grafico('lida', 'bolha-saida'),
  grafico('lida', 'superficie'),
  grafico('audio-destaque', 'bolha-entrada'),
  grafico('audio-destaque-saida', 'bolha-saida'),
  texto('sobre-audio-pilula', 'audio-pilula'),
  texto('marca-texto', 'marca-fundo'),
  texto('sobre-marca', 'marca-fundo'),
  texto('texto', 'superficie'),
  ...TAGS.map((c) => texto(`tag-${c}-texto`, `tag-${c}-fundo`)),
  ...ETAPAS.map((e) => grafico(`etapa-${e}`, 'superficie')),
  ...ETAPAS.map((e) => textoEtapa(e, 9, 'superficie')),
  ...ETAPAS.map((e) => textoEtapa(e, 12, 'superficie')),
  ...ETAPAS.map((e) => textoEtapa(e, 0, 'bolha-entrada')),
  ...ETAPAS.map((e) => textoEtapa(e, 0, 'chat-fundo')),
  ...['serie-1', 'serie-2', 'serie-3'].map((s) => grafico(s, 'superficie')),
  grafico('foco', 'superficie'),
  grafico('foco', 'fundo'),
  grafico('etapa-normal', 'superficie'),
  grafico('etapa-ganho', 'superficie'),
  grafico('etapa-perdido', 'superficie'),
]

/**
 * Pares que já ficavam abaixo do mínimo no tema claro antes do tema escuro (decisões antigas do DESIGN.md);
 * ficam registrados aqui para não esconder nada, e o escuro não tem exceção.
 */
const EXCECOES_CLARO = new Set<string>([
  'texto-3 sobre fundo', // zinc-500 sobre zinc-100: 4,39:1
  'texto-3 sobre hover', // idem
  // `text-perigo` (red-600) já era usado assim antes de virar `perigo-traco`: 4,33:1 / 4,36:1.
  'perigo-traco sobre fundo',
  'perigo-traco sobre hover',
  'perigo-traco sobre perigo-suave',
  'etapa-ganho sobre superficie', // green-500 (ponto/barra ao lado do nome da etapa): 2,22:1
  'etapa-perdido sobre superficie', // red-400: 2,89:1
])

function medir(tema: Tema) {
  return PARES.map((p) => ({ ...p, valor: contraste(sobre(cor(p.frente, tema), fundo(p.fundo, tema)), fundo(p.fundo, tema)) }))
}

describe('contraste dos tokens', () => {
  it('lê os dois temas do index.css', () => {
    expect(claro.get('--color-superficie')).toBe('#ffffff')
    expect(escuro.get('--color-fundo')).toBe('#09090b')
  })

  it.each<Tema>(['claro', 'escuro'])('tema %s: pares principais passam AA', (tema) => {
    const falhas = medir(tema)
      .filter((p) => p.valor < p.minimo && !(tema === 'claro' && EXCECOES_CLARO.has(p.rotulo)))
      .map((p) => `${p.rotulo}: ${p.valor.toFixed(2)} (mín. ${p.minimo})`)
    expect(falhas).toEqual([])
  })

  it('a paleta escura redefine todo token de cor do tema claro que não deriva de outro', () => {
    const derivados = [...claro].filter(([, v]) => /^var\(--color-(?!zinc|blue|green|red|amber|orange|yellow|violet|pink|teal)/.test(v))
    const nomesDerivados = new Set(derivados.map(([n]) => n))
    const faltam = [...claro.keys()].filter(
      (n) => n.startsWith('--color-') && !nomesDerivados.has(n) && !escuro.has(n) && !SEM_VERSAO_ESCURA.has(n),
    )
    expect(faltam).toEqual([])
  })
})

/** Tokens de cor que valem igual nos dois temas, de propósito. */
const SEM_VERSAO_ESCURA = new Set<string>(['--color-audio-anel'])

// Tabela para a revisão: `PRINT_CONTRASTE=1 pnpm --filter web exec vitest run src/features/tema/contraste.test.ts --silent=false`
if (process.env.PRINT_CONTRASTE) {
  for (const tema of ['claro', 'escuro'] as const) {
    console.log(`\n== ${tema} ==`)
    for (const p of medir(tema)) console.log(`${p.valor.toFixed(2).padStart(6)}  ${p.valor >= p.minimo ? 'ok ' : 'XX '} ${p.rotulo}`)
  }
}
