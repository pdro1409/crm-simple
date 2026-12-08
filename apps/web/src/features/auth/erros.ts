/** Erro do Supabase Auth reduzido ao que a tela precisa. */
export type ErroAuth = { message?: string; status?: number; code?: string; name?: string }

export type MotivoErroLogin = 'credenciais' | 'email_nao_confirmado' | 'muitas_tentativas' | 'rede' | 'outro'

export const MENSAGEM_LOGIN: Record<MotivoErroLogin, string> = {
  credenciais: 'E-mail ou senha incorretos.',
  email_nao_confirmado: 'Confirme seu e-mail pelo link que enviamos.',
  muitas_tentativas: 'Muitas tentativas. Tente de novo em alguns minutos.',
  rede: 'Sem conexão. Confira a internet e tente de novo.',
  outro: 'Não foi possível entrar. Tente de novo.',
}

function ehRede(e: ErroAuth): boolean {
  const m = (e.message ?? '').toLowerCase()
  return e.name === 'AuthRetryableFetchError' || m.includes('failed to fetch') || m.includes('network')
}

export function ehMuitasTentativas(e: ErroAuth): boolean {
  const m = (e.message ?? '').toLowerCase()
  return (
    e.status === 429 ||
    e.code === 'over_request_rate_limit' ||
    e.code === 'over_email_send_rate_limit' ||
    m.includes('rate limit') ||
    m.includes('too many')
  )
}

export function motivoErroLogin(e: ErroAuth): MotivoErroLogin {
  const m = (e.message ?? '').toLowerCase()
  if (ehMuitasTentativas(e)) return 'muitas_tentativas'
  if (e.code === 'email_not_confirmed' || m.includes('email not confirmed')) return 'email_nao_confirmado'
  if (e.code === 'invalid_credentials' || m.includes('invalid login')) return 'credenciais'
  if (ehRede(e)) return 'rede'
  return 'outro'
}

/** Esqueci minha senha: só limite e rede aparecem; o resto vira "enviado" para não revelar quem tem conta. */
export function resultadoEsqueciSenha(e: ErroAuth | null): 'enviado' | 'muitas_tentativas' | 'rede' {
  if (!e) return 'enviado'
  if (ehMuitasTentativas(e)) return 'muitas_tentativas'
  if (ehRede(e)) return 'rede'
  return 'enviado'
}

export const SENHA_MINIMA = 8

export type ErrosSenha = { senha?: string; confirmacao?: string }

export function validarSenhas(senha: string, confirmacao: string): ErrosSenha {
  const erros: ErrosSenha = {}
  if (senha.length < SENHA_MINIMA) erros.senha = `A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.`
  if (!confirmacao) erros.confirmacao = 'Repita a senha.'
  else if (senha !== confirmacao) erros.confirmacao = 'As senhas não conferem.'
  return erros
}

export function mensagemErroNovaSenha(e: ErroAuth): string {
  const m = (e.message ?? '').toLowerCase()
  if (e.code === 'same_password' || m.includes('should be different')) return 'A nova senha precisa ser diferente da atual.'
  if (e.code === 'weak_password' || m.includes('password should')) return 'Senha fraca. Use pelo menos 8 caracteres, misturando letras e números.'
  if (ehMuitasTentativas(e)) return MENSAGEM_LOGIN.muitas_tentativas
  if (ehRede(e)) return MENSAGEM_LOGIN.rede
  return 'Não foi possível salvar a senha. Tente de novo.'
}
