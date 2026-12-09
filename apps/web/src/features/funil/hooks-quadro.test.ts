import { describe, expect, it } from 'vitest'
import {
  chaveColuna,
  conversaMaisRecente,
  estadoDoQuadro,
  filtroBuscaLeads,
  moverNoCache,
  porNoTopo,
  SEM_FILTROS,
  temFiltro,
  type CardLead,
} from './hooks-quadro'

const card = (id: string, etapa: string): CardLead => ({
  id,
  nome: id,
  telefone: '5511999999999',
  etapa_id: etapa,
  funil_id: 'f',
  ultima_mensagem_em: null,
  lead_tags: [],
  foto_path: null,
  conversas: [],
})

const conversa = (id: string, previa: string | null, em: string | null, responsavel: string | null = null) => ({
  id,
  conexao_id: null,
  previa,
  ultima_mensagem_em: em,
  responsavel_id: responsavel,
})

describe('moverNoCache', () => {
  it('tira da origem, põe no topo do destino e ajusta totais', () => {
    const origem = { pages: [{ itens: [card('a', 'e1'), card('b', 'e1')], total: 2 }], pageParams: [0] }
    const destino = { pages: [{ itens: [card('c', 'e2')], total: 1 }], pageParams: [0] }
    const r = moverNoCache(origem, destino, 'a', 'e2')
    expect(r.origem?.pages[0]?.itens.map((l) => l.id)).toEqual(['b'])
    expect(r.origem?.pages[0]?.total).toBe(1)
    expect(r.destino?.pages[0]?.itens.map((l) => l.id)).toEqual(['a', 'c'])
    expect(r.destino?.pages[0]?.itens[0]?.etapa_id).toBe('e2')
    expect(r.destino?.pages[0]?.total).toBe(2)
  })

  it('card desconhecido não muda nada', () => {
    const origem = { pages: [{ itens: [card('a', 'e1')], total: 1 }], pageParams: [0] }
    const r = moverNoCache(origem, undefined, 'x', 'e2')
    expect(r.origem).toBe(origem)
  })
})

describe('porNoTopo', () => {
  it('vai para outro funil: troca etapa e funil, sem duplicar', () => {
    const destino = { pages: [{ itens: [card('a', 'x1'), card('c', 'x1')], total: 2 }], pageParams: [0] }
    const r = porNoTopo(destino, card('a', 'e1'), 'x1', 'f2')
    expect(r?.pages[0]?.itens.map((l) => [l.id, l.etapa_id, l.funil_id])).toEqual([
      ['a', 'x1', 'f2'],
      ['c', 'x1', 'f'],
    ])
  })

  it('coluna sem cache fica sem cache', () => {
    expect(porNoTopo(undefined, card('a', 'e1'), 'x1')).toBeUndefined()
  })
})

describe('conversaMaisRecente', () => {
  it('escolhe a de última mensagem mais nova', () => {
    expect(
      conversaMaisRecente({
        conversas: [
          conversa('1', 'a', '2026-12-01T10:00:00Z', 'u1'),
          conversa('2', 'b', '2026-12-02T10:00:00Z', 'u2'),
          conversa('3', null, null),
        ],
      })?.responsavel_id,
    ).toBe('u2')
    expect(conversaMaisRecente({ conversas: [] })).toBeNull()
  })
})

describe('chaveColuna', () => {
  it('a busca entra na chave, saneada, junto com os filtros e a ordem', () => {
    expect(chaveColuna('e1', SEM_FILTROS)).toEqual(['funil-leads', 'e1', '', null, null, null, null, 'recentes', true])
    expect(
      chaveColuna(
        'e1',
        { ...SEM_FILTROS, tagId: 't1', busca: '  Maria   Aparecida ', responsavel: 'u1', conexaoId: 'c1', semInteracaoDias: 7 },
        'antigos',
        false,
      ),
    ).toEqual(['funil-leads', 'e1', 'Maria Aparecida', 'u1', 't1', 'c1', 7, 'antigos', false])
  })

  it('buscas diferentes geram chaves diferentes; a etapa filtrada não entra (só esconde colunas)', () => {
    expect(chaveColuna('e1', { ...SEM_FILTROS, busca: 'Ana' })).not.toEqual(chaveColuna('e1', { ...SEM_FILTROS, busca: 'Bruno' }))
    expect(chaveColuna('e1', { ...SEM_FILTROS, etapaId: 'e1' })).toEqual(chaveColuna('e1', SEM_FILTROS))
  })

  it('o prefixo continua o mesmo (Realtime invalida por ele)', () => {
    expect(chaveColuna('e1', { ...SEM_FILTROS, tagId: 't9', busca: 'x' })[0]).toBe('funil-leads')
  })
})

describe('filtroBuscaLeads', () => {
  it('sem termo não filtra', () => {
    expect(filtroBuscaLeads('')).toBeNull()
    expect(filtroBuscaLeads('  ,() ')).toBeNull()
  })

  it('nome com acento e espaços', () => {
    expect(filtroBuscaLeads(' Maria Aparecida ')).toBe('nome.ilike.*Maria Aparecida*')
  })

  it('telefone formatado procura também pelos dígitos', () => {
    expect(filtroBuscaLeads('(11) 98765-0001')).toBe('nome.ilike.*11 98765-0001*,telefone.like.*11987650001*')
  })

  it('tira os caracteres que quebram o `or` do PostgREST', () => {
    expect(filtroBuscaLeads('ana,telefone.eq.1')).toBe('nome.ilike.*ana telefone eq 1*,email.ilike.*anatelefone_eq_1*')
  })

  it('acha por e-mail (o ponto vira o curinga "_") e pelo id do lead achado pelo CPF', () => {
    expect(filtroBuscaLeads('maria@example.test')).toBe('nome.ilike.*maria@example test*,email.ilike.*maria@example_test*')
    const id = '00000000-0000-0000-0000-000000000001'
    // Texto que é CPF/CNPJ não vira filtro de nome: o id do lead achado pela API e o telefone com os dígitos.
    expect(filtroBuscaLeads('384.719.265-55', id)).toBe(`id.eq.${id},telefone.like.*38471926555*`)
    expect(filtroBuscaLeads('11.222.333/0001-81', id)).toBe(`id.eq.${id},telefone.like.*11222333000181*`)
    // Sem lead achado (ou ainda buscando), só o telefone: um celular que bate com o DV continua achado.
    expect(filtroBuscaLeads('38471926555')).toBe('telefone.like.*38471926555*')
    expect(filtroBuscaLeads('11987654374')).toBe('telefone.like.*11987654374*')
    expect(filtroBuscaLeads('', 'nao-e-uuid')).toBeNull()
  })
})

describe('estadoDoQuadro', () => {
  const comBusca = { ...SEM_FILTROS, busca: 'Fernanda' }
  const comTag = { ...SEM_FILTROS, tagId: 't-orcamento' }
  const comResponsavel = { ...SEM_FILTROS, responsavel: 'u-carla' }

  it('alguma coluna com lead', () => {
    expect(estadoDoQuadro([0, 3, null], SEM_FILTROS)).toBe('com-leads')
  })

  it('espera todas as colunas antes de declarar vazio', () => {
    expect(estadoDoQuadro([0, null, 0], SEM_FILTROS)).toBe('carregando')
    expect(estadoDoQuadro([0, undefined], SEM_FILTROS)).toBe('carregando')
    expect(estadoDoQuadro([], SEM_FILTROS)).toBe('carregando')
  })

  it('tudo zero sem filtro: funil vazio', () => {
    expect(estadoDoQuadro([0, 0, 0, 0], SEM_FILTROS)).toBe('funil-vazio')
  })

  it('tudo zero com busca ou tag: nada encontrado', () => {
    expect(estadoDoQuadro([0, 0, 0, 0], comBusca)).toBe('nada-encontrado')
    expect(estadoDoQuadro([0, 0, 0, 0], comTag)).toBe('nada-encontrado')
    expect(estadoDoQuadro([0, 0], comResponsavel)).toBe('nada-encontrado')
  })

  it('busca só com espaços não conta como filtro', () => {
    expect(temFiltro({ ...SEM_FILTROS, busca: '   ' })).toBe(false)
    expect(estadoDoQuadro([0, 0], { ...SEM_FILTROS, busca: '   ' })).toBe('funil-vazio')
  })
})
