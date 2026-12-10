import { dataCompleta, horaCurta } from '@/lib/formato'
import { formatarBRL, somarValores } from './formato'

/** CNPJ mascarado tem "/" (`11.222.333/0001-81`): selo Empresa. CPF ou sem documento: Pessoa. */
export function ehEmpresa(documentoMascarado: string | null | undefined): boolean {
  return Boolean(documentoMascarado?.includes('/'))
}

type ItemComProduto = { quantidade: number; preco: number; produto: { nome: string } | null }

/** Link sob o nome: "Sem produto", "Plano anual" ou "Plano anual +2" (primeiro item por ordem de inclusão). */
export function rotuloProdutos(itens: readonly ItemComProduto[] | undefined): string {
  if (!itens || itens.length === 0) return 'Sem produto'
  const nome = itens[0]!.produto?.nome ?? 'Produto'
  return itens.length > 1 ? `${nome} +${itens.length - 1}` : nome
}

/** Quantidade × preço, em centavos (sem erro de ponto flutuante). */
export function subtotal(item: Pick<ItemComProduto, 'quantidade' | 'preco'>): number {
  return Math.round(item.quantidade * Math.round(Number(item.preco) * 100)) / 100
}

export function totalItens(itens: readonly Pick<ItemComProduto, 'quantidade' | 'preco'>[]): number {
  return somarValores(itens.map(subtotal))
}

const dois = (n: number) => String(n).padStart(2, '0')

function diaLocal(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

/** "hoje 14:00", "amanhã 09:30", "ontem 18:00", "12/12 14:00" ou "12/12/27 14:00". */
export function rotuloVencimento(venceEm: string, agora: Date): string {
  const d = new Date(venceEm)
  if (Number.isNaN(d.getTime())) return ''
  const dias = Math.round((diaLocal(d) - diaLocal(agora)) / 86_400_000)
  const hora = horaCurta(d)
  if (dias === 0) return `hoje ${hora}`
  if (dias === 1) return `amanhã ${hora}`
  if (dias === -1) return `ontem ${hora}`
  const data = `${dois(d.getDate())}/${dois(d.getMonth() + 1)}`
  return d.getFullYear() === agora.getFullYear() ? `${data} ${hora}` : `${data}/${String(d.getFullYear()).slice(2)} ${hora}`
}

export function atrasada(venceEm: string, agora: Date): boolean {
  return new Date(venceEm).getTime() < agora.getTime()
}

type AtividadeOrdenavel = { id: string; vence_em: string; feita_em: string | null }

/** Pendentes primeiro (vence antes, antes), depois as feitas (feita por último, antes). */
export function ordenarAtividades<A extends AtividadeOrdenavel>(lista: readonly A[]): A[] {
  const pendentes = lista.filter((a) => !a.feita_em).sort((a, b) => a.vence_em.localeCompare(b.vence_em))
  const feitas = lista.filter((a) => a.feita_em).sort((a, b) => (b.feita_em ?? '').localeCompare(a.feita_em ?? ''))
  return [...pendentes, ...feitas]
}

/** Data (`AAAA-MM-DD`) e hora (`HH:mm`) locais → ISO; `null` se inválidas. */
export function venceEmDe(data: string, hora: string): string | null {
  const md = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data)
  const mh = /^(\d{2}):(\d{2})$/.exec(hora)
  if (!md || !mh) return null
  const [a, m, d] = [Number(md[1]), Number(md[2]), Number(md[3])]
  const [h, min] = [Number(mh[1]), Number(mh[2])]
  if (h > 23 || min > 59) return null
  const r = new Date(a, m - 1, d, h, min)
  if (r.getFullYear() !== a || r.getMonth() !== m - 1 || r.getDate() !== d) return null
  return r.toISOString()
}

/** Sugestão da nova atividade: a próxima hora cheia (pode cair amanhã). */
export function padraoNovaAtividade(agora: Date): { data: string; hora: string } {
  const d = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate(), agora.getHours() + 1, 0)
  return { data: `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`, hora: `${dois(d.getHours())}:00` }
}

/* ---------- Campos adicionais ---------- */

export type TipoCampo = 'texto' | 'numero' | 'data' | 'lista' | 'sim_nao'
export type ValorJson = string | number | boolean

const numeroBR = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 6 })

/** Número digitado: "1.234,5", "1234.5", "-3". Vazio → `null`; inválido → `undefined`. */
export function lerNumero(texto: string): number | null | undefined {
  const t = texto.replace(/\s/g, '')
  if (!t) return null
  let normal: string
  if (t.includes(',')) {
    if (!/^-?(\d{1,3}(\.\d{3})*|\d+)(,\d+)?$/.test(t)) return undefined
    normal = t.replace(/\./g, '').replace(',', '.')
  } else if (/^-?\d{1,3}(\.\d{3}){2,}$/.test(t)) {
    normal = t.replace(/\./g, '')
  } else {
    if (!/^-?\d+(\.\d+)?$/.test(t)) return undefined
    normal = t
  }
  const n = Number(normal)
  return Number.isFinite(n) ? n : undefined
}

/** Número no campo de edição: "1234,5". */
export function numeroParaEdicao(v: number): string {
  return String(v).replace('.', ',')
}

/** Valor do campo para leitura: texto, "1.234,5", "12/03/2026", opção, "Sim"/"Não". */
export function textoDoValor(tipo: string, valor: ValorJson | null | undefined): string {
  if (valor === null || valor === undefined || valor === '') return ''
  if (tipo === 'sim_nao') return valor === true ? 'Sim' : valor === false ? 'Não' : String(valor)
  if (tipo === 'numero' && typeof valor === 'number') return numeroBR.format(valor)
  if (tipo === 'data' && typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    return dataCompleta(new Date(`${valor}T12:00:00`))
  }
  return String(valor)
}

/** Valor de lista que não está mais entre as opções (opção tirada depois). */
export function foraDaLista(opcoes: readonly string[] | null, valor: ValorJson | null | undefined): boolean {
  return typeof valor === 'string' && valor !== '' && !(opcoes ?? []).includes(valor)
}

export { formatarBRL }
