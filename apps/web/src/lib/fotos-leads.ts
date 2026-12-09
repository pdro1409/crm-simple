import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { supabase } from './supabase'

export const BUCKET_FOTOS = 'fotos-leads'
/** Fotos dos atendentes (`{conta}/avatares/{usuario}-{versao}.webp`; a versão no nome muda a URL a cada troca). */
export const BUCKET_AVATARES = 'avatares'
type BucketFotos = typeof BUCKET_FOTOS | typeof BUCKET_AVATARES
/** A URL assinada vale 1 h; é renovada quando faltam 10 min, para nunca mostrar link vencido. */
const VALIDADE_S = 3600
export const MARGEM_RENOVAR_MS = 10 * 60_000

/** Cache compartilhado de URLs assinadas, por caminho no bucket. */
export const CHAVE_CACHE_FOTOS = ['fotos-leads', 'assinadas'] as const
const chaveCache = (bucket: BucketFotos) => (bucket === BUCKET_FOTOS ? CHAVE_CACHE_FOTOS : ([bucket, 'assinadas'] as const))

type Assinada = {
  /** null: o objeto não existe (ou não é visível); o avatar cai nas iniciais até a próxima tentativa. */
  url: string | null
  /** Versão pedida quando a URL foi assinada (`?v=` do caminho; '' sem versão). */
  versao: string
  expiraEm: number
}
type CacheFotos = ReadonlyMap<string, Assinada>

type Referencia = { chave: string; caminho: string; versao: string }

/**
 * Entradas únicas, sem vazios, em ordem estável. Aceita `caminho` ou `caminho?v=versao`: a versão
 * (ex.: `foto_atualizada_em`) diferente da já assinada força uma assinatura nova daquele caminho.
 */
export function referenciasFotos(paths: (string | null | undefined)[]): Referencia[] {
  const unicas = [...new Set(paths.filter((p): p is string => Boolean(p)))].sort()
  return unicas.map((chave) => {
    const i = chave.indexOf('?v=')
    return i < 0 ? { chave, caminho: chave, versao: '' } : { chave, caminho: chave.slice(0, i), versao: chave.slice(i + 3) }
  })
}

/** Caminhos únicos, sem vazios, em ordem estável. */
export function caminhosUnicos(paths: (string | null | undefined)[]): string[] {
  return [...new Set(referenciasFotos(paths).map((r) => r.caminho))].sort()
}

function precisaAssinar(e: Assinada | undefined, versao: string, agora: number): boolean {
  return !e || e.versao !== versao || e.expiraEm - MARGEM_RENOVAR_MS <= agora
}

async function assinar(qc: QueryClient, bucket: BucketFotos, pedidos: [caminho: string, versao: string][]): Promise<true> {
  const caminhos = pedidos.map(([c]) => c)
  const { data, error } = await supabase.storage.from(bucket).createSignedUrls(caminhos, VALIDADE_S)
  if (error) throw error
  const expiraEm = Date.now() + VALIDADE_S * 1000
  const urls = new Map<string, string>()
  for (const item of data ?? []) if (item.path && item.signedUrl && !item.error) urls.set(item.path, item.signedUrl)
  qc.setQueryData<CacheFotos>(chaveCache(bucket), (antes) => {
    const novo = new Map(antes ?? [])
    for (const [caminho, versao] of pedidos) novo.set(caminho, { url: urls.get(caminho) ?? null, versao, expiraEm })
    return novo
  })
  return true
}

const CACHE_VAZIO: CacheFotos = new Map()

/**
 * URLs assinadas das fotos de leads (bucket privado `fotos-leads`, caminho `{conta}/leads/{lead}.webp`; as antigas,
 * `{conta}/{lead}.jpg`, até a próxima busca).
 * O cache é por caminho: só os caminhos que faltam (ou que estão perto de vencer, ou com versão nova)
 * são assinados, numa chamada só, e juntados ao mapa. A URL de cada foto fica a mesma enquanto vale,
 * então o `<img>` não recarrega quando a lista muda. Devolve um mapa entrada → URL; entrada sem URL
 * fica de fora e o `Avatar` cai nas iniciais.
 */
export function useFotosLeads(paths: (string | null | undefined)[]): Map<string, string> {
  return useFotosAssinadas(BUCKET_FOTOS, paths)
}

/** URLs assinadas das fotos dos atendentes (bucket privado `avatares`, leitura por qualquer membro da conta). */
export function useFotosMembros(paths: (string | null | undefined)[]): Map<string, string> {
  return useFotosAssinadas(BUCKET_AVATARES, paths)
}

/** Atalho para um atendente só. */
export function useFotoMembro(path: string | null | undefined): string | null {
  const mapa = useFotosMembros([path])
  return path ? (mapa.get(path) ?? null) : null
}

function useFotosAssinadas(bucket: BucketFotos, paths: (string | null | undefined)[]): Map<string, string> {
  const qc = useQueryClient()
  const chave = chaveCache(bucket)
  const refs = referenciasFotos(paths)
  const chaveRefs = refs.map((r) => r.chave).join('\n')
  const [agora, setAgora] = useState(() => Date.now())

  const { data: cache = CACHE_VAZIO } = useQuery<CacheFotos>({
    queryKey: chave,
    queryFn: () => qc.getQueryData<CacheFotos>(chave) ?? new Map(),
    enabled: false,
    staleTime: Infinity,
    gcTime: VALIDADE_S * 1000,
  })

  const pedidos = new Map<string, string>()
  for (const r of refs) if (precisaAssinar(cache.get(r.caminho), r.versao, agora)) pedidos.set(r.caminho, r.versao)
  const faltando = [...pedidos].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))

  useQuery({
    queryKey: [bucket, 'assinar', faltando],
    enabled: faltando.length > 0,
    gcTime: 0,
    retry: 1,
    queryFn: () => assinar(qc, bucket, faltando),
  })

  // Acorda perto do vencimento da URL mais próxima de vencer, para renovar antes de mostrar link vencido.
  useEffect(() => {
    let proximo = Infinity
    for (const r of referenciasFotos(chaveRefs.split('\n'))) {
      const e = cache.get(r.caminho)
      if (e) proximo = Math.min(proximo, e.expiraEm - MARGEM_RENOVAR_MS)
    }
    if (proximo === Infinity) return
    const t = setTimeout(() => setAgora(Date.now()), Math.max(0, proximo - Date.now()))
    return () => clearTimeout(t)
  }, [cache, chaveRefs])

  return useMemo(() => {
    const mapa = new Map<string, string>()
    for (const r of referenciasFotos(chaveRefs.split('\n'))) {
      const e = cache.get(r.caminho)
      // Versão nova ainda assinando: mostra a anterior enquanto vale (sem piscar para as iniciais).
      if (e?.url && e.expiraEm > agora) mapa.set(r.chave, e.url)
    }
    return mapa.size > 0 ? mapa : VAZIO
  }, [cache, chaveRefs, agora])
}

const VAZIO: Map<string, string> = new Map()

/** Atalho para um lead só. */
export function useFotoLead(path: string | null | undefined): string | null {
  const mapa = useFotosLeads([path])
  return path ? (mapa.get(path) ?? null) : null
}
