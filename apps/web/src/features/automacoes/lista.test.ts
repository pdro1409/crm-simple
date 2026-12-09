import { beforeEach, describe, expect, it } from 'vitest'
import { CHAVE_SEM_GRUPO, contarNoGrupo, lerRecolhidos, montarSecoes, salvarRecolhidos, textoExcluirGrupo } from './lista'
import type { AutomacaoLista, GrupoAutomacao, StatusAutomacao } from './tipos'

function auto(nome: string, grupo_id: string | null, status: StatusAutomacao = 'ativa', extra: Partial<AutomacaoLista> = {}) {
  return {
    id: nome,
    conta_id: 'c',
    nome,
    grupo_id,
    status,
    precisa_revisao: false,
    versao_publicada_id: status === 'rascunho' ? null : 'v',
    excluido_em: null,
    criado_em: '2026-12-08T10:00:00Z',
    atualizado_em: '2026-12-08T10:00:00Z',
    rascunho: null,
    versao: null,
    ...extra,
  } as AutomacaoLista
}
const grupo = (id: string, nome: string) => ({ id, nome, conta_id: 'c', criado_em: '2026-12-08T10:00:00Z' }) as GrupoAutomacao

const grupos = [grupo('g2', 'Pós-venda'), grupo('g1', 'Boas-vindas'), grupo('g3', 'Vazio')]
const automacoes = [
  auto('Zeta', 'g1'),
  auto('Alfa', 'g1', 'rascunho'),
  auto('Retorno', 'g2', 'pausada', { precisa_revisao: true }),
  auto('Solta', null),
  auto('Órfã', 'grupo-apagado', 'rascunho'),
]

describe('montarSecoes', () => {
  it('completo: grupos em ordem alfabética, vazios incluídos, "Sem grupo" por último', () => {
    const s = montarSecoes({ automacoes, grupos, busca: '', status: 'todos', completo: true })
    expect(s.map((x) => x.nome)).toEqual(['Boas-vindas', 'Pós-venda', 'Vazio', 'Sem grupo'])
    expect(s[0]!.itens.map((a) => a.nome)).toEqual(['Alfa', 'Zeta'])
    expect(s[2]!.itens).toEqual([])
    expect(s[3]!.chave).toBe(CHAVE_SEM_GRUPO)
    expect(s[3]!.itens.map((a) => a.nome)).toEqual(['Órfã', 'Solta'])
  })

  it('atendente: só ativas, e some o grupo sem fluxo visível', () => {
    const s = montarSecoes({ automacoes, grupos, busca: '', status: 'todos', completo: false })
    expect(s.map((x) => [x.nome, x.itens.map((a) => a.nome)])).toEqual([
      ['Boas-vindas', ['Zeta']],
      ['Sem grupo', ['Solta']],
    ])
  })

  it('busca ignora acento e caixa; com filtro, seção vazia some', () => {
    const s = montarSecoes({ automacoes, grupos, busca: 'ORFA', status: 'todos', completo: true })
    expect(s.map((x) => [x.nome, x.itens.map((a) => a.nome)])).toEqual([['Sem grupo', ['Órfã']]])
  })

  it('filtros de status e "precisa de revisão"', () => {
    const pausadas = montarSecoes({ automacoes, grupos, busca: '', status: 'pausada', completo: true })
    expect(pausadas.flatMap((x) => x.itens.map((a) => a.nome))).toEqual(['Retorno'])
    const revisao = montarSecoes({ automacoes, grupos, busca: '', status: 'revisao', completo: true })
    expect(revisao.flatMap((x) => x.itens.map((a) => a.nome))).toEqual(['Retorno'])
  })

  it('nada criado: sem seções (estado vazio de primeira vez)', () => {
    expect(montarSecoes({ automacoes: [], grupos: [], busca: '', status: 'todos', completo: true })).toEqual([])
    expect(montarSecoes({ automacoes: [], grupos, busca: '', status: 'todos', completo: false })).toEqual([])
  })
})

describe('grupos', () => {
  beforeEach(() => localStorage.clear())

  it('conta os fluxos do grupo e monta o aviso de exclusão', () => {
    expect(contarNoGrupo(automacoes, 'g1')).toBe(2)
    expect(textoExcluirGrupo(0)).toBe('O grupo está vazio.')
    expect(textoExcluirGrupo(1)).toBe('O fluxo vai para Sem grupo.')
    expect(textoExcluirGrupo(5)).toBe('Os 5 fluxos vão para Sem grupo.')
  })

  it('recolhidos ficam no localStorage; valor estragado vira vazio', () => {
    salvarRecolhidos(new Set(['g1', CHAVE_SEM_GRUPO]))
    expect([...lerRecolhidos()]).toEqual(['g1', CHAVE_SEM_GRUPO])
    localStorage.setItem('atendy:automacoes:grupos-recolhidos', '{quebrado')
    expect(lerRecolhidos().size).toBe(0)
  })
})
