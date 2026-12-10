import { describe, expect, it } from 'vitest'
import {
  chaveColuna,
  conversaMaisRecente,
  estadoDoQuadro,
  filtroBuscaLeads,
  linhaParaCard,
  moverNoCache,
  porNoLugar,
  SEM_FILTROS,
  temFiltro,
  type CardNegocio,
} from './hooks-quadro'

const card = (id: string, etapa: string, extra: Partial<CardNegocio> = {}): CardNegocio => ({
  id,
  lead_id: id,
  etapa_id: etapa,
  funil_id: 'f',
  titulo: null,
  valor: null,
  ultima_mensagem_em: null,
  lead: { id, nome: id, telefone: '5511999999999', ultima_mensagem_em: null, lead_tags: [], foto_path: null, conversas: [] },
  ...extra,
})

const conversa = (id: string, previa: string | null, em: string | null, responsavel: string | null = null) => ({
  id,
  conexao_id: null,
  previa,
  ultima_mensagem_em: em,
  responsavel_id: responsavel,
})

const comContato = (id: string, etapa: string, em: string | null, criado = '2026-01-01T00:00:00Z'): CardNegocio => ({
  ...card(id, etapa),
  ultima_mensagem_em: em,
  criado_em: criado,
})

describe('moverNoCache', () => {
  it('tira da origem, põe no lugar da ordem no destino e ajusta totais', () => {
    const origem = { pages: [{ itens: [card('a', 'e1'), card('b', 'e1')], total: 2 }], pageParams: [0] }
    const destino = { pages: [{ itens: [card('c', 'e2')], total: 1 }], pageParams: [0] }
    const r = moverNoCache(origem, destino, 'a', 'e2')
    expect(r.origem?.pages[0]?.itens.map((l) => l.id)).toEqual(['b'])
    expect(r.origem?.pages[0]?.total).toBe(1)
    // Os dois sem contato: empate pelo id.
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

describe('porNoLugar', () => {
  it('vai para outro funil: troca etapa e funil, sem duplicar', () => {
    const destino = { pages: [{ itens: [card('a', 'x1'), card('c', 'x1')], total: 2 }], pageParams: [0] }
    const r = porNoLugar(destino, card('a', 'e1'), 'x1', 'f2')
    expect(r?.pages[0]?.itens.map((l) => [l.id, l.etapa_id, l.funil_id])).toEqual([
      ['a', 'x1', 'f2'],
      ['c', 'x1', 'f'],
    ])
  })

  it('coluna sem cache fica sem cache', () => {
    expect(porNoLugar(undefined, card('a', 'e1'), 'x1')).toBeUndefined()
  })

  const p = comContato('p', 'e2', '2026-03-10T10:00:00Z', '2026-01-05T00:00:00Z')
  const q = comContato('q', 'e2', '2026-03-01T10:00:00Z', '2026-01-20T00:00:00Z')
  const r = comContato('r', 'e2', null, '2026-01-10T00:00:00Z')
  const coluna = (itens: CardNegocio[], total = itens.length) => ({ pages: [{ itens, total }], pageParams: [0] })
  const movido = comContato('m', 'e1', '2026-03-05T10:00:00Z', '2026-01-15T00:00:00Z')
  const ids = (d: ReturnType<typeof porNoLugar>) => d?.pages.flatMap((pg) => pg.itens.map((l) => l.id))

  it('segue a ordem da coluna: contato, entrada e nome', () => {
    expect(ids(porNoLugar(coluna([p, q, r]), movido, 'e2', 'f', 'contato_recente'))).toEqual(['p', 'm', 'q', 'r'])
    expect(ids(porNoLugar(coluna([q, p, r]), movido, 'e2', 'f', 'contato_antigo'))).toEqual(['q', 'm', 'p', 'r'])
    expect(ids(porNoLugar(coluna([q, r, p]), movido, 'e2', 'f', 'criacao_recente'))).toEqual(['q', 'm', 'r', 'p'])
    expect(ids(porNoLugar(coluna([p, r, q]), movido, 'e2', 'f', 'criacao_antiga'))).toEqual(['p', 'r', 'm', 'q'])
    expect(ids(porNoLugar(coluna([p, q, r]), { ...movido, lead: { ...movido.lead, nome: 'Aaron' } }, 'e2', 'f', 'nome'))).toEqual(['m', 'p', 'q', 'r'])
  })

  it('lugar depois do último carregado com páginas faltando: não entra, só soma no total', () => {
    const d = porNoLugar(coluna([p, q, r], 120), comContato('z', 'e1', null), 'e2', 'f', 'contato_recente')
    expect(ids(d)).toEqual(['p', 'q', 'r'])
    expect(d?.pages[0]?.total).toBe(121)
  })

  it('coluna toda carregada: vai para o fim', () => {
    const d = porNoLugar(coluna([p, q, r]), comContato('z', 'e1', null), 'e2', 'f', 'contato_recente')
    expect(ids(d)).toEqual(['p', 'q', 'r', 'z'])
    expect(d?.pages[0]?.total).toBe(4)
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
    expect(chaveColuna('e1', SEM_FILTROS)).toEqual(['funil-leads', 'e1', '', null, null, null, null, 'tudo', 'contato_recente', true])
    expect(
      chaveColuna(
        'e1',
        {
          ...SEM_FILTROS,
          tagId: 't1',
          busca: '  Maria   Aparecida ',
          responsavel: 'u1',
          conexaoId: 'c1',
          semInteracaoDias: 7,
          intervalo: { tipo: 'personalizado', de: '2026-01-01', ate: '2026-01-31' },
        },
        'nome',
        false,
      ),
    ).toEqual(['funil-leads', 'e1', 'Maria Aparecida', 'u1', 't1', 'c1', 7, '2026-01-01..2026-01-31', 'nome', false])
  })

  it('buscas diferentes geram chaves diferentes; a etapa filtrada não entra (só esconde colunas)', () => {
    expect(chaveColuna('e1', { ...SEM_FILTROS, busca: 'Ana' })).not.toEqual(chaveColuna('e1', { ...SEM_FILTROS, busca: 'Bruno' }))
    expect(chaveColuna('e1', { ...SEM_FILTROS, etapaId: 'e1' })).toEqual(chaveColuna('e1', SEM_FILTROS))
  })

  it('intervalos diferentes geram chaves diferentes', () => {
    expect(chaveColuna('e1', { ...SEM_FILTROS, intervalo: { tipo: '7d' } })).not.toEqual(
      chaveColuna('e1', { ...SEM_FILTROS, intervalo: { tipo: '30d' } }),
    )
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

  it('alguma coluna com negócio', () => {
    expect(estadoDoQuadro([0, 3, null], SEM_FILTROS)).toBe('com-negocios')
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

describe('linhaParaCard', () => {
  it('próxima atividade do embed e só os campos preenchidos do funil atual', () => {
    const linha = {
      ...card('n1', 'e1'),
      proxima: [{ id: 'a1', titulo: 'Ligar', vence_em: '2026-12-10T14:00:00Z' }],
      campos: [{ campo: { funil_id: 'f' } }, { campo: { funil_id: 'f' } }, { campo: { funil_id: 'outro' } }, { campo: null }],
      lead: { ...card('n1', 'e1').lead, conversas: [] },
    }
    const c = linhaParaCard(linha as Parameters<typeof linhaParaCard>[0])
    expect(c.proxima_atividade).toEqual({ id: 'a1', titulo: 'Ligar', vence_em: '2026-12-10T14:00:00Z' })
    expect(c.campos_preenchidos).toBe(2)
    expect(c).not.toHaveProperty('proxima')
    expect(c).not.toHaveProperty('campos')
  })

  it('sem atividade pendente: null; linha sem embeds (tabela) fica sem os campos', () => {
    const base = { ...card('n1', 'e1'), lead: { ...card('n1', 'e1').lead, conversas: [] } }
    expect(linhaParaCard({ ...base, proxima: [] } as Parameters<typeof linhaParaCard>[0]).proxima_atividade).toBeNull()
    const tabela = linhaParaCard(base as Parameters<typeof linhaParaCard>[0])
    expect(tabela).not.toHaveProperty('proxima_atividade')
    expect(tabela).not.toHaveProperty('campos_preenchidos')
  })
})
