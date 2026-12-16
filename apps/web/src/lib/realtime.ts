import { useEffect, useRef } from 'react'
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js'
import { supabase } from './supabase'

type Tabela =
  | 'mensagens'
  | 'conversas'
  | 'leads'
  | 'conexoes'
  | 'lead_tags'
  | 'lead_movimentos'
  | 'cargos'
  | 'conversa_previas'
  | 'mensagem_reacoes'
  | 'mensagens_agendadas'
  | 'lead_telefones'
  | 'lead_anotacoes'
  | 'automacoes'
  | 'automacao_grupos'
  | 'automacao_rascunhos'
  | 'figurinhas_favoritas'
  | 'notas_internas'
  | 'nota_mencoes'
  | 'negocios'
  | 'negocio_arquivos'
  | 'funis'
  | 'etapas'
  | 'funil_grupos'
  | 'produtos'
  | 'negocio_itens'
  | 'negocio_atividades'
  | 'funil_campos'
  | 'negocio_campo_valores'
  | 'alcance_sinais'
  | 'conversa_eventos'

type Payload = RealtimePostgresChangesPayload<Record<string, unknown>>

export type EventoRealtime = 'INSERT' | 'UPDATE' | 'DELETE'

const STATUS_DE_QUEDA = new Set(['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'])

/**
 * Acompanha o status do canal e chama `aoReconectar` quando ele volta a `SUBSCRIBED`
 * depois de cair (`CHANNEL_ERROR`, `TIMED_OUT` ou `CLOSED`). O primeiro `SUBSCRIBED` não conta.
 */
export function monitorDeReconexao(aoReconectar: () => void): (status: string) => void {
  let caiu = false
  return (status) => {
    if (STATUS_DE_QUEDA.has(status)) {
      caiu = true
      return
    }
    if (status === 'SUBSCRIBED' && caiu) {
      caiu = false
      aoReconectar()
    }
  }
}

/**
 * Assina mudanças de uma tabela (RLS se aplica no Realtime).
 * `filtro` no formato do Realtime, ex.: `conversa_id=eq.<uuid>`.
 * `eventos` limita os eventos assinados (padrão: todos).
 * DELETE com `filter` não chega sem `replica identity full`: para DELETE, assine sem filtro.
 * `aoReconectar` roda quando o canal volta depois de cair, para ressincronizar o que se perdeu.
 */
export function useRealtime(
  tabela: Tabela,
  aoMudar: (payload: Payload) => void,
  opcoes: { filtro?: string; ativo?: boolean; eventos?: EventoRealtime[]; aoReconectar?: () => void } = {},
) {
  const { filtro, ativo = true, eventos } = opcoes
  const ref = useRef(aoMudar)
  const refReconectar = useRef(opcoes.aoReconectar)
  useEffect(() => {
    ref.current = aoMudar
    refReconectar.current = opcoes.aoReconectar
  })
  const chaveEventos = eventos?.join(',') ?? '*'

  useEffect(() => {
    if (!ativo) return
    const lista = chaveEventos === '*' ? (['*'] as const) : (chaveEventos.split(',') as EventoRealtime[])
    let canal = supabase.channel(`rt:${tabela}:${filtro ?? 'todos'}:${chaveEventos}:${crypto.randomUUID()}`)
    for (const event of lista) {
      canal = canal.on(
        'postgres_changes',
        { event, schema: 'public', table: tabela, ...(filtro ? { filter: filtro } : {}) },
        (payload: Payload) => ref.current(payload),
      )
    }
    const monitor = monitorDeReconexao(() => refReconectar.current?.())
    canal.subscribe((status) => monitor(status))
    return () => {
      void supabase.removeChannel(canal)
    }
  }, [tabela, filtro, ativo, chaveEventos])
}
