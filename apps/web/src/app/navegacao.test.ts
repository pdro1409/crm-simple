import { describe, expect, it } from 'vitest'
import { itensPrincipais, rotuloItem } from './navegacao'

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
  it('admin: Conexões sai da barra e Configurações fica', () => {
    expect(itensPrincipais('admin').map((i) => i.rotulo)).toEqual(['Mensagens', 'Funil', 'Leads', 'Configurações'])
  })
  it('atendente: Configurações fica (só com "Meu perfil")', () => {
    expect(itensPrincipais('atendente').map((i) => i.rotulo)).toEqual(['Mensagens', 'Funil', 'Leads', 'Configurações'])
  })
})
