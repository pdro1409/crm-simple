import { toast } from 'sonner'
import { env } from './env'
import { supabase } from './supabase'

export type ErroApiCorpo = { erro: { codigo: string; mensagem: string } }

export class ApiError extends Error {
  readonly status: number
  readonly codigo: string
  /** Corpo completo da resposta de erro (campos extras ao lado de `erro`, ex.: `erros` do grafo, `atualizadoPor`, `leadId` no 409 `documento_duplicado`). */
  readonly dados: Record<string, unknown>

  constructor(status: number, codigo: string, mensagem: string, dados: Record<string, unknown> = {}) {
    super(mensagem)
    this.name = 'ApiError'
    this.status = status
    this.codigo = codigo
    this.dados = dados
  }
}

function ehErroApi(corpo: unknown): corpo is ErroApiCorpo {
  if (typeof corpo !== 'object' || corpo === null || !('erro' in corpo)) return false
  const erro = (corpo as { erro: unknown }).erro
  return typeof erro === 'object' && erro !== null && 'mensagem' in erro
}

type Opcoes = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  body?: unknown
  signal?: AbortSignal
}

const ouvintesProibido = new Set<(caminho: string) => void>()

/**
 * Avisa quando uma chamada volta 403 (o cargo pode ter mudado: é assim que a troca do próprio cargo
 * é percebida). Devolve a função que cancela.
 */
export function aoProibido(ouvinte: (caminho: string) => void): () => void {
  ouvintesProibido.add(ouvinte)
  return () => {
    ouvintesProibido.delete(ouvinte)
  }
}

async function tokenAtual(): Promise<string | null> {
  const { data } = await supabase.auth.getSession()
  return data.session?.access_token ?? null
}

export async function requisitar<R = unknown>(caminho: string, opcoes: Opcoes = {}): Promise<R> {
  const token = await tokenAtual()
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`

  let body: BodyInit | undefined
  if (opcoes.body instanceof FormData) {
    body = opcoes.body
  } else if (opcoes.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(opcoes.body)
  }

  let resposta: Response
  try {
    resposta = await fetch(`${env.apiUrl}${caminho}`, {
      method: opcoes.method ?? 'GET',
      headers,
      body,
      signal: opcoes.signal,
    })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new ApiError(0, 'rede', 'Sem conexão com o servidor.')
  }

  const texto = await resposta.text()
  let corpo: unknown = null
  if (texto) {
    try {
      corpo = JSON.parse(texto)
    } catch {
      corpo = texto
    }
  }

  if (!resposta.ok) {
    if (resposta.status === 403) for (const o of ouvintesProibido) o(caminho)
    if (ehErroApi(corpo)) {
      throw new ApiError(resposta.status, corpo.erro.codigo ?? 'erro', corpo.erro.mensagem, corpo as unknown as Record<string, unknown>)
    }
    throw new ApiError(resposta.status, 'erro', mensagemPadrao(resposta.status))
  }
  return corpo as R
}

function mensagemPadrao(status: number): string {
  if (status === 401) return 'Sessão expirada. Entre de novo.'
  if (status === 403) return 'Sem permissão.'
  if (status === 404) return 'Não encontrado.'
  if (status >= 500) return 'Erro no servidor. Tente de novo.'
  return 'Não foi possível concluir.'
}

export const api = {
  get: <R = unknown>(caminho: string, signal?: AbortSignal) => requisitar<R>(caminho, { signal }),
  post: <R = unknown>(caminho: string, body?: unknown) => requisitar<R>(caminho, { method: 'POST', body }),
  patch: <R = unknown>(caminho: string, body?: unknown) => requisitar<R>(caminho, { method: 'PATCH', body }),
  put: <R = unknown>(caminho: string, body?: unknown) => requisitar<R>(caminho, { method: 'PUT', body }),
  delete: <R = unknown>(caminho: string, body?: unknown) => requisitar<R>(caminho, { method: 'DELETE', body }),
}

export function mensagemDeErro(erro: unknown): string {
  if (erro instanceof ApiError) return erro.message
  if (erro instanceof Error && erro.message) return erro.message
  return 'Algo deu errado.'
}

/** Toast padrão para erros de mutação (409 e 422 trazem a mensagem da API). */
export function avisarErro(erro: unknown) {
  toast.error(mensagemDeErro(erro))
}
