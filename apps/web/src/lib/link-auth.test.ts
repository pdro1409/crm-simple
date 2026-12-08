import { describe, expect, it } from 'vitest'
import { detectarLinkAuth, varianteDefinirSenha } from './link-auth'

describe('detectarLinkAuth', () => {
  it('convite pelo hash (fluxo implícito)', () => {
    expect(detectarLinkAuth('#access_token=tk&expires_in=3600&refresh_token=rt&token_type=bearer&type=invite', '')).toEqual({
      tipo: 'convite',
      codigoErro: null,
    })
  })

  it('redefinição pelo hash', () => {
    expect(detectarLinkAuth('#access_token=tk&type=recovery', '').tipo).toBe('redefinicao')
  })

  it('tipo na query (fluxo PKCE)', () => {
    expect(detectarLinkAuth('', '?code=abc&type=recovery').tipo).toBe('redefinicao')
  })

  it('link expirado no hash', () => {
    expect(
      detectarLinkAuth('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired', ''),
    ).toEqual({ tipo: 'expirado', codigoErro: 'otp_expired' })
  })

  it('erro na query também conta como expirado, mesmo com type', () => {
    expect(detectarLinkAuth('', '?error=access_denied&type=invite').tipo).toBe('expirado')
  })

  it('sem nada: desconhecido', () => {
    expect(detectarLinkAuth('', '').tipo).toBe('desconhecido')
  })
})

describe('varianteDefinirSenha', () => {
  const link = (tipo: 'convite' | 'redefinicao' | 'expirado' | 'desconhecido') => ({ tipo, codigoErro: null })

  it('convite e redefinição exigem sessão', () => {
    expect(varianteDefinirSenha(link('convite'), true)).toBe('convite')
    expect(varianteDefinirSenha(link('redefinicao'), true)).toBe('redefinicao')
    expect(varianteDefinirSenha(link('convite'), false)).toBe('expirado')
    expect(varianteDefinirSenha(link('redefinicao'), false)).toBe('expirado')
  })

  it('erro no link vence a sessão', () => {
    expect(varianteDefinirSenha(link('expirado'), true)).toBe('expirado')
  })

  it('sessão sem tipo conhecido cai em convite (link de convite antigo sem type)', () => {
    expect(varianteDefinirSenha(link('desconhecido'), true)).toBe('convite')
  })
})
