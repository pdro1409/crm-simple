import { describe, expect, it } from 'vitest'
import { acoesResponsavel, podeReceberConversa } from './acoes'

describe('acoesResponsavel (Assumir/Transferir pelo cargo e pelo número)', () => {
  const eu = { usuarioId: 'u1', cargo: { acessoTotal: false }, permissoes: ['mensagens.ver' as const] }
  const admin = { usuarioId: 'a', cargo: { acessoTotal: true }, permissoes: [] }
  const perm = (transferir: boolean) => ({ conexaoId: 'c1', verTodas: false, iniciarConversa: false, transferir })

  it('assumir: só sem responsável e com o número (ou acesso total)', () => {
    expect(acoesResponsavel(eu, { responsavel_id: null }, perm(false)).podeAssumir).toBe(true)
    expect(acoesResponsavel(eu, { responsavel_id: null }, undefined).podeAssumir).toBe(false)
    expect(acoesResponsavel(eu, { responsavel_id: 'u2' }, perm(true)).podeAssumir).toBe(false)
    expect(acoesResponsavel(admin, { responsavel_id: null }, undefined).podeAssumir).toBe(true)
  })

  it('transferir: acesso total, responsável atual ou transferir no número', () => {
    expect(acoesResponsavel(eu, { responsavel_id: 'u1' }, perm(false)).podeTransferir).toBe(true)
    expect(acoesResponsavel(eu, { responsavel_id: 'u2' }, perm(false)).podeTransferir).toBe(false)
    expect(acoesResponsavel(eu, { responsavel_id: 'u2' }, perm(true)).podeTransferir).toBe(true)
    expect(acoesResponsavel(admin, { responsavel_id: 'u2' }, undefined).podeTransferir).toBe(true)
  })

  it('transferir exige mensagens.ver, mesmo sendo o responsável', () => {
    const semVer = { ...eu, permissoes: [] }
    expect(acoesResponsavel(semVer, { responsavel_id: 'u1' }, perm(true)).podeTransferir).toBe(false)
  })

  it('finalizada ou arquivada: nem assumir nem transferir (a API dá 409); em espera, sim', () => {
    for (const situacao of ['finalizada', 'arquivada'] as const) {
      expect(acoesResponsavel(admin, { responsavel_id: null, situacao }, undefined)).toEqual({
        podeAssumir: false,
        podeTransferir: false,
      })
      expect(acoesResponsavel(eu, { responsavel_id: 'u1', situacao }, perm(true)).podeTransferir).toBe(false)
    }
    expect(acoesResponsavel(eu, { responsavel_id: null, situacao: 'em_espera' }, perm(false)).podeAssumir).toBe(true)
    expect(acoesResponsavel(eu, { responsavel_id: 'u1', situacao: 'aberta' }, perm(false)).podeTransferir).toBe(true)
  })
})

describe('podeReceberConversa', () => {
  it('acesso total, ou número + mensagens.ver', () => {
    expect(podeReceberConversa({ acessoTotal: true, chaves: [] }, false)).toBe(true)
    expect(podeReceberConversa({ acessoTotal: false, chaves: ['mensagens.ver'] }, true)).toBe(true)
    expect(podeReceberConversa({ acessoTotal: false, chaves: ['mensagens.ver'] }, false)).toBe(false)
    expect(podeReceberConversa({ acessoTotal: false, chaves: ['funil.ver'] }, true)).toBe(false)
    expect(podeReceberConversa(undefined, true)).toBe(false)
  })
})
