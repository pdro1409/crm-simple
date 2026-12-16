import type { ReactNode } from 'react'
import { EstadoErro } from '@/components/estado'
import { Skeleton } from '@/components/ui/skeleton'
import { BlocoRecolhivel } from '../mensagens/BlocoRecolhivel'
import { CabecalhoLead } from '../mensagens/CabecalhoLead'
import { useLead } from '../mensagens/hooks-lead'
import { BlocoNegocios } from '../negocios/BlocoNegocios'
import { BlocoAnotacoes } from './BlocoAnotacoes'
import { BlocoHistorico } from './BlocoHistorico'
import { BlocoEndereco, BlocoPerfil } from './BlocosDados'
import { SecaoAcoes } from './SecaoAcoes'
import { SecaoAtendentePrincipal } from './SecaoAtendentePrincipal'
import { TagsLead } from './TagsLead'

/** Linhas da seção Atendimento que só existem com uma conversa aberta (montadas pelo painel de Mensagens). */
export type LinhasAtendimento = {
  /** Antes do atendente principal (atendente da conversa). */
  antes?: ReactNode
  /** Depois do atendente principal (número/conexão, etapa). */
  depois?: ReactNode
}

/**
 * Ficha do lead, a mesma no painel de Mensagens e na gaveta da tela de Leads (modelo DataCrazy): cabeçalho com
 * tags, Ações, Atendimento, Negócios, Perfil, Notas, Endereço principal (recolhido) e Histórico.
 * Tudo se atualiza pelo Realtime quando outra pessoa edita.
 */
export function FichaLead({
  leadId,
  acoes,
  atendimento,
  conversaId,
}: {
  leadId: string
  /** Ações extras na seção Ações (ex.: "Abrir conversa" na tela de Leads). */
  acoes?: ReactNode
  /** Só em Mensagens: linhas da conversa na seção Atendimento. Também liga o atalho para a tela de Leads. */
  atendimento?: LinhasAtendimento
  /** Conversa aberta (Mensagens): o disparo de automação vai por ela. */
  conversaId?: string
}) {
  const lead = useLead(leadId)
  if (lead.isPending) return <PainelCarregando />
  if (lead.isError || !lead.data) {
    return <EstadoErro texto="Não foi possível carregar o lead." aoTentar={() => void lead.refetch()} />
  }
  const l = lead.data
  const emMensagens = Boolean(atendimento)
  return (
    <div className="min-w-0 bg-superficie">
      <CabecalhoLead
        lead={l}
        linkLeads={emMensagens}
        tags={<TagsLead leadId={l.id} tagIds={l.lead_tags.map((t) => t.tag_id)} />}
      />
      <SecaoAcoes lead={l} conversaId={conversaId} extra={acoes} />
      <BlocoRecolhivel titulo="Atendimento">
        <div className="flex flex-col">
          {atendimento?.antes}
          <SecaoAtendentePrincipal leadId={l.id} responsavelId={l.responsavel_id ?? null} />
          {atendimento?.depois}
        </div>
      </BlocoRecolhivel>
      <BlocoNegocios lead={l} comNovo={false} />
      <BlocoPerfil lead={l} />
      <BlocoAnotacoes leadId={l.id} />
      <BlocoEndereco lead={l} />
      <BlocoHistorico leadId={l.id} />
    </div>
  )
}

function PainelCarregando() {
  return (
    <div aria-busy="true" aria-label="Carregando lead">
      <div className="flex items-start gap-3 border-b border-borda px-5 py-4">
        <Skeleton className="size-10 rounded-full" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-3.5 w-1/2" />
          <Skeleton className="h-6 w-1/3 rounded-full" />
        </div>
      </div>
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="flex flex-col gap-2.5 border-b border-borda px-5 py-4">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-8 w-full" />
        </div>
      ))}
    </div>
  )
}
