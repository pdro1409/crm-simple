import { describe, expect, it } from 'vitest'
import type { PermissaoConexao } from '../permissoes/perfis'
import { montarOpcoesNumero } from './seletor-numero'

const conexoes = [
  { id: 'c1', nome: 'Vendas', numero: '5511999990001', status: 'conectado' as const },
  { id: 'c2', nome: 'Suporte', numero: '5511999990002', status: 'conectado' as const },
  { id: 'c3', nome: 'Pós-venda', numero: null, status: 'desconectado' as const },
  { id: 'c4', nome: 'Financeiro', numero: '5511999990004', status: 'conectado' as const },
]

const perm = (conexaoId: string, iniciarConversa: boolean): PermissaoConexao => ({
  conexaoId,
  iniciarConversa,
  verTodas: false,
  transferir: false,
})

describe('montarOpcoesNumero', () => {
  it('com conversa, sem conversa + permitido, desconectado e sem permissão', () => {
    const opcoes = montarOpcoesNumero({
      conexoes,
      conversasDoLead: [{ id: 'cv1', conexao_id: 'c1' }],
      permissoes: new Map([
        ['c1', perm('c1', false)],
        ['c2', perm('c2', true)],
        ['c3', perm('c3', true)],
        ['c4', perm('c4', false)],
      ]),
      admin: false,
    })
    expect(opcoes.map((o) => [o.conexaoId, o.acao, o.conversaId ?? o.motivo ?? null])).toEqual([
      ['c1', 'abrir', 'cv1'],
      ['c2', 'iniciar', null],
      ['c3', 'indisponivel', 'Número desconectado'],
    ])
  })

  it('conversa existente aparece mesmo sem permissão de iniciar e com o número fora', () => {
    const opcoes = montarOpcoesNumero({
      conexoes,
      conversasDoLead: [{ id: 'cv3', conexao_id: 'c3' }],
      permissoes: new Map(),
      admin: false,
    })
    expect(opcoes).toEqual([
      { conexaoId: 'c3', nome: 'Pós-venda', numero: null, status: 'desconectado', acao: 'abrir', conversaId: 'cv3' },
    ])
  })

  it('admin pode iniciar em qualquer número conectado', () => {
    const opcoes = montarOpcoesNumero({
      conexoes: [...conexoes, { id: 'c5', nome: 'QR', numero: null, status: 'aguardando_qr' as const }],
      conversasDoLead: [],
      permissoes: new Map(),
      admin: true,
    })
    expect(opcoes.map((o) => [o.conexaoId, o.acao, o.motivo])).toEqual([
      ['c1', 'iniciar', undefined],
      ['c2', 'iniciar', undefined],
      ['c3', 'indisponivel', 'Número desconectado'],
      ['c4', 'iniciar', undefined],
      ['c5', 'indisponivel', 'Aguardando QR'],
    ])
  })
})
