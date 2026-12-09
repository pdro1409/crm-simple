import { describe, expect, it } from 'vitest'
import { conferirLigacao, criaCiclo, novoIdAresta, novoIdNo, paraFlow, paraGrafo } from './grafo-flow'
import type { Grafo } from './tipos'

const grafo: Grafo = {
  nos: [
    { id: 'gatilho', tipo: 'gatilho', config: { tipo: 'manual' }, posicao: { x: 0, y: 0 } },
    { id: 'espera', tipo: 'esperar_resposta', config: { quantidade: 2, unidade: 'dias' }, posicao: { x: 10.4, y: 150.6 } },
    { id: 'msg', tipo: 'enviar_mensagem', config: { tipo: 'texto', texto: 'Oi' }, posicao: { x: -150, y: 300 } },
    { id: 'tag', tipo: 'aplicar_tag', config: { tagId: 't1' }, posicao: { x: 150, y: 300 } },
  ],
  arestas: [
    { id: 'a1', origem: 'gatilho', saida: 'padrao', destino: 'espera' },
    { id: 'a2', origem: 'espera', saida: 'respondeu', destino: 'msg' },
  ],
}

describe('paraFlow / paraGrafo', () => {
  it('ida e volta preserva o grafo (posições arredondadas)', () => {
    const { nodes, edges } = paraFlow(grafo)
    const volta = paraGrafo(nodes, edges)
    expect(volta.arestas).toEqual(grafo.arestas)
    expect(volta.nos.map((n) => n.posicao)).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 151 },
      { x: -150, y: 300 },
      { x: 150, y: 300 },
    ])
    expect(volta.nos.map((n) => [n.id, n.tipo, n.config])).toEqual(grafo.nos.map((n) => [n.id, n.tipo, n.config]))
  })

  it('o gatilho não pode ser apagado; a saída vira o handle da aresta', () => {
    const { nodes, edges } = paraFlow(grafo)
    expect(nodes.find((n) => n.id === 'gatilho')?.deletable).toBe(false)
    expect(nodes.find((n) => n.id === 'msg')?.deletable).toBe(true)
    expect(edges[1]).toMatchObject({ source: 'espera', sourceHandle: 'respondeu', target: 'msg' })
  })

  it('nó sem posição ganha uma em coluna; lixo do banco é descartado', () => {
    const { nodes, edges } = paraFlow({
      nos: [
        { id: 'gatilho', tipo: 'gatilho', config: { tipo: 'lead_novo' } },
        { id: 'x', tipo: 'desconhecido', config: {} },
        { id: 'm', tipo: 'enviar_mensagem', config: {} },
      ],
      arestas: [
        { id: 'a', origem: 'gatilho', saida: 'padrao', destino: 'm' },
        { id: 'b', origem: 'gatilho', saida: 'padrao', destino: 'x' },
        { id: 'c', origem: 'm', saida: 'talvez', destino: 'gatilho' },
      ],
    })
    expect(nodes.map((n) => [n.id, n.position])).toEqual([
      ['gatilho', { x: 0, y: 0 }],
      ['m', { x: 0, y: 150 }],
    ])
    expect(edges.map((e) => e.id)).toEqual(['a'])
    expect(paraFlow(null)).toEqual({ nodes: [], edges: [] })
  })
})

describe('criaCiclo', () => {
  const arestas = [
    { origem: 'a', destino: 'b' },
    { origem: 'b', destino: 'c' },
    { origem: 'c', destino: 'd' },
  ]
  it('voltar para um passo anterior fecha ciclo', () => {
    expect(criaCiclo(arestas, 'd', 'a')).toBe(true)
    expect(criaCiclo(arestas, 'c', 'b')).toBe(true)
    expect(criaCiclo(arestas, 'a', 'a')).toBe(true)
  })
  it('seguir adiante ou juntar caminhos não fecha', () => {
    expect(criaCiclo(arestas, 'a', 'd')).toBe(false)
    expect(criaCiclo(arestas, 'd', 'e')).toBe(false)
  })
})

describe('conferirLigacao', () => {
  it('aceita ligação nova numa saída livre, inclusive juntando caminhos', () => {
    expect(conferirLigacao(grafo, { origem: 'espera', saida: 'nao_respondeu', destino: 'tag' })).toBe('ok')
    expect(conferirLigacao(grafo, { origem: 'tag', saida: null, destino: 'msg' })).toBe('ok')
  })
  it('recusa ciclo, saída ocupada, gatilho como destino, o próprio nó e saída que o tipo não tem', () => {
    expect(conferirLigacao(grafo, { origem: 'msg', saida: 'padrao', destino: 'espera' })).toBe('ciclo')
    expect(conferirLigacao(grafo, { origem: 'espera', saida: 'respondeu', destino: 'tag' })).toBe('ocupada')
    expect(conferirLigacao(grafo, { origem: 'msg', saida: 'padrao', destino: 'gatilho' })).toBe('gatilho')
    expect(conferirLigacao(grafo, { origem: 'msg', saida: 'padrao', destino: 'msg' })).toBe('mesmo_no')
    expect(conferirLigacao(grafo, { origem: 'msg', saida: 'sim', destino: 'tag' })).toBe('saida_invalida')
  })
})

describe('ids', () => {
  it('id de nó não repete os existentes e cabe em 64 caracteres', () => {
    const id = novoIdNo('esperar_horario_comercial', ['a'])
    expect(id).toMatch(/^esperar-horario-comercial-[a-z0-9]+$/)
    expect(id.length).toBeLessThanOrEqual(64)
    expect(novoIdAresta('x'.repeat(40), 'nao_respondeu', 'y'.repeat(40))).toHaveLength(64)
  })
})
