import { describe, expect, it } from 'vitest'
import { acoesResponsavel, flagsDoPerfil, perfilDasFlags } from './perfis'

describe('perfis de acesso', () => {
  it('perfil → flags', () => {
    expect(flagsDoPerfil('atendente')).toEqual({ verTodas: false, iniciarConversa: false, transferir: false })
    expect(flagsDoPerfil('supervisor')).toEqual({ verTodas: true, iniciarConversa: true, transferir: true })
    const atuais = { verTodas: true, iniciarConversa: false, transferir: true }
    expect(flagsDoPerfil('personalizado', atuais)).toEqual(atuais)
    expect(flagsDoPerfil('personalizado', atuais)).not.toBe(atuais)
  })

  it('flags → perfil', () => {
    expect(perfilDasFlags({ verTodas: false, iniciarConversa: false, transferir: false })).toBe('atendente')
    expect(perfilDasFlags({ verTodas: true, iniciarConversa: true, transferir: true })).toBe('supervisor')
    expect(perfilDasFlags({ verTodas: true, iniciarConversa: false, transferir: false })).toBe('personalizado')
    expect(perfilDasFlags({ verTodas: false, iniciarConversa: true, transferir: true })).toBe('personalizado')
  })

  it('ida e volta: o perfil das flags de um perfil fixo é ele mesmo', () => {
    for (const p of ['atendente', 'supervisor'] as const) expect(perfilDasFlags(flagsDoPerfil(p))).toBe(p)
  })
})

describe('acoesResponsavel (Assumir/Transferir pelas permissões)', () => {
  const eu = { papel: 'atendente', usuarioId: 'u1' }
  const perm = (transferir: boolean) => ({ conexaoId: 'c1', verTodas: false, iniciarConversa: false, transferir })

  it('assumir: só sem responsável e com o número (ou admin)', () => {
    expect(acoesResponsavel(eu, { responsavel_id: null }, perm(false)).podeAssumir).toBe(true)
    expect(acoesResponsavel(eu, { responsavel_id: null }, undefined).podeAssumir).toBe(false)
    expect(acoesResponsavel(eu, { responsavel_id: 'u2' }, perm(true)).podeAssumir).toBe(false)
    expect(acoesResponsavel({ papel: 'admin', usuarioId: 'a' }, { responsavel_id: null }, undefined).podeAssumir).toBe(true)
  })

  it('transferir: admin, responsável atual ou permissão no número', () => {
    expect(acoesResponsavel(eu, { responsavel_id: 'u1' }, perm(false)).podeTransferir).toBe(true)
    expect(acoesResponsavel(eu, { responsavel_id: 'u2' }, perm(false)).podeTransferir).toBe(false)
    expect(acoesResponsavel(eu, { responsavel_id: 'u2' }, perm(true)).podeTransferir).toBe(true)
    expect(acoesResponsavel({ papel: 'admin', usuarioId: 'a' }, { responsavel_id: 'u2' }, undefined).podeTransferir).toBe(true)
  })
})
