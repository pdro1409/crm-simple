import { Fragment, useMemo, type ReactNode } from 'react'
import { useMapaMembros } from '../config/hooks'
import type { AvisoLinha } from '../mensagens/linha-avisos'
import { descreverEvento, type ContextoEvento, type EventoConversa, type ParteTexto } from './eventos'
import { useEventosConversa } from './hooks'

/** Partes do texto com os destaques renderizados por `destacar` (negrito no chat, `Destaque` na ficha). */
export function renderizarPartes(partes: readonly ParteTexto[], destacar: (texto: string) => ReactNode): ReactNode {
  return partes.map((p, i) => <Fragment key={i}>{typeof p === 'string' ? p : destacar(p.destaque)}</Fragment>)
}

const negrito = (t: string) => <strong className="font-semibold text-texto">{t}</strong>

/** Eventos de atendimento → avisos em pílula do chat. Puro. */
export function avisosDeEventos(eventos: readonly EventoConversa[], ctx: ContextoEvento): AvisoLinha[] {
  const avisos: AvisoLinha[] = []
  for (const e of eventos) {
    const d = descreverEvento(e, ctx)
    if (!d) continue
    const Icone = d.icone
    avisos.push({ id: e.id, criado_em: e.criado_em, conteudo: renderizarPartes(d.partes, negrito), icone: <Icone /> })
  }
  return avisos
}

const SEM_AVISOS: AvisoLinha[] = []

/** Avisos do chat da conversa (iniciado, finalizado, espera, retomada, arquivada, atendente alterado…). */
export function useAvisosConversa(conversaId: string): AvisoLinha[] {
  const eventos = useEventosConversa(conversaId)
  const membros = useMapaMembros()
  return useMemo(
    () =>
      eventos.data
        ? avisosDeEventos(eventos.data, { nomeMembro: (id) => membros.get(id)?.nome ?? (membros.size ? null : 'Atendente') })
        : SEM_AVISOS,
    [eventos.data, membros],
  )
}
