import { describe, expect, it } from 'vitest'
import {
  aplicarFiltrosLeads,
  conversaMaisRecente,
  dataCadastro,
  FILTROS_INICIAIS,
  filtrosAtivos,
  filtrosDaUrl,
  inicioDoPeriodo,
  intervaloPagina,
  rotuloContagem,
  rotuloIntervalo,
  selectLeads,
  totalPaginas,
  urlDosFiltros,
  type ConsultaLeads,
  type FiltrosLeads,
} from './filtros'

class Fake implements ConsultaLeads<Fake> {
  chamadas: [string, ...unknown[]][] = []
  eq(c: string, v: string) {
    this.chamadas.push(['eq', c, v])
    return this
  }
  is(c: string, v: null) {
    this.chamadas.push(['is', c, v])
    return this
  }
  gte(c: string, v: string) {
    this.chamadas.push(['gte', c, v])
    return this
  }
  in(c: string, v: number[]) {
    this.chamadas.push(['in', c, v])
    return this
  }
  or(f: string, o?: { referencedTable?: string }) {
    this.chamadas.push(o ? ['or', f, o] : ['or', f])
    return this
  }
  order(c: string, o?: { ascending?: boolean; nullsFirst?: boolean }) {
    this.chamadas.push(o ? ['order', c, o] : ['order', c])
    return this
  }
}

// 08/12/2026 15:30 no fuso local.
const AGORA = new Date(2026, 11, 8, 15, 30)
const ORDEM_PADRAO: [string, ...unknown[]][] = [
  ['order', 'ultima_mensagem_em', { ascending: false, nullsFirst: false }],
  ['order', 'id'],
]
const filtrosDe = (f: Fake) => f.chamadas.filter(([m]) => m !== 'order')

describe('aplicarFiltrosLeads', () => {
  it('sem filtros só ordena por última mensagem (nulls last) com desempate por id', () => {
    const q = aplicarFiltrosLeads(new Fake(), FILTROS_INICIAIS, AGORA)
    expect(q.chamadas).toEqual(ORDEM_PADRAO)
  })

  it('ordem por cadastro', () => {
    const q = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, ordem: 'cadastro' }, AGORA)
    expect(q.chamadas).toEqual([
      ['order', 'criado_em', { ascending: false }],
      ['order', 'id'],
    ])
  })

  it('busca por nome', () => {
    const q = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, busca: '  Maria  ' }, AGORA)
    expect(filtrosDe(q)).toEqual([['or', 'nome.ilike.*Maria*,email.ilike.*maria*']])
  })

  it('busca com dígitos procura também no telefone', () => {
    const q = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, busca: '(11) 98765-0001' }, AGORA)
    expect(filtrosDe(q)).toEqual([['or', 'nome.ilike.*11 98765-0001*,telefone.like.*11987650001*']])
  })

  it('saneia caracteres que quebram o or do PostgREST', () => {
    const q = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, busca: 'ana,(silva)*' }, AGORA)
    expect(filtrosDe(q)).toEqual([['or', 'nome.ilike.*ana silva*,email.ilike.*anasilva*']])
  })

  it('busca só com caracteres reservados não filtra', () => {
    const q = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, busca: ',()*' }, AGORA)
    expect(filtrosDe(q)).toEqual([])
  })

  it('funil inteiro: tem negócio aberto no funil', () => {
    const q = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, funilId: 'f1' }, AGORA)
    expect(filtrosDe(q)).toEqual([
      ['eq', 'filtro_negocio.funil_id', 'f1'],
      ['is', 'filtro_negocio.fechado_em', null],
    ])
  })

  it('etapa tem precedência sobre funil', () => {
    const q = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, funilId: 'f1', etapaId: 'e2' }, AGORA)
    expect(filtrosDe(q)).toEqual([['eq', 'filtro_negocio.etapa_id', 'e2']])
  })

  it('tag usa o embed filtro', () => {
    const q = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, tagId: 't1' }, AGORA)
    expect(filtrosDe(q)).toEqual([['eq', 'filtro.tag_id', 't1']])
  })

  it('período filtra criado_em a partir do início do dia', () => {
    const q = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, periodo: '7d' }, AGORA)
    expect(filtrosDe(q)).toEqual([['gte', 'criado_em', new Date(2026, 11, 2).toISOString()]])
  })

  it('combina todos os filtros antes da ordenação', () => {
    const q = aplicarFiltrosLeads(
      new Fake(),
      { busca: 'João', funilId: null, etapaId: 'e1', tagId: 't1', periodo: 'hoje', aniversario: 'todos', ordem: 'ultima_mensagem' },
      AGORA,
    )
    expect(q.chamadas).toEqual([
      ['eq', 'filtro_negocio.etapa_id', 'e1'],
      ['eq', 'filtro.tag_id', 't1'],
      ['gte', 'criado_em', new Date(2026, 11, 8).toISOString()],
      ['or', 'nome.ilike.*João*,email.ilike.*joão*'],
      ...ORDEM_PADRAO,
    ])
  })
})

describe('inicioDoPeriodo', () => {
  it('todos não tem limite', () => {
    expect(inicioDoPeriodo('todos', AGORA)).toBeNull()
  })
  it('hoje começa à meia-noite', () => {
    expect(inicioDoPeriodo('hoje', AGORA)).toEqual(new Date(2026, 11, 8))
  })
  it('últimos 30 e 90 dias contam hoje', () => {
    expect(inicioDoPeriodo('30d', AGORA)).toEqual(new Date(2026, 10, 9))
    expect(inicioDoPeriodo('90d', AGORA)).toEqual(new Date(2026, 8, 10))
  })
})

describe('ordem por Ganho ou Em aberto', () => {
  it('parte de leads e ordena pelo embed para-um totais, maior primeiro', () => {
    const q = aplicarFiltrosLeads(
      new Fake(),
      { ...FILTROS_INICIAIS, ordem: 'ganho', funilId: 'f1', tagId: 't1', periodo: 'hoje', busca: 'Ana' },
      AGORA,
    )
    expect(q.chamadas).toEqual([
      ['eq', 'filtro_negocio.funil_id', 'f1'],
      ['is', 'filtro_negocio.fechado_em', null],
      ['eq', 'filtro.tag_id', 't1'],
      ['gte', 'criado_em', new Date(2026, 11, 8).toISOString()],
      ['or', 'nome.ilike.*Ana*,email.ilike.*ana*'],
      ['order', 'totais(ganho)', { ascending: false }],
      ['order', 'id'],
    ])
  })

  it('em aberto ordena por totais(em_aberto)', () => {
    const q = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, ordem: 'em_aberto' }, AGORA)
    expect(q.chamadas).toEqual([
      ['order', 'totais(em_aberto)', { ascending: false }],
      ['order', 'id'],
    ])
  })
})

describe('selectLeads', () => {
  it('traz tags, conversas e totais; embeds de filtro só quando pedidos', () => {
    const s = selectLeads(FILTROS_INICIAIS)
    expect(s).toContain('lead_tags(tag_id)')
    expect(s).toContain('conversas(id, conexao_id, responsavel_id, situacao, ultima_mensagem_em)')
    expect(s).toContain('totais:lead_totais(ganho, em_aberto)')
    expect(s).not.toContain('funil_id')
    expect(s).not.toContain('filtro')
    expect(selectLeads({ ...FILTROS_INICIAIS, tagId: 't' })).toContain('filtro:lead_tags!inner(tag_id)')
    expect(selectLeads({ ...FILTROS_INICIAIS, etapaId: 'e' })).toContain(
      'filtro_negocio:negocios!inner(funil_id, etapa_id, fechado_em)',
    )
  })

  it('ordem por total usa o mesmo select (lead com o embed totais)', () => {
    const porTotal: FiltrosLeads = { ...FILTROS_INICIAIS, ordem: 'em_aberto', tagId: 't' }
    expect(selectLeads(porTotal)).toBe(
      selectLeads({ ...FILTROS_INICIAIS, tagId: 't' }),
    )
  })
})

describe('paginação', () => {
  it('range de 50 por página', () => {
    expect(intervaloPagina(1)).toEqual({ de: 0, ate: 49 })
    expect(intervaloPagina(2)).toEqual({ de: 50, ate: 99 })
    expect(intervaloPagina(0)).toEqual({ de: 0, ate: 49 })
  })

  it('última página parcial', () => {
    expect(intervaloPagina(26, 1284)).toEqual({ de: 1250, ate: 1283 })
    expect(rotuloIntervalo(26, 1284)).toBe('1.251–1.284 de 1.284')
    expect(totalPaginas(1284)).toBe(26)
  })

  it('texto do rodapé', () => {
    expect(rotuloIntervalo(1, 1284)).toBe('1–50 de 1.284')
    expect(rotuloIntervalo(2, 1284)).toBe('51–100 de 1.284')
    expect(rotuloIntervalo(1, 7)).toBe('1–7 de 7')
  })

  it('total 0', () => {
    expect(rotuloIntervalo(1, 0)).toBe('0 de 0')
    expect(totalPaginas(0)).toBe(1)
  })
})

describe('rotuloContagem', () => {
  it('admin vê o total', () => {
    expect(rotuloContagem(1284, true)).toBe('1.284 leads')
    expect(rotuloContagem(1, true)).toBe('1 lead')
  })
  it('atendente vê "visíveis para você"', () => {
    expect(rotuloContagem(1284, false)).toBe('1.284 leads visíveis para você')
    expect(rotuloContagem(1, false)).toBe('1 lead visível para você')
  })
})

describe('conversaMaisRecente', () => {
  it('escolhe a de última mensagem mais nova', () => {
    const r = conversaMaisRecente([
      { id: 'a', ultima_mensagem_em: '2026-12-01T10:00:00Z' },
      { id: 'b', ultima_mensagem_em: '2026-12-08T09:00:00Z' },
      { id: 'c', ultima_mensagem_em: null },
    ])
    expect(r?.id).toBe('b')
  })
  it('sem mensagem ainda, fica com a primeira', () => {
    expect(conversaMaisRecente([{ id: 'x', ultima_mensagem_em: null }])?.id).toBe('x')
  })
  it('sem conversa visível', () => {
    expect(conversaMaisRecente([])).toBeNull()
  })
})

describe('URL', () => {
  it('ida e volta', () => {
    const f = {
      busca: 'ana',
      funilId: null,
      etapaId: 'e1',
      tagId: 't1',
      periodo: '30d' as const,
      aniversario: 'semana' as const,
      ordem: 'cadastro' as const,
    }
    const p = urlDosFiltros(f, 3)
    expect(filtrosDaUrl(p)).toEqual({ filtros: f, pagina: 3 })
  })
  it('padrões não poluem a URL e valores inválidos caem no padrão', () => {
    expect(urlDosFiltros(FILTROS_INICIAIS, 1).toString()).toBe('')
    expect(filtrosDaUrl(new URLSearchParams('periodo=x&aniv=z&ordem=y&pagina=-2'))).toEqual({
      filtros: FILTROS_INICIAIS,
      pagina: 1,
    })
  })
  it('filtrosAtivos ignora a ordenação', () => {
    expect(filtrosAtivos({ ...FILTROS_INICIAIS, ordem: 'cadastro' })).toBe(false)
    expect(filtrosAtivos({ ...FILTROS_INICIAIS, periodo: 'hoje' })).toBe(true)
    expect(filtrosAtivos({ ...FILTROS_INICIAIS, aniversario: 'mes' })).toBe(true)
  })
})

describe('filtro de aniversariantes (data de São Paulo)', () => {
  const md = (f: Fake) => f.chamadas.find(([m]) => m === 'in')
  it('hoje: só o código do dia', () => {
    // 09/12/2026 02:00 UTC = 08/12 23:00 em São Paulo.
    const q = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, aniversario: 'hoje' }, new Date('2026-12-09T02:00:00Z'))
    expect(md(q)).toEqual(['in', 'aniversario_md', [1208]])
  })
  it('esta semana: domingo a sábado, atravessando o mês', () => {
    // Quarta, 30/12/2026 em São Paulo: semana de 27/12 a 02/01.
    const q = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, aniversario: 'semana' }, new Date('2026-12-30T15:00:00Z'))
    expect(md(q)).toEqual(['in', 'aniversario_md', [1227, 1228, 1229, 1230, 1231, 101, 102]])
  })
  it('este mês: o mês inteiro', () => {
    const q = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, aniversario: 'mes' }, new Date('2026-04-10T15:00:00Z'))
    const codigos = md(q)![2] as number[]
    expect(codigos[0]).toBe(401)
    expect(codigos.at(-1)).toBe(430)
  })
  it('29/02 entra em 28/02 nos anos não bissextos', () => {
    const naoBissexto = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, aniversario: 'hoje' }, new Date('2027-02-28T15:00:00Z'))
    expect(md(naoBissexto)).toEqual(['in', 'aniversario_md', [228, 229]])
    const bissexto = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, aniversario: 'hoje' }, new Date('2028-02-28T15:00:00Z'))
    expect(md(bissexto)).toEqual(['in', 'aniversario_md', [228]])
  })
})

describe('dataCadastro', () => {
  it('formata dd/mm/aaaa', () => {
    expect(dataCadastro(new Date(2026, 11, 8, 13, 54).toISOString())).toBe('08/12/2026')
  })
})

describe('busca por CPF/CNPJ', () => {
  it('o documento nunca vai para ?q= da URL; nome e telefone vão', () => {
    expect(urlDosFiltros({ ...FILTROS_INICIAIS, busca: '384.719.265-55' }, 1).has('q')).toBe(false)
    expect(urlDosFiltros({ ...FILTROS_INICIAIS, busca: '11222333000181' }, 1).has('q')).toBe(false)
    expect(urlDosFiltros({ ...FILTROS_INICIAIS, busca: 'Maria' }, 1).get('q')).toBe('Maria')
    expect(urlDosFiltros({ ...FILTROS_INICIAIS, busca: '11 98765-4321' }, 1).get('q')).toBe('11 98765-4321')
  })

  it('texto que é documento não vira filtro de nome: o id do lead achado e o telefone com os dígitos', () => {
    const id = '00000000-0000-0000-0000-000000000001'
    const q = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, busca: '384.719.265-55' }, AGORA, id)
    expect(JSON.stringify(q.chamadas)).not.toContain('nome.ilike')
    expect(JSON.stringify(q.chamadas)).toContain(`id.eq.${id},telefone.like.*38471926555*`)
  })

  it('celular de 11 dígitos que bate com o DV de CPF: acha pelo telefone e não vai para a URL', () => {
    const q = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, busca: '11987654374' }, AGORA, null)
    expect(JSON.stringify(q.chamadas)).toContain('telefone.like.*11987654374*')
    expect(JSON.stringify(q.chamadas)).not.toContain('nome.ilike')
    expect(urlDosFiltros({ ...FILTROS_INICIAIS, busca: '11987654374' }, 1).has('q')).toBe(false)
  })
})
