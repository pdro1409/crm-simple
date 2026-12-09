import { useCallback, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import {
  dataValida,
  documentoDaBusca,
  idValido,
  ROTULO_PERIODO,
  ROTULO_STATUS,
  SEM_RESPONSAVEL,
  type FiltrosInbox,
  type PeriodoConversa,
  type StatusConversa,
} from './filtros'

/** Até quantos valores por filtro a URL aceita (link colado com lixo não vira consulta gigante). */
const MAX_VALORES = 50

function lista(p: URLSearchParams, chave: string, valido: (v: string) => boolean): string[] {
  const bruto = p.get(chave)
  if (!bruto) return []
  const vistos = new Set<string>()
  for (const v of bruto.split(',')) {
    const t = v.trim()
    if (t && valido(t)) vistos.add(t.toLowerCase())
    if (vistos.size >= MAX_VALORES) break
  }
  return [...vistos]
}

function umDe<T extends string>(v: string | null, opcoes: readonly T[]): T | null {
  return v && (opcoes as readonly string[]).includes(v) ? (v as T) : null
}

const STATUS = Object.keys(ROTULO_STATUS) as StatusConversa[]
const PERIODOS = Object.keys(ROTULO_PERIODO) as PeriodoConversa[]

/**
 * Filtros da lista a partir da URL. Formato: `q`, `aba=minhas`, `resp=sem,<uuid>`, `etapa=<uuid>,…`,
 * `status=nao_lidas|aguardando|respondidas`, `periodo=hoje|7d|30d|personalizado` (+ `de`/`ate` `AAAA-MM-DD`),
 * `conexao=<uuid>,…`, `tag=<uuid>,…`. Valor inválido é ignorado. `aba=sem_responsavel` (links antigos) vira `resp=sem`.
 */
export function filtrosDaUrl(p: URLSearchParams): FiltrosInbox {
  const abaBruta = p.get('aba')
  const atendentes = lista(p, 'resp', (v) => v === SEM_RESPONSAVEL || idValido(v))
  if (abaBruta === 'sem_responsavel' && !atendentes.includes(SEM_RESPONSAVEL)) atendentes.unshift(SEM_RESPONSAVEL)

  const periodo = umDe(p.get('periodo'), PERIODOS)
  let de: string | null = null
  let ate: string | null = null
  if (periodo === 'personalizado') {
    de = dataValida(p.get('de')) ? p.get('de') : null
    ate = dataValida(p.get('ate')) ? p.get('ate') : null
    // De depois do até: troca (o link continua útil).
    if (de && ate && de > ate) [de, ate] = [ate, de]
  }

  return {
    aba: abaBruta === 'minhas' && atendentes.length === 0 ? 'minhas' : 'todas',
    busca: (p.get('q') ?? '').slice(0, 60),
    atendentes,
    etapas: lista(p, 'etapa', idValido),
    status: umDe(p.get('status'), STATUS),
    periodo,
    de,
    ate,
    conexoes: lista(p, 'conexao', idValido),
    tags: lista(p, 'tag', idValido),
  }
}

export function urlDosFiltros(f: FiltrosInbox): URLSearchParams {
  const p = new URLSearchParams()
  // CPF/CNPJ nunca vai para a URL (histórico do navegador, logs, link copiado).
  const busca = f.busca.trim()
  if (busca && !documentoDaBusca(busca)) p.set('q', f.busca)
  if (f.aba === 'minhas') p.set('aba', 'minhas')
  if (f.atendentes.length) p.set('resp', f.atendentes.join(','))
  if (f.etapas.length) p.set('etapa', f.etapas.join(','))
  if (f.status) p.set('status', f.status)
  if (f.periodo) p.set('periodo', f.periodo)
  if (f.periodo === 'personalizado') {
    if (f.de) p.set('de', f.de)
    if (f.ate) p.set('ate', f.ate)
  }
  if (f.conexoes.length) p.set('conexao', f.conexoes.join(','))
  if (f.tags.length) p.set('tag', f.tags.join(','))
  return p
}

/**
 * Filtros da lista de conversas guardados na URL (link compartilhável; continuam ao abrir uma conversa).
 * Busca por CPF/CNPJ fica só na memória da página. Sem `conversas.ver_todas`, o filtro de atendente só aceita
 * "Sem responsável" (a pessoa só vê as próprias e as sem responsável).
 */
export function useFiltrosInbox(podeVerTodas: boolean): [FiltrosInbox, (f: FiltrosInbox) => void] {
  const [params, setParams] = useSearchParams()
  const [buscaDocumento, setBuscaDocumento] = useState('')
  const filtros = useMemo(() => {
    const f = filtrosDaUrl(params)
    const atendentes = podeVerTodas ? f.atendentes : f.atendentes.filter((a) => a === SEM_RESPONSAVEL)
    return { ...f, atendentes, busca: buscaDocumento || f.busca }
  }, [params, buscaDocumento, podeVerTodas])
  const mudar = useCallback(
    (f: FiltrosInbox) => {
      setBuscaDocumento(documentoDaBusca(f.busca.trim()) ? f.busca : '')
      setParams(urlDosFiltros(f), { replace: true })
    },
    [setParams],
  )
  return [filtros, mudar]
}

