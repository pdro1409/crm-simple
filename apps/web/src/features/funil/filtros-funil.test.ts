import { describe, expect, it } from 'vitest'
import {
  aplicarEmbedsCard,
  aplicarFiltrosQuadro,
  numeroDaBusca,
  aplicarOrdem,
  chipsAtivos,
  contarFiltros,
  filtrosDaUrl,
  intervaloDaUrl,
  limitesIntervalo,
  ordemDaUrl,
  rotuloIntervalo,
  selectCards,
  selectSoma,
  etapasDaSituacao,
  selectContagem,
  selectTabela,
  SEM_FILTROS,
  SEM_RESPONSAVEL,
  temFiltro,
  urlComFiltros,
  urlComOrdem,
  type ConsultaOrdenavel,
  type ConsultaQuadro,
  type FiltrosQuadro,
} from './filtros-funil'

describe('filtros na URL', () => {
  it('lê todos os filtros', () => {
    const p = new URLSearchParams('funil=f1&q=Maria&resp=u-1&etapa=e-2&tag=t-3&conexao=c-4&parado=7')
    expect(filtrosDaUrl(p)).toEqual({
      busca: 'Maria',
      responsavel: 'u-1',
      etapaId: 'e-2',
      tagId: 't-3',
      conexaoId: 'c-4',
      semInteracaoDias: 7,
      situacao: null,
      intervalo: { tipo: 'tudo' },
    })
    expect(filtrosDaUrl(new URLSearchParams('situacao=ganhos')).situacao).toBe('ganhos')
    expect(filtrosDaUrl(new URLSearchParams('situacao=xyz')).situacao).toBeNull()
    expect(filtrosDaUrl(new URLSearchParams('situacao=toString')).situacao).toBeNull()
    expect(filtrosDaUrl(new URLSearchParams('situacao=__proto__')).situacao).toBeNull()
  })

  it('ignora valores inválidos', () => {
    const p = new URLSearchParams('resp=a,b&etapa=&parado=-3&tag=%27%3Bdrop')
    expect(filtrosDaUrl(p)).toEqual(SEM_FILTROS)
    expect(filtrosDaUrl(new URLSearchParams('parado=abc')).semInteracaoDias).toBeNull()
    expect(filtrosDaUrl(new URLSearchParams('parado=9999')).semInteracaoDias).toBeNull()
  })

  it('escreve só o que está ativo e mantém o funil', () => {
    const atual = new URLSearchParams('funil=f1&tag=velha&q=x')
    const p = urlComFiltros(atual, { ...SEM_FILTROS, busca: '  Ana   Paula ', responsavel: SEM_RESPONSAVEL, semInteracaoDias: 15 })
    expect(p.toString()).toBe('funil=f1&q=Ana+Paula&resp=nenhum&parado=15')
  })

  it('ida e volta preserva os filtros', () => {
    const f: FiltrosQuadro = {
      busca: 'joão',
      responsavel: 'u1',
      etapaId: 'e1',
      tagId: 't1',
      conexaoId: 'c1',
      semInteracaoDias: 30,
      situacao: 'abertos',
      intervalo: { tipo: 'personalizado', de: '2026-11-01', ate: '2026-11-30' },
    }
    expect(filtrosDaUrl(urlComFiltros(new URLSearchParams(), f))).toEqual(f)
  })

  it('limpar tira tudo menos o funil', () => {
    const atual = new URLSearchParams('funil=f1&q=a&resp=u&etapa=e&tag=t&conexao=c&parado=3&situacao=ganhos&intervalo=7d&visao=tabela&ordem=nome')
    expect(urlComFiltros(atual, SEM_FILTROS).toString()).toBe('funil=f1&visao=tabela&ordem=nome')
  })
})

describe('intervalo na URL', () => {
  it('período pronto em ?intervalo=; o padrão é todo o período', () => {
    expect(intervaloDaUrl(new URLSearchParams('intervalo=30d'))).toEqual({ tipo: '30d' })
    expect(intervaloDaUrl(new URLSearchParams(''))).toEqual({ tipo: 'tudo' })
    expect(intervaloDaUrl(new URLSearchParams('intervalo=semana'))).toEqual({ tipo: 'tudo' })
  })

  it('personalizado em ?de=&ate= ganha do ?intervalo= e desinverte as datas', () => {
    expect(intervaloDaUrl(new URLSearchParams('intervalo=7d&de=2026-02-10&ate=2026-02-01'))).toEqual({
      tipo: 'personalizado',
      de: '2026-02-01',
      ate: '2026-02-10',
    })
  })

  it('data inválida ou só uma das pontas não vale', () => {
    expect(intervaloDaUrl(new URLSearchParams('de=2026-02-30&ate=2026-03-01'))).toEqual({ tipo: 'tudo' })
    expect(intervaloDaUrl(new URLSearchParams('de=2026-02-01'))).toEqual({ tipo: 'tudo' })
    expect(intervaloDaUrl(new URLSearchParams('de=01/02/2026&ate=2026-03-01&intervalo=hoje'))).toEqual({ tipo: 'hoje' })
  })

  it('escreve uma forma só: trocar para pronto apaga de/ate e vice-versa', () => {
    const atual = new URLSearchParams('funil=f1&de=2026-01-01&ate=2026-01-31')
    expect(urlComFiltros(atual, { ...SEM_FILTROS, intervalo: { tipo: '90d' } }).toString()).toBe('funil=f1&intervalo=90d')
    const pronto = new URLSearchParams('intervalo=hoje')
    expect(
      urlComFiltros(pronto, { ...SEM_FILTROS, intervalo: { tipo: 'personalizado', de: '2026-01-01', ate: '2026-01-02' } }).toString(),
    ).toBe('de=2026-01-01&ate=2026-01-02')
    expect(urlComFiltros(pronto, SEM_FILTROS).toString()).toBe('')
  })

  it('limites em dias inteiros do horário local, contando hoje', () => {
    const agora = new Date(2026, 11, 8, 15, 30)
    expect(limitesIntervalo({ tipo: 'tudo' }, agora)).toEqual({ desde: null, antes: null })
    expect(limitesIntervalo({ tipo: 'hoje' }, agora).desde).toEqual(new Date(2026, 11, 8))
    expect(limitesIntervalo({ tipo: '7d' }, agora).desde).toEqual(new Date(2026, 11, 2))
    expect(limitesIntervalo({ tipo: '30d' }, agora).desde).toEqual(new Date(2026, 10, 9))
    expect(limitesIntervalo({ tipo: 'ano' }, agora).desde).toEqual(new Date(2026, 0, 1))
    expect(limitesIntervalo({ tipo: 'personalizado', de: '2026-02-01', ate: '2026-02-28' }, agora)).toEqual({
      desde: new Date(2026, 1, 1),
      antes: new Date(2026, 2, 1),
    })
  })

  it('rótulos', () => {
    expect(rotuloIntervalo({ tipo: 'tudo' })).toBe('Todo o período')
    expect(rotuloIntervalo({ tipo: 'personalizado', de: '2026-02-01', ate: '2026-02-28' })).toBe('01/02/2026 a 28/02/2026')
    expect(rotuloIntervalo({ tipo: 'personalizado', de: '2026-02-01', ate: '2026-02-01' })).toBe('01/02/2026')
  })

  it('intervalo conta como filtro (nada encontrado, "N de M"), mas não no botão Filtros', () => {
    const f = { ...SEM_FILTROS, intervalo: { tipo: '7d' } as const }
    expect(temFiltro(f)).toBe(true)
    expect(contarFiltros(f)).toBe(0)
  })
})

describe('ordem na URL', () => {
  it('lê só ordens conhecidas; padrão é contato mais recente', () => {
    expect(ordemDaUrl(new URLSearchParams('ordem=nome'))).toBe('nome')
    expect(ordemDaUrl(new URLSearchParams('ordem=criacao_antiga'))).toBe('criacao_antiga')
    expect(ordemDaUrl(new URLSearchParams('ordem=cadastro'))).toBe('contato_recente')
    expect(ordemDaUrl(new URLSearchParams(''))).toBe('contato_recente')
  })

  it('a padrão some da URL; as outras chaves ficam', () => {
    expect(urlComOrdem(new URLSearchParams('funil=f1&q=a'), 'criacao_recente').toString()).toBe('funil=f1&q=a&ordem=criacao_recente')
    expect(urlComOrdem(new URLSearchParams('funil=f1&ordem=nome'), 'contato_recente').toString()).toBe('funil=f1')
  })

  it('cada ordem vira a coluna certa, com nulos no fim e desempate por id', () => {
    const chamadas: string[] = []
    interface Ordenador {
      order: ConsultaOrdenavel<Ordenador>['order']
    }
    const q: Ordenador = {
      order(c, o) {
        chamadas.push(`${c} ${o?.ascending === false ? 'desc' : 'asc'}${o?.nullsFirst === false ? ' nulos-no-fim' : ''}`)
        return q
      },
    }
    aplicarOrdem(q, 'contato_antigo')
    aplicarOrdem(q, 'criacao_recente')
    aplicarOrdem(q, 'nome')
    expect(chamadas).toEqual([
      'ultima_mensagem_em asc nulos-no-fim',
      'id asc',
      'criado_em desc nulos-no-fim',
      'id asc',
      'lead(nome) asc nulos-no-fim',
      'id asc',
    ])
  })
})

describe('contagem e chips', () => {
  it('o contador do botão Filtros ignora a busca', () => {
    expect(contarFiltros({ ...SEM_FILTROS, busca: 'ana' })).toBe(0)
    expect(temFiltro({ ...SEM_FILTROS, busca: 'ana' })).toBe(true)
    expect(contarFiltros({ ...SEM_FILTROS, tagId: 't', semInteracaoDias: 3, responsavel: 'u' })).toBe(3)
  })

  it('um chip por filtro, com família e nome legível', () => {
    const nomes = {
      membro: (id: string) => (id === 'u1' ? 'Carla Mendes de Albuquerque' : undefined),
      etapa: () => 'Proposta enviada',
      tag: () => 'Orçamento urgente',
      conexao: () => 'Vendas SP',
    }
    const chips = chipsAtivos(
      {
        busca: 'x',
        responsavel: 'u1',
        etapaId: 'e',
        tagId: 't',
        conexaoId: 'c',
        semInteracaoDias: 7,
        situacao: 'perdidos',
        intervalo: { tipo: 'tudo' },
      },
      nomes,
    )
    expect(chips.map((c) => [c.chave, c.familia, c.rotulo])).toEqual([
      ['responsavel', 'pessoas', 'Responsável · Carla Mendes de Albuquerque'],
      ['situacao', 'andamento', 'Situação · Perdidos'],
      ['etapaId', 'andamento', 'Etapa · Proposta enviada'],
      ['semInteracaoDias', 'andamento', 'Sem interação · 7+ dias'],
      ['tagId', 'lead', 'Tag · Orçamento urgente'],
      ['conexaoId', 'lead', 'Conexão · Vendas SP'],
    ])
  })

  it('sem responsável e nomes que sumiram', () => {
    const nomes = { membro: () => undefined, etapa: () => undefined, tag: () => undefined, conexao: () => undefined }
    expect(chipsAtivos({ ...SEM_FILTROS, responsavel: SEM_RESPONSAVEL }, nomes)[0]?.rotulo).toBe('Responsável · Sem responsável')
    expect(chipsAtivos({ ...SEM_FILTROS, responsavel: 'u9' }, nomes)[0]?.rotulo).toBe('Responsável · Removido')
  })
})

/** Builder falso que só registra as chamadas. */
class Gravador implements ConsultaQuadro<Gravador> {
  chamadas: string[] = []
  eq(c: string, v: string) {
    this.chamadas.push(`eq ${c} ${v}`)
    return this
  }
  is(c: string, v: null) {
    this.chamadas.push(`is ${c} ${v}`)
    return this
  }
  gte(c: string, v: string) {
    this.chamadas.push(`gte ${c} ${v}`)
    return this
  }
  lt(c: string, v: string) {
    this.chamadas.push(`lt ${c} ${v}`)
    return this
  }
  or(f: string, o?: { referencedTable?: string }) {
    this.chamadas.push(`or${o?.referencedTable ? `(${o.referencedTable})` : ''} ${f}`)
    return this
  }
}

describe('consulta', () => {
  const agora = new Date('2026-12-08T12:00:00Z')

  it('sem filtros não acrescenta nada', () => {
    expect(aplicarFiltrosQuadro(new Gravador(), SEM_FILTROS, agora).chamadas).toEqual([])
    // Só o lead do negócio é `!inner` (os filtros sobre ele cortam o negócio).
    expect(selectCards(SEM_FILTROS).match(/!inner/g)).toHaveLength(1)
    expect(selectCards(SEM_FILTROS)).toMatch(
      /^id, numero, lead_id, funil_id, etapa_id, titulo, valor, valor_manual, ultima_mensagem_em, criado_em, itens:negocio_itens\(/,
    )
  })

  it('cada filtro vira o filtro certo do PostgREST', () => {
    const f: FiltrosQuadro = {
      busca: 'Ana',
      responsavel: 'u1',
      etapaId: 'e1',
      tagId: 't1',
      conexaoId: 'c1',
      semInteracaoDias: 7,
      situacao: null,
      intervalo: { tipo: 'tudo' },
    }
    expect(aplicarFiltrosQuadro(new Gravador(), f, agora).chamadas).toEqual([
      'eq lead.filtro_tag.tag_id t1',
      'eq lead.filtro_conversa.responsavel_id u1',
      'eq lead.filtro_conversa.conexao_id c1',
      'lt ultima_mensagem_em 2026-12-01T12:00:00.000Z',
      'or(lead) nome.ilike.*Ana*,email.ilike.*ana*',
    ])
    expect(selectCards(f)).toContain('filtro_tag:lead_tags!inner(tag_id)')
    expect(selectCards(f)).toContain('filtro_conversa:conversas!inner(responsavel_id, conexao_id)')
  })

  it('intervalo filtra a criação do negócio (criado_em): desde inclusivo, até exclusivo', () => {
    const f: FiltrosQuadro = { ...SEM_FILTROS, intervalo: { tipo: 'personalizado', de: '2026-11-01', ate: '2026-11-30' } }
    expect(aplicarFiltrosQuadro(new Gravador(), f, agora).chamadas).toEqual([
      `gte criado_em ${new Date(2026, 10, 1).toISOString()}`,
      `lt criado_em ${new Date(2026, 11, 1).toISOString()}`,
    ])
    expect(aplicarFiltrosQuadro(new Gravador(), { ...SEM_FILTROS, intervalo: { tipo: 'hoje' } }, agora).chamadas).toEqual([
      `gte criado_em ${new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()).toISOString()}`,
    ])
  })

  it('select da tabela traz negócios (valor, fechamento) com o lead e os embeds de filtro', () => {
    expect(selectTabela(SEM_FILTROS)).toMatch(/^id, numero, lead_id, funil_id, etapa_id, titulo, valor, .*fechado_em, lead:leads!inner\(/)
    // A tabela não precisa dos itens, atividades e campos do card.
    expect(selectTabela(SEM_FILTROS)).not.toContain('negocio_itens')
    expect(selectTabela(SEM_FILTROS)).not.toContain('conversa_previas')
    expect(selectTabela({ ...SEM_FILTROS, tagId: 't' })).toContain('filtro_tag:lead_tags!inner(tag_id)')
  })

  it('a contagem do gráfico conta negócios com os embeds de filtro dentro do lead', () => {
    expect(selectContagem(SEM_FILTROS)).toBe('id, lead:leads!inner(id)')
    expect(selectContagem({ ...SEM_FILTROS, conexaoId: 'c' })).toBe(
      'id, lead:leads!inner(id, filtro_conversa:conversas!inner(responsavel_id, conexao_id))',
    )
  })

  it('sem responsável usa is null', () => {
    expect(aplicarFiltrosQuadro(new Gravador(), { ...SEM_FILTROS, responsavel: SEM_RESPONSAVEL }, agora).chamadas).toEqual([
      'is lead.filtro_conversa.responsavel_id null',
    ])
  })

  it('a soma da coluna leva os mesmos filtros e só o valor', () => {
    const f = { ...SEM_FILTROS, tagId: 't1' }
    expect(selectSoma(f)).toBe('valor, lead:leads!inner(id, filtro_tag:lead_tags!inner(tag_id))')
  })

  it('o select traz conexão, foto, não lidas e a prévia da conversa', () => {
    const s = selectCards(SEM_FILTROS)
    expect(s).toContain('foto_path')
    expect(s).toContain('responsavel_id, documento_mascarado, lead_tags(tag_id)')
    expect(s).toContain('conversas(id, conexao_id, previas:conversa_previas(previa, tipo), ultima_mensagem_em, responsavel_id, situacao, nao_lidas, conexoes(nome))')
  })

  it('sem mensagens.ver, o select nem toca em conversa_previas', () => {
    const s = selectCards(SEM_FILTROS, false)
    expect(s).not.toContain('conversa_previas')
    expect(s).toContain('conversas(id, conexao_id, ultima_mensagem_em, responsavel_id, situacao, nao_lidas, conexoes(nome))')
  })
})

describe('filtro de situação', () => {
  const etapas = [
    { id: 'a', tipo: 'normal' as const },
    { id: 'b', tipo: 'normal' as const },
    { id: 'g', tipo: 'ganho' as const },
    { id: 'p', tipo: 'perdido' as const },
  ]
  it('Todos mostra todas as colunas; os outros, só as do tipo', () => {
    expect(etapasDaSituacao(etapas, null).map((e) => e.id)).toEqual(['a', 'b', 'g', 'p'])
    expect(etapasDaSituacao(etapas, 'abertos').map((e) => e.id)).toEqual(['a', 'b'])
    expect(etapasDaSituacao(etapas, 'ganhos').map((e) => e.id)).toEqual(['g'])
    expect(etapasDaSituacao(etapas, 'perdidos').map((e) => e.id)).toEqual(['p'])
  })
  it('conta como filtro e não muda a consulta', () => {
    expect(contarFiltros({ ...SEM_FILTROS, situacao: 'ganhos' })).toBe(1)
    expect(temFiltro({ ...SEM_FILTROS, situacao: 'ganhos' })).toBe(true)
  })
})

describe('busca pelo número do negócio', () => {
  const agora = new Date('2026-12-08T12:00:00Z')
  const L = '11111111-1111-4111-8111-111111111111'
  const N = '22222222-2222-4222-8222-222222222222'

  it.each([
    ['#123', { numero: 123, exato: true }],
    ['# 45', { numero: 45, exato: true }],
    [' 123 ', { numero: 123, exato: false }],
    ['Ana', null],
    ['#abc', null],
    ['1234567890', null],
  ])('%s → %o', (busca, esperado) => {
    expect(numeroDaBusca(busca)).toEqual(esperado)
  })

  it('"#123" filtra só o número, sem buscar no lead', () => {
    expect(aplicarFiltrosQuadro(new Gravador(), { ...SEM_FILTROS, busca: '#123' }, agora).chamadas).toEqual(['eq numero 123'])
  })

  it('"123" sem negócio com esse número: só a busca do lead (telefone)', () => {
    expect(aplicarFiltrosQuadro(new Gravador(), { ...SEM_FILTROS, busca: '123' }, agora, null, null).chamadas).toEqual([
      'or(lead) nome.ilike.*123*,telefone.like.*123*',
    ])
  })

  it('"123" com o negócio #123: ele ou negócios cujo lead casa', () => {
    expect(
      aplicarFiltrosQuadro(new Gravador(), { ...SEM_FILTROS, busca: '123' }, agora, null, { id: N, lead_id: L }).chamadas,
    ).toEqual([`or id.eq.${N},lead_id.neq.${L}`, `or(lead) id.eq.${L},nome.ilike.*123*,telefone.like.*123*`])
  })

  it('"123" com o #123 cujo lead também casa (telefone): todos os negócios desse lead entram', () => {
    expect(
      aplicarFiltrosQuadro(new Gravador(), { ...SEM_FILTROS, busca: '123' }, agora, null, { id: N, lead_id: L, leadCasa: true })
        .chamadas,
    ).toEqual([`or(lead) id.eq.${L},nome.ilike.*123*,telefone.like.*123*`])
  })

  it('id fora do formato uuid não entra no filtro', () => {
    expect(
      aplicarFiltrosQuadro(new Gravador(), { ...SEM_FILTROS, busca: '123' }, agora, null, { id: 'x),y', lead_id: L }).chamadas,
    ).toEqual(['or(lead) nome.ilike.*123*,telefone.like.*123*'])
  })
})

describe('embeds do card', () => {
  it('itens por inclusão e só a próxima atividade pendente', () => {
    const chamadas: string[] = []
    const q = {
      is(c: string, v: null) {
        chamadas.push(`is ${c} ${v}`)
        return q
      },
      order(c: string, o: { ascending?: boolean; referencedTable: string }) {
        chamadas.push(`order(${o.referencedTable}) ${c} ${o.ascending ? 'asc' : 'desc'}`)
        return q
      },
      limit(n: number, o: { referencedTable: string }) {
        chamadas.push(`limit(${o.referencedTable}) ${n}`)
        return q
      },
    }
    aplicarEmbedsCard(q)
    expect(chamadas).toEqual([
      'order(itens) criado_em asc',
      'is proxima.feita_em null',
      'order(proxima) vence_em asc',
      'limit(proxima) 1',
    ])
    expect(selectCards(SEM_FILTROS)).toContain('itens:negocio_itens(id, quantidade, preco, criado_em, produto:produtos(id, nome))')
    expect(selectCards(SEM_FILTROS)).toContain('documento_mascarado')
  })
})
