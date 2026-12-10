import { useEffect, useRef } from 'react'
import { useQueryClient, type InfiniteData, type QueryClient, type QueryKey } from '@tanstack/react-query'
import { useRealtime } from '@/lib/realtime'
import { CHAVE_PRODUTOS } from '../config/hooks-produtos'
import { PREFIXO_COLUNAS } from './hooks-quadro'

/**
 * Realtime das tabelas do card do negócio (docs/plano-card-negocio.md): produtos, itens, atividades,
 * campos do funil e valores dos campos. O quadro (`useQuadroTempoReal`) continua cuidando de `negocios`;
 * o valor que muda pela soma dos itens chega por lá (UPDATE em `negocios`).
 */

/** Prefixo das consultas de campos do funil (`[PREFIXO_CAMPOS_FUNIL, funilId]`). */
export const PREFIXO_CAMPOS_FUNIL = 'funil-campos'

/** Consultas do painel e dos popovers do negócio: `['negocio', id]`, `['negocio-itens', id]`, `['negocio-atividades', id]`… */
function ehDetalheNegocio(chave: QueryKey, negocioId?: string): boolean {
  const k = chave[0]
  if (typeof k !== 'string' || !(k === 'negocio' || k.startsWith('negocio-'))) return false
  return negocioId === undefined || chave[1] === negocioId
}

/** Recarrega o que o painel/popover do negócio mostra; sem `negocioId`, de todos os negócios abertos. */
export function invalidarDetalhesNegocio(qc: QueryClient, negocioId?: string) {
  void qc.invalidateQueries({ predicate: (q) => ehDetalheNegocio(q.queryKey, negocioId) })
}

type PaginaComIds = { itens: { id: string }[] }

function negocioNoQuadro(qc: QueryClient, id: string): boolean {
  return qc
    .getQueriesData<InfiniteData<PaginaComIds>>({ queryKey: [PREFIXO_COLUNAS] })
    .some(([, d]) => d?.pages.some((p) => p.itens?.some((n) => n.id === id)))
}

type Linha = { id?: string; negocio_id?: string; funil_id?: string }

/**
 * Consultas em cache cujo dado contém um objeto com esse `id`. O DELETE do Realtime chega a todo assinante (de
 * qualquer conta) só com a chave primária: id que não está em cache não é desta tela e é ignorado, para que exclusões
 * de outras contas não recarreguem o quadro de todo mundo.
 */
function consultasComId(qc: QueryClient, id: string, aceita: (chave: QueryKey) => boolean): QueryKey[] {
  const alvo = `"id":${JSON.stringify(id)}`
  return qc
    .getQueryCache()
    .findAll({ predicate: (q) => aceita(q.queryKey) && q.state.data !== undefined })
    .filter((q) => JSON.stringify(q.state.data).includes(alvo))
    .map((q) => q.queryKey)
}
const ehColuna = (k: QueryKey) => k[0] === PREFIXO_COLUNAS

/**
 * Assina as tabelas novas e invalida, com atraso de 500 ms para juntar rajadas:
 * - itens, atividades e valores de campo: as colunas do quadro (se o negócio está nelas ou não dá para saber)
 *   e o painel/popovers do negócio;
 * - produtos: o catálogo, o quadro (nome do produto no card) e o painel;
 * - campos do funil: os campos daquele funil, o quadro e o painel.
 * `quadro = false` (telas sem quadro, ex.: Mensagens com o painel aberto) não mexe nas colunas.
 */
export function useCardNegocioTempoReal({ ativo = true, quadro = true }: { ativo?: boolean; quadro?: boolean } = {}) {
  const qc = useQueryClient()
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const pendente = useRef({ colunas: false, produtos: false, negocios: new Set<string>(), todosNegocios: false, funis: new Set<string>() })
  useEffect(() => () => clearTimeout(timer.current), [])

  const aplicar = () => {
    const p = pendente.current
    pendente.current = { colunas: false, produtos: false, negocios: new Set(), todosNegocios: false, funis: new Set() }
    if (quadro && p.colunas) void qc.invalidateQueries({ queryKey: [PREFIXO_COLUNAS] })
    if (p.produtos) void qc.invalidateQueries({ queryKey: CHAVE_PRODUTOS })
    for (const f of p.funis) void qc.invalidateQueries({ queryKey: [PREFIXO_CAMPOS_FUNIL, f] })
    if (p.todosNegocios) invalidarDetalhesNegocio(qc)
    else for (const n of p.negocios) invalidarDetalhesNegocio(qc, n)
  }
  const agendar = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(aplicar, 500)
  }
  const marcarFunisEmCache = () => {
    for (const q of qc.getQueryCache().findAll({ queryKey: [PREFIXO_CAMPOS_FUNIL] })) {
      if (typeof q.queryKey[1] === 'string') pendente.current.funis.add(q.queryKey[1])
    }
  }
  const tudo = () => {
    pendente.current.colunas = true
    pendente.current.produtos = true
    pendente.current.todosNegocios = true
    marcarFunisEmCache()
    agendar()
  }

  /** Itens, atividades e valores de campo: linha com `negocio_id` (DELETE de item/atividade só traz o `id`). */
  const aoMudarDoNegocio = (p: { eventType: string; new: unknown; old: unknown }) => {
    const linha = (p.eventType === 'DELETE' ? p.old : p.new) as Linha
    const id = linha?.negocio_id
    if (!id) {
      // DELETE de item/atividade: só o id do filho. Age só se ele está no quadro ou num painel aberto.
      if (!linha?.id) return
      const chaves = consultasComId(qc, linha.id, (k) => ehColuna(k) || ehDetalheNegocio(k))
      if (chaves.length === 0) return
      for (const k of chaves) {
        if (ehColuna(k)) pendente.current.colunas = true
        else if (typeof k[1] === 'string') pendente.current.negocios.add(k[1])
      }
    } else {
      if (negocioNoQuadro(qc, id)) pendente.current.colunas = true
      pendente.current.negocios.add(id)
    }
    agendar()
  }
  const aoMudarProduto = (p: { eventType: string; old: unknown }) => {
    if (p.eventType === 'DELETE') {
      const id = (p.old as Linha)?.id
      if (!id || consultasComId(qc, id, (k) => k[0] === CHAVE_PRODUTOS[0]).length === 0) return
    }
    pendente.current.produtos = true
    pendente.current.colunas = true
    pendente.current.todosNegocios = true
    agendar()
  }
  const aoMudarCampo = (p: { eventType: string; new: unknown; old: unknown }) => {
    const linha = (p.eventType === 'DELETE' ? p.old : p.new) as Linha
    if (linha?.funil_id) pendente.current.funis.add(linha.funil_id)
    else {
      // DELETE: só o id. Age só se o campo está nos campos de algum funil em cache.
      const chaves = linha?.id ? consultasComId(qc, linha.id, (k) => k[0] === PREFIXO_CAMPOS_FUNIL) : []
      if (chaves.length === 0) return
      for (const k of chaves) if (typeof k[1] === 'string') pendente.current.funis.add(k[1])
    }
    pendente.current.colunas = true
    pendente.current.todosNegocios = true
    agendar()
  }

  const opcoes = { ativo, aoReconectar: tudo }
  useRealtime('negocio_itens', aoMudarDoNegocio, opcoes)
  useRealtime('negocio_atividades', aoMudarDoNegocio, opcoes)
  useRealtime('negocio_campo_valores', aoMudarDoNegocio, opcoes)
  useRealtime('produtos', aoMudarProduto, opcoes)
  useRealtime('funil_campos', aoMudarCampo, opcoes)
}
