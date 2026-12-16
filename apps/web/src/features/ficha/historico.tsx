import { useMemo } from 'react'
import { ArrowRightLeft, Eye, PencilLine, Phone, Search, StickyNote, type LucideIcon } from 'lucide-react'
import { CAMPO_EVENTO } from '@/lib/formato'
import type { LeadEventoTipo, LeadMovimento, Membro } from '@/lib/tipos'
import { useMapaMembros } from '../config/hooks'
import { useMapaConexoes } from '../conexoes/hooks'
import { useMovimentos } from '../mensagens/hooks-lead'
import { renderizarPartes } from '../atendimento/avisos'
import { descreverEvento } from '../atendimento/eventos'
import { useEventosLead, type EventoDoLead } from '../atendimento/hooks'
import { Destaque, type AutorTimeline, type ItemTimeline } from './Timeline'

/**
 * Histórico do lead na ficha.
 *
 * Ponto de extensão: `useHistoricoLead` junta listas de `ItemTimeline` vindas de mapeadores puros
 * (`itensDeMovimentos`, de `lead_movimentos`, e `itensDeEventosAtendimento`, de `conversa_eventos`) com
 * `mesclarHistorico`. Para outra fonte (ex.: eventos de
 * atendimento de `conversa_eventos`), escreva `itensDe<Fonte>(linhas, membros): ItemTimeline[]`, acrescente o tipo
 * em `TIPOS_HISTORICO` e passe a lista nova para `mesclarHistorico` dentro do hook.
 */

/** Tipos do filtro, na ordem do popover. */
export const TIPOS_HISTORICO = [
  { valor: 'funil', rotulo: 'Funil' },
  { valor: 'dados', rotulo: 'Dados do lead' },
  { valor: 'telefones', rotulo: 'Telefones' },
  { valor: 'notas', rotulo: 'Notas' },
  { valor: 'atendimento', rotulo: 'Atendimento' },
] as const satisfies readonly { valor: string; rotulo: string }[]

export type TipoHistorico = { valor: string; rotulo: string }

type Movimento = Pick<
  LeadMovimento,
  'id' | 'tipo' | 'campo' | 'motivo' | 'para_etapa_nome' | 'de_etapa_nome' | 'usuario_id' | 'criado_em'
>

type MembroMapa = Pick<Membro, 'usuario_id' | 'nome' | 'foto_path'>

const TIPO_DO_EVENTO: Record<LeadEventoTipo, string> = {
  movimento: 'funil',
  dado_alterado: 'dados',
  documento_revelado: 'dados',
  documento_buscado: 'dados',
  telefone_adicionado: 'telefones',
  telefone_alterado: 'telefones',
  telefone_removido: 'telefones',
  anotacao_adicionada: 'notas',
  anotacao_editada: 'notas',
  anotacao_apagada: 'notas',
}

const ICONE_DO_EVENTO: Record<LeadEventoTipo, LucideIcon> = {
  movimento: ArrowRightLeft,
  dado_alterado: PencilLine,
  documento_revelado: Eye,
  documento_buscado: Search,
  telefone_adicionado: Phone,
  telefone_alterado: Phone,
  telefone_removido: Phone,
  anotacao_adicionada: StickyNote,
  anotacao_editada: StickyNote,
  anotacao_apagada: StickyNote,
}

const ACAO_TELEFONE_NOTA: Partial<Record<LeadEventoTipo, string>> = {
  telefone_adicionado: 'Adicionou um telefone',
  telefone_alterado: 'Alterou um telefone',
  telefone_removido: 'Removeu um telefone',
  anotacao_adicionada: 'Adicionou uma nota',
  anotacao_editada: 'Editou uma nota',
  anotacao_apagada: 'Apagou uma nota',
}

function autorDe(m: Movimento, membros: ReadonlyMap<string, MembroMapa>): AutorTimeline {
  if (m.usuario_id) {
    const membro = membros.get(m.usuario_id)
    return membro ? { nome: membro.nome, membro } : { nome: 'Ex-atendente', membro: null }
  }
  if (m.motivo === 'automacao') return { nome: 'Automação', membro: null }
  return { nome: 'Automático', membro: null }
}

function textoDe(m: Movimento) {
  const tipo = m.tipo ?? 'movimento'
  if (tipo === 'movimento') {
    const etapa = <Destaque>{m.para_etapa_nome ?? 'outra etapa'}</Destaque>
    if (m.motivo === 'entrada') return <>Entrou em {etapa}</>
    if (m.motivo === 'reentrada_automatica') return <>Voltou para {etapa} (mensagem nova)</>
    return <>Movido para {etapa}</>
  }
  if (tipo === 'dado_alterado') return <>Alterou <Destaque>{CAMPO_EVENTO[m.campo ?? ''] ?? 'um dado'}</Destaque></>
  if (tipo === 'documento_revelado') return <>Revelou <Destaque>{CAMPO_EVENTO[m.campo ?? ''] ?? 'o documento'}</Destaque></>
  if (tipo === 'documento_buscado') return <>Buscou pelo <Destaque>{m.campo === 'cnpj' ? 'CNPJ' : 'CPF'}</Destaque></>
  return <>{ACAO_TELEFONE_NOTA[tipo] ?? 'Alterou a ficha'}</>
}

function detalhesDe(m: Movimento) {
  if ((m.tipo ?? 'movimento') !== 'movimento' || !m.de_etapa_nome) return undefined
  return (
    <>
      De <Destaque>{m.de_etapa_nome}</Destaque> para <Destaque>{m.para_etapa_nome ?? '—'}</Destaque>
    </>
  )
}

/** `lead_movimentos` (movimentos no funil e eventos da ficha) → itens da timeline. Puro. */
export function itensDeMovimentos(movimentos: Movimento[], membros: ReadonlyMap<string, MembroMapa>): ItemTimeline[] {
  return movimentos.map((m) => {
    const tipo = m.tipo ?? 'movimento'
    return {
      id: `mov:${m.id}`,
      tipo: TIPO_DO_EVENTO[tipo] ?? 'dados',
      icone: ICONE_DO_EVENTO[tipo] ?? PencilLine,
      texto: textoDe(m),
      detalhes: detalhesDe(m),
      autor: autorDe(m, membros),
      data: m.criado_em,
    }
  })
}

function autorDoEvento(e: EventoDoLead, membros: ReadonlyMap<string, MembroMapa>): AutorTimeline {
  if (e.usuario_id) {
    const membro = membros.get(e.usuario_id)
    return membro ? { nome: membro.nome, membro } : { nome: 'Ex-atendente', membro: null }
  }
  const motivo = e.dados && typeof e.dados === 'object' ? (e.dados as { motivo?: string }).motivo : undefined
  if (motivo === 'automacao' || e.tipo === 'atendimento_finalizado') return { nome: 'Automação', membro: null }
  return { nome: 'Automático', membro: null }
}

/**
 * `conversa_eventos` do lead (todas as conversas) → itens da timeline, com os textos dos avisos do chat. A troca de
 * atendente diz de qual conexão é a conversa. Puro.
 */
export function itensDeEventosAtendimento(
  eventos: EventoDoLead[],
  membros: ReadonlyMap<string, MembroMapa>,
  conexoes: ReadonlyMap<string, { nome: string }>,
): ItemTimeline[] {
  const itens: ItemTimeline[] = []
  for (const e of eventos) {
    const d = descreverEvento(e, {
      nomeMembro: (id) => membros.get(id)?.nome ?? null,
      conexao: e.conexao_id ? (conexoes.get(e.conexao_id)?.nome ?? null) : null,
    })
    if (!d) continue
    itens.push({
      id: `atd:${e.id}`,
      tipo: 'atendimento',
      icone: d.icone,
      texto: renderizarPartes(d.partes, (t) => <Destaque>{t}</Destaque>),
      autor: autorDoEvento(e, membros),
      data: e.criado_em,
    })
  }
  return itens
}

/** Junta listas de itens de fontes diferentes, o mais recente primeiro (empate: a ordem de chegada). */
export function mesclarHistorico(...listas: ItemTimeline[][]): ItemTimeline[] {
  return listas
    .flat()
    .map((item, i) => ({ item, i, t: new Date(item.data).getTime() }))
    .sort((a, b) => b.t - a.t || a.i - b.i)
    .map((x) => x.item)
}

/** Itens do histórico do lead (todas as fontes) e os tipos do filtro. */
export function useHistoricoLead(leadId: string) {
  const movimentos = useMovimentos(leadId)
  const eventos = useEventosLead(leadId)
  const membros = useMapaMembros()
  const conexoes = useMapaConexoes()
  const itens = useMemo(
    () =>
      mesclarHistorico(
        itensDeMovimentos(movimentos.data ?? [], membros),
        itensDeEventosAtendimento(eventos.data ?? [], membros, conexoes),
      ),
    [movimentos.data, eventos.data, membros, conexoes],
  )
  const tipos: readonly TipoHistorico[] = TIPOS_HISTORICO
  // Os eventos de atendimento não seguram a timeline: sem eles (ou com erro), os movimentos aparecem sozinhos.
  return { itens, tipos, isPending: movimentos.isPending, isError: movimentos.isError }
}
