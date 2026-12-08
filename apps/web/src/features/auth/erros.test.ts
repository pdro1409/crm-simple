import { describe, expect, it } from 'vitest'
import { mensagemErroNovaSenha, motivoErroLogin, resultadoEsqueciSenha, validarSenhas } from './erros'

describe('motivoErroLogin', () => {
  it.each([
    [{ message: 'Invalid login credentials', status: 400, code: 'invalid_credentials' }, 'credenciais'],
    [{ message: 'Invalid login credentials', status: 400 }, 'credenciais'],
    [{ message: 'Email not confirmed', status: 400, code: 'email_not_confirmed' }, 'email_nao_confirmado'],
    [{ message: 'Request rate limit reached', status: 429, code: 'over_request_rate_limit' }, 'muitas_tentativas'],
    [{ message: 'Too many requests' }, 'muitas_tentativas'],
    [{ message: 'Failed to fetch', name: 'AuthRetryableFetchError' }, 'rede'],
    [{ message: 'Database error querying schema', status: 500 }, 'outro'],
  ])('%o → %s', (erro, motivo) => {
    expect(motivoErroLogin(erro)).toBe(motivo)
  })
})

describe('resultadoEsqueciSenha', () => {
  it('não revela se o e-mail existe', () => {
    expect(resultadoEsqueciSenha(null)).toBe('enviado')
    expect(resultadoEsqueciSenha({ message: 'User not found', status: 400 })).toBe('enviado')
  })
  it('limite e rede aparecem', () => {
    expect(resultadoEsqueciSenha({ message: 'email rate limit exceeded', status: 429 })).toBe('muitas_tentativas')
    expect(resultadoEsqueciSenha({ message: 'Failed to fetch' })).toBe('rede')
  })
})

describe('validarSenhas', () => {
  it('mínimo de 8 caracteres', () => {
    expect(validarSenhas('1234567', '1234567')).toEqual({ senha: 'A senha precisa ter pelo menos 8 caracteres.' })
  })
  it('confirmação diferente ou vazia', () => {
    expect(validarSenhas('senha-forte-1', 'senha-forte-2')).toEqual({ confirmacao: 'As senhas não conferem.' })
    expect(validarSenhas('senha-forte-1', '')).toEqual({ confirmacao: 'Repita a senha.' })
  })
  it('válidas', () => {
    expect(validarSenhas('senha-forte-1', 'senha-forte-1')).toEqual({})
  })
})

describe('mensagemErroNovaSenha', () => {
  it('senha igual à anterior', () => {
    expect(mensagemErroNovaSenha({ code: 'same_password', message: 'New password should be different from the old password.' })).toBe(
      'A nova senha precisa ser diferente da atual.',
    )
  })
})
