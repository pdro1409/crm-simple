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
} from './filtros'

class Fake implements ConsultaLeads<Fake> {
  chamadas: [string, ...unknown[]][] = []
  eq(c: string, v: string) {
    this.chamadas.push(['eq', c, v])
    return this
  }
  gte(c: string, v: string) {
    this.chamadas.push(['gte', c, v])
    return this
  }
  or(f: string) {
    this.chamadas.push(['or', f])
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
    expect(filtrosDe(q)).toEqual([['or', 'nome.ilike.*Maria*']])
  })

  it('busca com dígitos procura também no telefone', () => {
    const q = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, busca: '(11) 98765-0001' }, AGORA)
    expect(filtrosDe(q)).toEqual([['or', 'nome.ilike.*11 98765-0001*,telefone.like.*11987650001*']])
  })

  it('saneia caracteres que quebram o or do PostgREST', () => {
    const q = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, busca: 'ana,(silva)*' }, AGORA)
    expect(filtrosDe(q)).toEqual([['or', 'nome.ilike.*ana silva*']])
  })

  it('busca só com caracteres reservados não filtra', () => {
    const q = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, busca: ',()*' }, AGORA)
    expect(filtrosDe(q)).toEqual([])
  })

  it('funil inteiro filtra por funil_id', () => {
    const q = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, funilId: 'f1' }, AGORA)
    expect(filtrosDe(q)).toEqual([['eq', 'funil_id', 'f1']])
  })

  it('etapa tem precedência sobre funil', () => {
    const q = aplicarFiltrosLeads(new Fake(), { ...FILTROS_INICIAIS, funilId: 'f1', etapaId: 'e2' }, AGORA)
    expect(filtrosDe(q)).toEqual([['eq', 'etapa_id', 'e2']])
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
      { busca: 'João', funilId: null, etapaId: 'e1', tagId: 't1', periodo: 'hoje', ordem: 'ultima_mensagem' },
      AGORA,
    )
    expect(q.chamadas).toEqual([
      ['eq', 'etapa_id', 'e1'],
      ['eq', 'filtro.tag_id', 't1'],
      ['gte', 'criado_em', new Date(2026, 11, 8).toISOString()],
      ['or', 'nome.ilike.*João*'],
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

describe('selectLeads', () => {
  it('traz tags e conversas; embed filtro só com tag', () => {
    expect(selectLeads(false)).toContain('lead_tags(tag_id)')
    expect(selectLeads(false)).toContain('conversas(id, conexao_id, responsavel_id, ultima_mensagem_em)')
    expect(selectLeads(false)).not.toContain('filtro:')
    expect(selectLeads(true)).toContain('filtro:lead_tags!inner(tag_id)')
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
    const f = { busca: 'ana', funilId: null, etapaId: 'e1', tagId: 't1', periodo: '30d' as const, ordem: 'cadastro' as const }
    const p = urlDosFiltros(f, 3)
    expect(filtrosDaUrl(p)).toEqual({ filtros: f, pagina: 3 })
  })
  it('padrões não poluem a URL e valores inválidos caem no padrão', () => {
    expect(urlDosFiltros(FILTROS_INICIAIS, 1).toString()).toBe('')
    expect(filtrosDaUrl(new URLSearchParams('periodo=x&ordem=y&pagina=-2'))).toEqual({ filtros: FILTROS_INICIAIS, pagina: 1 })
  })
  it('filtrosAtivos ignora a ordenação', () => {
    expect(filtrosAtivos({ ...FILTROS_INICIAIS, ordem: 'cadastro' })).toBe(false)
    expect(filtrosAtivos({ ...FILTROS_INICIAIS, periodo: 'hoje' })).toBe(true)
  })
})

describe('dataCadastro', () => {
  it('formata dd/mm/aaaa', () => {
    expect(dataCadastro(new Date(2026, 11, 8, 13, 54).toISOString())).toBe('08/12/2026')
  })
})
