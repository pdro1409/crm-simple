import { describe, expect, it } from 'vitest'
import { aplicarFiltrosConversas, FILTROS_INICIAIS, sanitizarBusca, selectConversas, type ConsultaFiltravel } from './filtros'

class Fake implements ConsultaFiltravel<Fake> {
  chamadas: [string, ...unknown[]][] = []
  eq(c: string, v: string) {
    this.chamadas.push(['eq', c, v])
    return this
  }
  is(c: string, v: null) {
    this.chamadas.push(['is', c, v])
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
    const q = aplicarFiltrosConversas(new Fake(), { ...FILTROS_INICIAIS, aba: 'minhas' }, 'u1')
    expect(q.chamadas).toEqual([['eq', 'responsavel_id', 'u1']])
  })

  it('aba Sem responsável usa is null', () => {
    const q = aplicarFiltrosConversas(new Fake(), { ...FILTROS_INICIAIS, aba: 'sem_responsavel' }, 'u1')
    expect(q.chamadas).toEqual([['is', 'responsavel_id', null]])
  })

  it('conexão e tag', () => {
    const q = aplicarFiltrosConversas(new Fake(), { ...FILTROS_INICIAIS, conexaoId: 'c1', tagId: 't1' }, 'u1')
    expect(q.chamadas).toEqual([
      ['eq', 'conexao_id', 'c1'],
      ['eq', 'lead.filtro.tag_id', 't1'],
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
    expect(selectConversas(false)).not.toContain('filtro:')
    expect(selectConversas(true)).toContain('filtro:lead_tags!inner(tag_id)')
  })
  it('lê a prévia de conversa_previas', () => {
    expect(selectConversas(false)).toContain('previas:conversa_previas(previa, tipo)')
    expect(selectConversas(false)).not.toContain('ultima_mensagem_previa')
  })
})
