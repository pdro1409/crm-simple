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
import { ABA_PADRAO, ehAba } from './abas-atendimento'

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
 * Filtros da lista a partir da URL. Formato: `q`, `aba=na_fila|em_espera|…` (sem `aba`: Em atendimento),
 * `escopo=minhas`, `resp=sem,<uuid>`, `etapa=<uuid>,…`,
 * `status=nao_lidas|aguardando|respondidas`, `periodo=hoje|7d|30d|personalizado` (+ `de`/`ate` `AAAA-MM-DD`),
 * `conexao=<uuid>,…`, `tag=<uuid>,…`. Valor inválido é ignorado. Links antigos: `aba=sem_responsavel` vira
 * `aba=na_fila` (sem `resp`) e `aba=minhas` vira `escopo=minhas`.
 */
export function filtrosDaUrl(p: URLSearchParams): FiltrosInbox {
  const abaBruta = p.get('aba')
  // Link antigo `aba=sem_responsavel`: hoje é a aba Na fila (aberta, sem responsável), sem filtro de atendente.
  const legadoSemResponsavel = abaBruta === 'sem_responsavel'
  const atendentes = legadoSemResponsavel ? [] : lista(p, 'resp', (v) => v === SEM_RESPONSAVEL || idValido(v))

  const periodo = umDe(p.get('periodo'), PERIODOS)
  let de: string | null = null
  let ate: string | null = null
  if (periodo === 'personalizado') {
    de = dataValida(p.get('de')) ? p.get('de') : null
    ate = dataValida(p.get('ate')) ? p.get('ate') : null
    // De depois do até: troca (o link continua útil).
    if (de && ate && de > ate) [de, ate] = [ate, de]
  }

  const minhas = abaBruta === 'minhas' || p.get('escopo') === 'minhas'
  return {
    aba: legadoSemResponsavel ? 'na_fila' : ehAba(abaBruta) ? abaBruta : ABA_PADRAO,
    // "Minhas" é o atalho de "atendente = eu": com atendente escolhido, os dois não se somam.
    escopo: minhas && atendentes.length === 0 ? 'minhas' : 'todas',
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
  if (f.aba !== ABA_PADRAO) p.set('aba', f.aba)
  if (f.escopo === 'minhas') p.set('escopo', 'minhas')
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
 * "Sem responsável" e o escopo é sempre "Minhas" (a pessoa só vê as próprias e as sem responsável).
 */
export function useFiltrosInbox(podeVerTodas: boolean): [FiltrosInbox, (f: FiltrosInbox) => void] {
  const [params, setParams] = useSearchParams()
  const [buscaDocumento, setBuscaDocumento] = useState('')
  const filtros = useMemo(() => {
    const f = filtrosDaUrl(params)
    const atendentes = podeVerTodas ? f.atendentes : f.atendentes.filter((a) => a === SEM_RESPONSAVEL)
    return {
      ...f,
      atendentes,
      escopo: podeVerTodas ? f.escopo : ('minhas' as const),
      busca: buscaDocumento || f.busca,
    }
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

