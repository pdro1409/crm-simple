import type { Edge, Node } from '@xyflow/react'
import { TIPOS_NO, ehSaida, saidasDoNo, type Config, type Grafo, type Saida, type TipoNo } from './tipos'

export type DadosNo = { tipo: TipoNo; config: Config }
export type NoFlow = Node<DadosNo, 'fluxo'>
export type ArestaFlow = Edge<{ saida: Saida }, 'fluxo'>

/** Distância vertical entre nós sem posição (rascunho criado pela API ou grafo antigo). */
const PASSO_Y = 150

/** Grafo da API → nós e arestas do React Flow. Ignora o que não reconhece (o rascunho pode estar incompleto). */
export function paraFlow(grafo: unknown): { nodes: NoFlow[]; edges: ArestaFlow[] } {
  const g = normalizarGrafo(grafo)
  const nodes: NoFlow[] = g.nos.map((n, i) => ({
    id: n.id,
    type: 'fluxo',
    position: n.posicao ? { x: n.posicao.x, y: n.posicao.y } : { x: 0, y: i * PASSO_Y },
    data: { tipo: n.tipo, config: n.config ?? {} },
    deletable: n.tipo !== 'gatilho',
  }))
  const edges: ArestaFlow[] = g.arestas.map((a) => ({
    id: a.id,
    type: 'fluxo',
    source: a.origem,
    sourceHandle: a.saida,
    target: a.destino,
    data: { saida: a.saida },
  }))
  return { nodes, edges }
}

/** Nós e arestas do React Flow → grafo no formato da API (posições arredondadas). */
export function paraGrafo(nodes: readonly NoFlow[], edges: readonly ArestaFlow[]): Grafo {
  return {
    nos: nodes.map((n) => ({
      id: n.id,
      tipo: n.data.tipo,
      config: n.data.config,
      posicao: { x: Math.round(n.position.x), y: Math.round(n.position.y) },
    })),
    arestas: edges.map((e) => ({
      id: e.id,
      origem: e.source,
      saida: saidaDaAresta(e),
      destino: e.target,
    })),
  }
}

export function saidaDaAresta(e: Pick<ArestaFlow, 'sourceHandle' | 'data'>): Saida {
  const s = e.sourceHandle ?? e.data?.saida ?? 'padrao'
  return ehSaida(s) ? s : 'padrao'
}

/** Aceita o JSON do banco e devolve só nós/arestas de formato válido. */
export function normalizarGrafo(grafo: unknown): Grafo {
  const g = (grafo ?? {}) as { nos?: unknown; arestas?: unknown }
  const nos = (Array.isArray(g.nos) ? g.nos : []).filter(
    (n): n is Grafo['nos'][number] =>
      typeof n === 'object' && n !== null && typeof n.id === 'string' && TIPOS_NO.includes(n.tipo),
  )
  const ids = new Set(nos.map((n) => n.id))
  const arestas = (Array.isArray(g.arestas) ? g.arestas : []).filter(
    (a): a is Grafo['arestas'][number] =>
      typeof a === 'object' &&
      a !== null &&
      typeof a.id === 'string' &&
      ids.has(a.origem) &&
      ids.has(a.destino) &&
      ehSaida(a.saida),
  )
  return { nos, arestas }
}

/** Ligar origem → destino fecha um ciclo? (o destino já alcança a origem, ou é o mesmo nó) */
export function criaCiclo(arestas: readonly { origem: string; destino: string }[], origem: string, destino: string): boolean {
  if (origem === destino) return true
  const filhos = new Map<string, string[]>()
  for (const a of arestas) {
    const l = filhos.get(a.origem) ?? []
    l.push(a.destino)
    filhos.set(a.origem, l)
  }
  const vistos = new Set<string>([destino])
  const pilha = [destino]
  while (pilha.length > 0) {
    const atual = pilha.pop()!
    for (const f of filhos.get(atual) ?? []) {
      if (f === origem) return true
      if (!vistos.has(f)) {
        vistos.add(f)
        pilha.push(f)
      }
    }
  }
  return false
}

export type ResultadoLigacao = 'ok' | 'ciclo' | 'ocupada' | 'gatilho' | 'mesmo_no' | 'saida_invalida'

/** Confere uma ligação nova: uma aresta por saída, nada chega ao gatilho, sem ciclo. */
export function conferirLigacao(
  grafo: Grafo,
  ligacao: { origem: string; saida: string | null | undefined; destino: string },
): ResultadoLigacao {
  const { origem, destino } = ligacao
  const saida = (ligacao.saida ?? 'padrao') as Saida
  if (origem === destino) return 'mesmo_no'
  const noOrigem = grafo.nos.find((n) => n.id === origem)
  const noDestino = grafo.nos.find((n) => n.id === destino)
  if (!noOrigem || !noDestino) return 'saida_invalida'
  if (!saidasDoNo(noOrigem.tipo, noOrigem.config).includes(saida)) return 'saida_invalida'
  if (noDestino.tipo === 'gatilho') return 'gatilho'
  if (grafo.arestas.some((a) => a.origem === origem && a.saida === saida)) return 'ocupada'
  if (criaCiclo(grafo.arestas, origem, destino)) return 'ciclo'
  return 'ok'
}

export const MENSAGEM_LIGACAO: Record<Exclude<ResultadoLigacao, 'ok'>, string> = {
  ciclo: 'Essa ligação criaria um ciclo: o fluxo voltaria para um passo anterior.',
  ocupada: 'Essa saída já está ligada. Apague a ligação atual para trocar.',
  gatilho: 'Nenhuma ligação pode chegar ao gatilho.',
  mesmo_no: 'Um passo não pode ligar nele mesmo.',
  saida_invalida: 'Essa ligação não é válida.',
}

/** Arestas que saem por uma saída que o nó não tem mais (ex.: opção do menu removida). */
export function arestasSemSaida<A extends { source: string; sourceHandle?: string | null }>(
  arestas: readonly A[],
  noId: string,
  tipo: TipoNo,
  config: Config,
): A[] {
  const validas = saidasDoNo(tipo, config)
  return arestas.filter((a) => a.source === noId && !validas.includes((a.sourceHandle ?? 'padrao') as Saida))
}

/** Id curto e único para um nó novo (até 64 caracteres, como a API exige). */
export function novoIdNo(tipo: TipoNo, existentes: Iterable<string>): string {
  const usados = new Set(existentes)
  for (;;) {
    const id = `${tipo.replace(/_/g, '-')}-${Math.random().toString(36).slice(2, 8)}`
    if (!usados.has(id)) return id
  }
}

export function novoIdAresta(origem: string, saida: Saida, destino: string): string {
  return `${origem}:${saida}:${destino}`.slice(0, 64)
}
