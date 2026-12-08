/**
 * Lê o tipo do link de autenticação (convite, redefinição de senha ou link expirado).
 * O supabase-js consome o hash da URL ao iniciar, então o hash é capturado na carga deste
 * módulo, que `main.tsx` importa antes de tudo.
 */

export type TipoLinkAuth = 'convite' | 'redefinicao' | 'expirado' | 'desconhecido'

export type LinkAuth = { tipo: TipoLinkAuth; codigoErro: string | null }

function parametros(texto: string): URLSearchParams {
  return new URLSearchParams(texto.replace(/^[#?]/, ''))
}

/** Interpreta hash e query do link que o Supabase manda por e-mail. Erro no link tem prioridade. */
export function detectarLinkAuth(hash: string, busca: string): LinkAuth {
  const h = parametros(hash)
  const q = parametros(busca)
  const ler = (chave: string) => h.get(chave) ?? q.get(chave)

  const codigoErro = ler('error_code')
  if (codigoErro || ler('error')) return { tipo: 'expirado', codigoErro: codigoErro ?? ler('error') }

  const tipo = ler('type')
  if (tipo === 'invite') return { tipo: 'convite', codigoErro: null }
  if (tipo === 'recovery') return { tipo: 'redefinicao', codigoErro: null }
  return { tipo: 'desconhecido', codigoErro: null }
}

const inicial: LinkAuth =
  typeof window === 'undefined'
    ? { tipo: 'desconhecido', codigoErro: null }
    : detectarLinkAuth(window.location.hash, window.location.search)

let eventoRecuperacao = false

/** Chamado pelo provedor de sessão quando o Supabase emite `PASSWORD_RECOVERY`. */
export function marcarEventoRecuperacao() {
  eventoRecuperacao = true
}

/** Link com que a página foi aberta; o evento `PASSWORD_RECOVERY` vale como redefinição. */
export function linkAuthAtual(): LinkAuth {
  if (inicial.tipo === 'desconhecido' && eventoRecuperacao) return { tipo: 'redefinicao', codigoErro: null }
  return inicial
}

/** Decide a variante da tela "Definir senha". Sem sessão e sem erro no link, o link é tratado como inválido. */
export function varianteDefinirSenha(link: LinkAuth, temSessao: boolean): 'convite' | 'redefinicao' | 'expirado' {
  if (link.tipo === 'expirado') return 'expirado'
  if (!temSessao) return 'expirado'
  if (link.tipo === 'redefinicao') return 'redefinicao'
  return 'convite'
}
