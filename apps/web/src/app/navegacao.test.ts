import { describe, expect, it } from 'vitest'
import type { Chave } from '@/lib/permissoes'
import { secoesPermitidas } from '@/features/config/secoes'
import { itensPrincipais, primeiraTela, rotuloItem } from './navegacao'

const admin = { cargo: { acessoTotal: true }, permissoes: [] }
const cargo = (...permissoes: Chave[]) => ({ cargo: { acessoTotal: false }, permissoes })

describe('rotuloItem', () => {
  it('inclui o total de não lidas no nome acessível', () => {
    expect(rotuloItem('Mensagens', 0)).toBe('Mensagens')
    expect(rotuloItem('Mensagens', 1)).toBe('Mensagens, 1 conversa não lida')
    expect(rotuloItem('Mensagens', 128)).toBe('Mensagens, 128 conversas não lidas')
  })
  it('avisa a conexão caída', () => {
    expect(rotuloItem('Configurações', 0, true)).toBe('Configurações, alguma conexão não está conectada')
  })
})

describe('itensPrincipais', () => {
  it('acesso total: tudo, com Conexões dentro de Configurações', () => {
    expect(itensPrincipais(admin).map((i) => i.rotulo)).toEqual(['Mensagens', 'Funil', 'Leads', 'Automações', 'Configurações'])
  })
  it('cada tela pela sua chave ver; sem seção visível, Configurações some', () => {
    expect(itensPrincipais(cargo('mensagens.ver', 'leads.ver')).map((i) => i.rotulo)).toEqual(['Mensagens', 'Leads'])
    expect(itensPrincipais(cargo('funil.mover')).map((i) => i.rotulo)).toEqual([])
  })
  it('Automações pela chave automacoes.ver', () => {
    expect(itensPrincipais(cargo('mensagens.ver', 'automacoes.ver')).map((i) => i.rotulo)).toEqual(['Mensagens', 'Automações'])
  })
  it('uma chave de Configurações já mostra o item', () => {
    expect(itensPrincipais(cargo('tags.gerenciar')).map((i) => i.rotulo)).toEqual(['Configurações'])
  })
})

describe('primeiraTela', () => {
  it('é a primeira tela permitida, na ordem do menu', () => {
    expect(primeiraTela(admin)).toBe('/mensagens')
    expect(primeiraTela(cargo('leads.ver', 'funil.ver'))).toBe('/funil')
    expect(primeiraTela(cargo('automacoes.ver'))).toBe('/automacoes')
    expect(primeiraTela(cargo('funis.gerenciar'))).toBe('/configuracoes')
    expect(primeiraTela(cargo())).toBeNull()
  })
})

describe('secoesPermitidas', () => {
  it('Usuários e Cargos só com acesso total; as outras pela chave', () => {
    expect(secoesPermitidas(admin).map((s) => s.rotulo)).toEqual([
      'Conexões',
      'Usuários',
      'Cargos',
      'Funis',
      'Tags',
      'Horário comercial',
    ])
    expect(secoesPermitidas(cargo('conexoes.gerenciar', 'tags.gerenciar')).map((s) => s.rotulo)).toEqual(['Conexões', 'Tags'])
  })
  it('Horário comercial com automacoes.editar', () => {
    expect(secoesPermitidas(cargo('automacoes.ver', 'automacoes.editar')).map((s) => s.rotulo)).toEqual(['Horário comercial'])
    expect(secoesPermitidas(cargo('automacoes.ver')).map((s) => s.rotulo)).toEqual([])
  })
})
