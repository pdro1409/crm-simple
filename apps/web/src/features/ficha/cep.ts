export type ResultadoCep =
  | { tipo: 'ok'; logradouro: string; bairro: string; cidade: string; uf: string }
  | { tipo: 'nao_encontrado' }
  | { tipo: 'falha' }

type RespostaViaCep = { erro?: boolean | string; logradouro?: string; bairro?: string; localidade?: string; uf?: string }

/**
 * Consulta o ViaCEP (`https://viacep.com.br/ws/<8 dígitos>/json/`). `erro: true` vira `nao_encontrado`;
 * rede fora, timeout (5 s) ou resposta estranha viram `falha`. Nunca lança.
 */
export async function consultarCep(
  cep: string,
  opcoes: { fetch?: typeof fetch; signal?: AbortSignal } = {},
): Promise<ResultadoCep> {
  const d = cep.replace(/\D/g, '')
  if (d.length !== 8) return { tipo: 'nao_encontrado' }
  const buscar = opcoes.fetch ?? fetch
  const tempo = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(5000) : undefined
  const sinais = [opcoes.signal, tempo].filter((s): s is AbortSignal => Boolean(s))
  const signal = sinais.length > 1 && typeof AbortSignal.any === 'function' ? AbortSignal.any(sinais) : sinais[0]
  try {
    const r = await buscar(`https://viacep.com.br/ws/${d}/json/`, { signal })
    if (r.status === 400) return { tipo: 'nao_encontrado' }
    if (!r.ok) return { tipo: 'falha' }
    const corpo = (await r.json()) as RespostaViaCep
    if (corpo.erro === true || corpo.erro === 'true') return { tipo: 'nao_encontrado' }
    return {
      tipo: 'ok',
      logradouro: corpo.logradouro ?? '',
      bairro: corpo.bairro ?? '',
      cidade: corpo.localidade ?? '',
      uf: corpo.uf ?? '',
    }
  } catch {
    return { tipo: 'falha' }
  }
}
