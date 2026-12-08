import { describe, expect, it, vi } from 'vitest'
import { corpoEdicaoConexao } from './hooks'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

const conexao = { nome: 'Comercial', funil_entrada_id: 'f1', evolution_url: 'https://evo.test', instancia: 'comercial' }
const form = { nome: 'Comercial', funilEntradaId: 'f1', evolutionUrl: 'https://evo.test', instancia: 'comercial', token: '' }

describe('corpoEdicaoConexao', () => {
  it('sem mudança, corpo vazio (token em branco mantém o atual)', () => {
    expect(corpoEdicaoConexao(conexao, form)).toEqual({})
  })
  it('manda só o que mudou, com espaços aparados', () => {
    expect(
      corpoEdicaoConexao(conexao, { ...form, evolutionUrl: ' https://nova.test ', instancia: 'vendas', token: 'token-de-teste' }),
    ).toEqual({ evolutionUrl: 'https://nova.test', instancia: 'vendas', token: 'token-de-teste' })
    expect(corpoEdicaoConexao(conexao, { ...form, nome: 'Vendas', funilEntradaId: 'f2' })).toEqual({
      nome: 'Vendas',
      funilEntradaId: 'f2',
    })
  })
})
