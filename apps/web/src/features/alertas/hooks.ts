import { useCallback, useContext, useEffect, useRef, useSyncExternalStore } from 'react'
import { QueryClientContext, type InfiniteData, type QueryClient } from '@tanstack/react-query'
import { useRealtime } from '@/lib/realtime'
import { supabase } from '@/lib/supabase'
import { esperaEncerradaPorPrazo } from '../atendimento/eventos'
import { criarLimitador, deveTocarSom, lerSomLigado, salvarSomLigado, type MensagemNova } from './regra-som'
import { prepararSom, tocarPlim } from './som'

const ouvintesSom = new Set<() => void>()
function assinarSom(f: () => void) {
  ouvintesSom.add(f)
  return () => {
    ouvintesSom.delete(f)
  }
}

/** Preferência "Som de novas mensagens" do usuário (ligada por padrão, salva no navegador, igual em toda a tela). */
export function useSomNovasMensagens(usuarioId: string): [boolean, (v: boolean) => void] {
  const ligado = useSyncExternalStore(
    assinarSom,
    () => lerSomLigado(usuarioId),
    () => true,
  )
  const mudar = useCallback(
    (v: boolean) => {
      salvarSomLigado(usuarioId, v)
      ouvintesSom.forEach((f) => f())
    },
    [usuarioId],
  )
  return [ligado, mudar]
}

type ConversaCache = { id: string; situacao?: string; responsavel_id?: string | null }

/** A conversa no cache (detalhe aberto ou alguma lista carregada), sem ir ao servidor. */
export function conversaNoCache(qc: QueryClient, conversaId: string): ConversaCache | undefined {
  const detalhe = qc.getQueryData<ConversaCache | null>(['conversa', conversaId])
  if (detalhe) return detalhe
  for (const [, d] of qc.getQueriesData<InfiniteData<ConversaCache[]>>({ queryKey: ['conversas'] })) {
    for (const pagina of d?.pages ?? []) {
      const c = Array.isArray(pagina) ? pagina.find((x) => x.id === conversaId) : undefined
      if (c) return c
    }
  }
  return undefined
}

/** Situação e responsável da conversa: do cache, ou numa consulta leve (uma linha, duas colunas). */
async function dadosDaConversa(
  qc: QueryClient,
  conversaId: string,
): Promise<{ situacao?: string; responsavel_id?: string | null } | null> {
  const cache = conversaNoCache(qc, conversaId)
  if (cache && cache.situacao !== undefined && cache.responsavel_id !== undefined) return cache
  const { data } = await supabase.from('conversas').select('situacao, responsavel_id').eq('id', conversaId).maybeSingle()
  return data
}

/**
 * Toca o plim quando chega mensagem do lead numa conversa visível (o Realtime respeita a RLS) e a aba
 * está oculta ou a conversa não é a aberta. No máximo um som a cada 3 s. Conversa arquivada não toca (a situação
 * vem do cache das telas ou de uma consulta leve).
 */
export function useAlertaNovasMensagens({
  ligado,
  conversaAberta,
  tocar = tocarPlim,
}: {
  ligado: boolean
  conversaAberta: string | null | undefined
  tocar?: () => boolean | void
}) {
  const limitador = useRef<(() => boolean) | null>(null)
  // Sem provedor (testes do som isolado), toca sem olhar a situação.
  const qc = useContext(QueryClientContext)
  useEffect(() => prepararSom(), [])

  useRealtime(
    'mensagens',
    (p) => {
      if (p.eventType !== 'INSERT') return
      const mensagem = p.new as MensagemNova
      const pode = deveTocarSom({
        mensagem,
        conversaAberta,
        abaOculta: typeof document !== 'undefined' && document.hidden,
        ligado,
      })
      if (!pode) return
      const soar = () => {
        limitador.current ??= criarLimitador()
        if (limitador.current()) tocar()
      }
      if (!qc || !mensagem.conversa_id) return soar()
      const conhecida = conversaNoCache(qc, mensagem.conversa_id)
      if (conhecida?.situacao) {
        if (conhecida.situacao !== 'arquivada') soar()
        return
      }
      void dadosDaConversa(qc, mensagem.conversa_id).then(
        (c) => {
          if (c?.situacao !== 'arquivada') soar()
        },
        () => soar(),
      )
    },
    { eventos: ['INSERT'], ativo: ligado },
  )
}

/**
 * Espera encerrada pelo prazo (agendador da API): toca o plim para o responsável da conversa, se a aba está oculta
 * ou a conversa não é a aberta. Mesmo limite de um som a cada 3 s.
 */
export function useAlertaEsperaEncerrada({
  ligado,
  conversaAberta,
  usuarioId,
  tocar = tocarPlim,
}: {
  ligado: boolean
  conversaAberta: string | null | undefined
  usuarioId: string
  tocar?: () => boolean | void
}) {
  const limitador = useRef<(() => boolean) | null>(null)
  const qc = useContext(QueryClientContext)

  useRealtime(
    'conversa_eventos',
    (p) => {
      const e = p.new as { tipo: 'espera_encerrada'; dados: unknown; conversa_id?: string }
      if (!esperaEncerradaPorPrazo(e) || !e.conversa_id) return
      const abaOculta = typeof document !== 'undefined' && document.hidden
      if (!abaOculta && e.conversa_id === conversaAberta) return
      const conversaId = e.conversa_id
      const consultar = qc
        ? dadosDaConversa(qc, conversaId)
        : Promise.resolve(null as { responsavel_id?: string | null } | null)
      void consultar.then((c) => {
        if (c?.responsavel_id !== usuarioId) return
        limitador.current ??= criarLimitador()
        if (limitador.current()) tocar()
      })
    },
    { eventos: ['INSERT'], ativo: ligado },
  )
}
