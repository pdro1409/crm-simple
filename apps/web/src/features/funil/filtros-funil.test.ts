import { describe, expect, it } from 'vitest'
import {
  aplicarFiltrosQuadro,
  chipsAtivos,
  contarFiltros,
  filtrosDaUrl,
  selectCards,
  SEM_FILTROS,
  SEM_RESPONSAVEL,
  temFiltro,
  urlComFiltros,
  type ConsultaQuadro,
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
    })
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
    const f = { busca: 'joão', responsavel: 'u1', etapaId: 'e1', tagId: 't1', conexaoId: 'c1', semInteracaoDias: 30 }
    expect(filtrosDaUrl(urlComFiltros(new URLSearchParams(), f))).toEqual(f)
  })

  it('limpar tira tudo menos o funil', () => {
    const atual = new URLSearchParams('funil=f1&q=a&resp=u&etapa=e&tag=t&conexao=c&parado=3')
    expect(urlComFiltros(atual, SEM_FILTROS).toString()).toBe('funil=f1')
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
      { busca: 'x', responsavel: 'u1', etapaId: 'e', tagId: 't', conexaoId: 'c', semInteracaoDias: 7 },
      nomes,
    )
    expect(chips.map((c) => [c.chave, c.familia, c.rotulo])).toEqual([
      ['responsavel', 'pessoas', 'Responsável: Carla Mendes de Albuquerque'],
      ['etapaId', 'andamento', 'Etapa: Proposta enviada'],
      ['semInteracaoDias', 'andamento', 'Sem interação há 7+ dias'],
      ['tagId', 'lead', 'Tag: Orçamento urgente'],
      ['conexaoId', 'lead', 'Conexão: Vendas SP'],
    ])
  })

  it('sem responsável e nomes que sumiram', () => {
    const nomes = { membro: () => undefined, etapa: () => undefined, tag: () => undefined, conexao: () => undefined }
    expect(chipsAtivos({ ...SEM_FILTROS, responsavel: SEM_RESPONSAVEL }, nomes)[0]?.rotulo).toBe('Sem responsável')
    expect(chipsAtivos({ ...SEM_FILTROS, responsavel: 'u9' }, nomes)[0]?.rotulo).toBe('Responsável: Removido')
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
  lt(c: string, v: string) {
    this.chamadas.push(`lt ${c} ${v}`)
    return this
  }
  or(f: string) {
    this.chamadas.push(`or ${f}`)
    return this
  }
}

describe('consulta', () => {
  const agora = new Date('2026-12-08T12:00:00Z')

  it('sem filtros não acrescenta nada', () => {
    expect(aplicarFiltrosQuadro(new Gravador(), SEM_FILTROS, agora).chamadas).toEqual([])
    expect(selectCards(SEM_FILTROS)).not.toContain('!inner')
  })

  it('cada filtro vira o filtro certo do PostgREST', () => {
    const f = { busca: 'Ana', responsavel: 'u1', etapaId: 'e1', tagId: 't1', conexaoId: 'c1', semInteracaoDias: 7 }
    expect(aplicarFiltrosQuadro(new Gravador(), f, agora).chamadas).toEqual([
      'eq filtro_tag.tag_id t1',
      'eq filtro_conversa.responsavel_id u1',
      'eq filtro_conversa.conexao_id c1',
      'lt ultima_mensagem_em 2026-12-01T12:00:00.000Z',
      'or nome.ilike.*Ana*,email.ilike.*ana*',
    ])
    expect(selectCards(f)).toContain('filtro_tag:lead_tags!inner(tag_id)')
    expect(selectCards(f)).toContain('filtro_conversa:conversas!inner(responsavel_id, conexao_id)')
  })

  it('sem responsável usa is null', () => {
    expect(aplicarFiltrosQuadro(new Gravador(), { ...SEM_FILTROS, responsavel: SEM_RESPONSAVEL }, agora).chamadas).toEqual([
      'is filtro_conversa.responsavel_id null',
    ])
  })

  it('o select traz conexão, foto e a prévia da conversa', () => {
    const s = selectCards(SEM_FILTROS)
    expect(s).toContain('foto_path')
    expect(s).toContain('conversas(id, conexao_id, previas:conversa_previas(previa, tipo), ultima_mensagem_em, responsavel_id, conexoes(nome))')
  })

  it('sem mensagens.ver, o select nem toca em conversa_previas', () => {
    const s = selectCards(SEM_FILTROS, false)
    expect(s).not.toContain('conversa_previas')
    expect(s).toContain('conversas(id, conexao_id, ultima_mensagem_em, responsavel_id, conexoes(nome))')
  })
})
