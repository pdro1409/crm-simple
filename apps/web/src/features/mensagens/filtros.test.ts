import { describe, expect, it } from 'vitest'
import {
  aplicarFiltrosConversas,
  chipsDosFiltros,
  contarFiltros,
  FILTROS_INICIAIS,
  intervaloPeriodo,
  limparFiltros,
  sanitizarBusca,
  selectConversas,
  semGrupo,
  type ConsultaFiltravel,
  type FiltrosInbox,
} from './filtros'

const U1 = '00000000-0000-4000-8000-000000000001'
const U2 = '00000000-0000-4000-8000-000000000002'
const AGORA = new Date(2026, 11, 9, 15, 30)
const F = (over: Partial<FiltrosInbox>): FiltrosInbox => ({ ...FILTROS_INICIAIS, ...over })

class Fake implements ConsultaFiltravel<Fake> {
  chamadas: [string, ...unknown[]][] = []
  eq(c: string, v: string | boolean) {
    this.chamadas.push(['eq', c, v])
    return this
  }
  is(c: string, v: null) {
    this.chamadas.push(['is', c, v])
    return this
  }
  in(c: string, v: readonly string[]) {
    this.chamadas.push(['in', c, v])
    return this
  }
  gt(c: string, v: number | string) {
    this.chamadas.push(['gt', c, v])
    return this
  }
  gte(c: string, v: string) {
    this.chamadas.push(['gte', c, v])
    return this
  }
  lt(c: string, v: string) {
    this.chamadas.push(['lt', c, v])
    return this
  }
  or(f: string, o?: { referencedTable?: string }) {
    this.chamadas.push(['or', f, o])
    return this
  }
}

describe('aplicarFiltrosConversas', () => {
  it('aba Todas sem filtros não filtra nada', () => {
    const q = aplicarFiltrosConversas(new Fake(), FILTROS_INICIAIS, 'u1')
    expect(q.chamadas).toEqual([])
  })

  it('aba Minhas filtra pelo responsável', () => {
    const q = aplicarFiltrosConversas(new Fake(), F({ aba: 'minhas' }), 'u1')
    expect(q.chamadas).toEqual([['eq', 'responsavel_id', 'u1']])
  })

  it('atendente "Sem responsável" usa is null', () => {
    const q = aplicarFiltrosConversas(new Fake(), F({ atendentes: ['sem'] }), 'u1')
    expect(q.chamadas).toEqual([['is', 'responsavel_id', null]])
  })

  it('atendentes: in com os ids; com "Sem responsável" junto, or com is null', () => {
    expect(aplicarFiltrosConversas(new Fake(), F({ atendentes: [U1, U2] }), 'u1').chamadas).toEqual([
      ['in', 'responsavel_id', [U1, U2]],
    ])
    expect(aplicarFiltrosConversas(new Fake(), F({ atendentes: ['sem', U1] }), 'u1').chamadas).toEqual([
      ['or', `responsavel_id.in.(${U1}),responsavel_id.is.null`, undefined],
    ])
  })

  it('atendente com id inválido é ignorado (nunca vai para o or)', () => {
    const q = aplicarFiltrosConversas(new Fake(), F({ atendentes: ['x),id.not.is.null'] }), 'u1')
    expect(q.chamadas).toEqual([])
  })

  it('etapas no lead', () => {
    const q = aplicarFiltrosConversas(new Fake(), F({ etapas: [U1, U2] }), 'u1')
    expect(q.chamadas).toEqual([['in', 'lead.etapa_id', [U1, U2]]])
  })

  it('status: não lidas, aguardando e respondidas', () => {
    expect(aplicarFiltrosConversas(new Fake(), F({ status: 'nao_lidas' }), 'u1').chamadas).toEqual([['gt', 'nao_lidas', 0]])
    expect(aplicarFiltrosConversas(new Fake(), F({ status: 'aguardando' }), 'u1').chamadas).toEqual([
      ['eq', 'previas.aguardando_resposta', true],
    ])
    expect(aplicarFiltrosConversas(new Fake(), F({ status: 'respondidas' }), 'u1').chamadas).toEqual([
      ['eq', 'previas.aguardando_resposta', false],
    ])
  })

  it('período: hoje desde 00:00 local; 7 e 30 dias contam hoje', () => {
    const hoje = aplicarFiltrosConversas(new Fake(), F({ periodo: 'hoje' }), 'u1', null, AGORA)
    expect(hoje.chamadas).toEqual([['gte', 'ultima_mensagem_em', new Date(2026, 11, 9).toISOString()]])
    const sete = aplicarFiltrosConversas(new Fake(), F({ periodo: '7d' }), 'u1', null, AGORA)
    expect(sete.chamadas).toEqual([['gte', 'ultima_mensagem_em', new Date(2026, 11, 3).toISOString()]])
    const trinta = aplicarFiltrosConversas(new Fake(), F({ periodo: '30d' }), 'u1', null, AGORA)
    expect(trinta.chamadas).toEqual([['gte', 'ultima_mensagem_em', new Date(2026, 10, 10).toISOString()]])
  })

  it('período personalizado: de 00:00 do início até antes de 00:00 do dia seguinte ao fim', () => {
    const q = aplicarFiltrosConversas(new Fake(), F({ periodo: 'personalizado', de: '2026-12-01', ate: '2026-12-05' }), 'u1')
    expect(q.chamadas).toEqual([
      ['gte', 'ultima_mensagem_em', new Date(2026, 11, 1).toISOString()],
      ['lt', 'ultima_mensagem_em', new Date(2026, 11, 6).toISOString()],
    ])
    // Só uma ponta, ou nenhuma: filtra só o que tem.
    const so = aplicarFiltrosConversas(new Fake(), F({ periodo: 'personalizado', ate: '2026-12-31' }), 'u1')
    expect(so.chamadas).toEqual([['lt', 'ultima_mensagem_em', new Date(2027, 0, 1).toISOString()]])
    expect(aplicarFiltrosConversas(new Fake(), F({ periodo: 'personalizado' }), 'u1').chamadas).toEqual([])
  })

  it('conexões e tags', () => {
    const q = aplicarFiltrosConversas(new Fake(), F({ conexoes: [U1], tags: [U1, U2] }), 'u1')
    expect(q.chamadas).toEqual([
      ['in', 'conexao_id', [U1]],
      ['in', 'lead.filtro.tag_id', [U1, U2]],
    ])
  })

  it('tudo junto, com a busca no lead por último', () => {
    const q = aplicarFiltrosConversas(
      new Fake(),
      F({ aba: 'minhas', etapas: [U1], status: 'aguardando', tags: [U2], busca: 'Ana' }),
      'u1',
    )
    expect(q.chamadas).toEqual([
      ['eq', 'responsavel_id', 'u1'],
      ['in', 'lead.etapa_id', [U1]],
      ['eq', 'previas.aguardando_resposta', true],
      ['in', 'lead.filtro.tag_id', [U2]],
      ['or', 'nome.ilike.*Ana*,email.ilike.*ana*', { referencedTable: 'lead' }],
    ])
  })

  it('busca por nome', () => {
    const q = aplicarFiltrosConversas(new Fake(), { ...FILTROS_INICIAIS, busca: ' Ana ' }, 'u1')
    expect(q.chamadas).toEqual([['or', 'nome.ilike.*Ana*,email.ilike.*ana*', { referencedTable: 'lead' }]])
  })

  it('busca por e-mail e pelo lead achado pelo CPF (o id e, como para qualquer texto de 11 dígitos, o telefone)', () => {
    const q = aplicarFiltrosConversas(new Fake(), { ...FILTROS_INICIAIS, busca: 'ana@example.test' }, 'u1')
    expect(q.chamadas).toEqual([['or', 'nome.ilike.*ana@example test*,email.ilike.*ana@example_test*', { referencedTable: 'lead' }]])
    const id = '00000000-0000-0000-0000-000000000001'
    const doc = aplicarFiltrosConversas(new Fake(), { ...FILTROS_INICIAIS, busca: '38471926555' }, 'u1', id)
    expect(doc.chamadas).toEqual([['or', `id.eq.${id},telefone.like.*38471926555*`, { referencedTable: 'lead' }]])
    // Sem lead achado pela API, fica só o telefone; nunca nome.ilike com os dígitos.
    const semLead = aplicarFiltrosConversas(new Fake(), { ...FILTROS_INICIAIS, busca: '384.719.265-55' }, 'u1')
    expect(semLead.chamadas).toEqual([['or', 'telefone.like.*38471926555*', { referencedTable: 'lead' }]])
    expect(JSON.stringify(semLead.chamadas)).not.toContain('nome.ilike')
  })

  it('celular de 11 dígitos que bate com o dígito verificador de CPF continua achado pelo telefone', () => {
    // 11987654374 é um CPF válido e também um celular.
    const id = '00000000-0000-0000-0000-000000000001'
    const comLead = aplicarFiltrosConversas(new Fake(), { ...FILTROS_INICIAIS, busca: '11987654374' }, 'u1', id)
    expect(comLead.chamadas).toEqual([['or', `id.eq.${id},telefone.like.*11987654374*`, { referencedTable: 'lead' }]])
    const semLead = aplicarFiltrosConversas(new Fake(), { ...FILTROS_INICIAIS, busca: '11987654374' }, 'u1', null)
    expect(semLead.chamadas).toEqual([['or', 'telefone.like.*11987654374*', { referencedTable: 'lead' }]])
  })

  it('celular de 11 dígitos sem parênteses continua buscando por telefone (não é CPF válido)', () => {
    const q = aplicarFiltrosConversas(new Fake(), { ...FILTROS_INICIAIS, busca: '11 98765-4321' }, 'u1')
    expect(q.chamadas).toEqual([['or', 'nome.ilike.*11 98765-4321*,telefone.like.*11987654321*', { referencedTable: 'lead' }]])
  })

  it('busca com telefone formatado procura também pelos dígitos', () => {
    const q = aplicarFiltrosConversas(new Fake(), { ...FILTROS_INICIAIS, busca: '(11) 98765' }, 'u1')
    expect(q.chamadas).toEqual([['or', 'nome.ilike.*11 98765*,telefone.like.*1198765*', { referencedTable: 'lead' }]])
  })
})

describe('sanitizarBusca', () => {
  it('remove caracteres reservados do PostgREST', () => {
    expect(sanitizarBusca('a,b(c)*d%e')).toBe('a b c d e')
    expect(sanitizarBusca('   ')).toBe('')
  })
})

describe('selectConversas', () => {
  it('inclui o embed de filtro só com tag', () => {
    expect(selectConversas(FILTROS_INICIAIS)).not.toContain('filtro:')
    expect(selectConversas(F({ tags: [U1] }))).toContain('filtro:lead_tags!inner(tag_id)')
  })
  it('lê a prévia de conversa_previas; !inner só com filtro de resposta', () => {
    expect(selectConversas(FILTROS_INICIAIS)).toContain('previas:conversa_previas(previa, tipo)')
    expect(selectConversas(FILTROS_INICIAIS)).not.toContain('ultima_mensagem_previa')
    expect(selectConversas(F({ status: 'nao_lidas' }))).not.toContain('!inner(previa')
    expect(selectConversas(F({ status: 'aguardando' }))).toContain('previas:conversa_previas!inner(previa, tipo, aguardando_resposta)')
    expect(selectConversas(F({ status: 'respondidas' }))).toContain('previas:conversa_previas!inner(previa, tipo, aguardando_resposta)')
  })
  it('traz o atendente principal do lead', () => {
    expect(selectConversas(FILTROS_INICIAIS)).toMatch(/lead:leads!inner\([^)]*responsavel_id/)
  })
})

describe('contagem, limpar e chips', () => {
  const nomes = {
    membros: new Map([[U1, 'Ana'], [U2, 'Bruno']]),
    etapas: new Map([[U1, 'Proposta']]),
    conexoes: new Map([[U1, 'Comercial']]),
    tags: new Map([[U1, 'VIP'], [U2, 'Quente']]),
  }

  it('conta grupos, não valores; busca e aba ficam fora', () => {
    expect(contarFiltros(FILTROS_INICIAIS)).toBe(0)
    expect(contarFiltros(F({ aba: 'minhas', busca: 'ana' }))).toBe(0)
    expect(contarFiltros(F({ atendentes: [U1, U2], tags: [U1], status: 'nao_lidas' }))).toBe(3)
    // Personalizado sem datas ainda não filtra.
    expect(contarFiltros(F({ periodo: 'personalizado' }))).toBe(0)
  })

  it('limpar tira painel e busca, mantém a aba', () => {
    expect(limparFiltros(F({ aba: 'minhas', busca: 'x', etapas: [U1], periodo: 'hoje' }))).toEqual(F({ aba: 'minhas' }))
  })

  it('remover um grupo', () => {
    const f = F({ periodo: 'personalizado', de: '2026-12-01', tags: [U1] })
    expect(semGrupo(f, 'periodo')).toEqual(F({ tags: [U1] }))
    expect(semGrupo(f, 'tags')).toEqual(F({ periodo: 'personalizado', de: '2026-12-01' }))
  })

  it('um chip por grupo: nome com um valor, contagem com vários', () => {
    const chips = chipsDosFiltros(
      F({ atendentes: [U1, 'sem'], etapas: [U1], status: 'aguardando', periodo: 'personalizado', de: '2026-12-01', ate: '2026-12-09', conexoes: [U1], tags: [U2] }),
      nomes,
    )
    expect(chips.map((c) => c.rotulo)).toEqual([
      'Atendentes: 2',
      'Etapa: Proposta',
      'Aguardando resposta',
      '01/12 a 09/12',
      'Conexão: Comercial',
      'Tag: Quente',
    ])
    expect(chips[0].titulo).toBe('Atendentes: Ana, Sem responsável')
    expect(chipsDosFiltros(F({ atendentes: ['sem'] }), nomes)[0].rotulo).toBe('Sem responsável')
    expect(chipsDosFiltros(F({ periodo: '7d' }), nomes)[0].rotulo).toBe('Últimos 7 dias')
    expect(chipsDosFiltros(F({ periodo: 'personalizado', ate: '2026-12-09' }), nomes)[0].rotulo).toBe('Até 09/12')
  })

  it('id sem nome (ainda carregando) vira contagem', () => {
    expect(chipsDosFiltros(F({ etapas: [U2] }), nomes)[0].rotulo).toBe('Etapas: 1')
  })

  it('intervalo vazio sem período', () => {
    expect(intervaloPeriodo(FILTROS_INICIAIS, AGORA)).toEqual({ desde: null, ate: null })
  })
})
