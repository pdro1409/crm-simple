import { useState, type ReactNode } from 'react'
import { EstadoErro } from '@/components/estado'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { dataHora, descreverMovimento } from '@/lib/formato'
import type { Tag } from '@/lib/tipos'
import { usePode } from '../auth/sessao'
import { useMapaMembros } from '../config/hooks'
import { BlocoRecolhivel } from '../mensagens/BlocoRecolhivel'
import { CabecalhoLead } from '../mensagens/CabecalhoLead'
import { useAplicarTag, useLead, useMovimentos, useRemoverTag } from '../mensagens/hooks-lead'
import { BlocoNegocios } from '../negocios/BlocoNegocios'
import { TagChip, TagCombobox } from '../tags/componentes'
import { useMapaTags } from '../tags/hooks'
import { BlocoAnotacoes } from './BlocoAnotacoes'
import { BlocoContato, BlocoEmpresa, BlocoPessoal } from './BlocosDados'
import { SecaoAtendentePrincipal } from './SecaoAtendentePrincipal'

/**
 * Ficha do lead: a mesma na coluna de Mensagens e na tela de Leads. Cabeçalho, negócios, os blocos da
 * conversa (quando há), dados de contato, dados pessoais, empresa e endereço, tags, anotações e histórico.
 * Tudo se atualiza pelo Realtime quando outra pessoa edita.
 */
export function FichaLead({
  leadId,
  blocosConversa,
  acoes,
}: {
  leadId: string
  /** Responsável e Número, só no painel da conversa. */
  blocosConversa?: ReactNode
  /** Ações logo abaixo do cabeçalho (ex.: "Abrir conversa" na tela de Leads). */
  acoes?: ReactNode
}) {
  const lead = useLead(leadId)
  if (lead.isPending) return <PainelCarregando />
  if (lead.isError || !lead.data) {
    return <EstadoErro texto="Não foi possível carregar o lead." aoTentar={() => void lead.refetch()} />
  }
  const l = lead.data
  return (
    <div className="min-w-0">
      <CabecalhoLead lead={l} />
      {acoes ? <div className="flex flex-wrap gap-2 border-b border-borda px-5 py-3">{acoes}</div> : null}
      <BlocoNegocios lead={l} />
      <SecaoAtendentePrincipal leadId={l.id} responsavelId={l.responsavel_id ?? null} />
      {blocosConversa}
      <BlocoContato lead={l} />
      <BlocoPessoal lead={l} />
      <BlocoEmpresa lead={l} />
      <SecaoTags leadId={l.id} tagIds={l.lead_tags.map((t) => t.tag_id)} />
      <BlocoAnotacoes leadId={l.id} />
      <SecaoHistorico leadId={l.id} />
    </div>
  )
}

function PainelCarregando() {
  return (
    <div aria-busy="true" aria-label="Carregando lead">
      <div className="flex items-center gap-3.5 border-b border-borda px-5 py-4">
        <Skeleton className="size-[54px] rounded-full" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-3.5 w-1/2" />
          <Skeleton className="h-3 w-1/3" />
        </div>
      </div>
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="flex flex-col gap-2.5 border-b border-borda px-5 py-4">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-8 w-full" />
        </div>
      ))}
    </div>
  )
}

function SecaoTags({ leadId, tagIds }: { leadId: string; tagIds: string[] }) {
  const mapa = useMapaTags()
  const aplicar = useAplicarTag()
  const remover = useRemoverTag()
  const podeEditar = usePode('leads.editar')
  const tags = tagIds.map((id) => mapa.get(id)).filter((t): t is Tag => Boolean(t))
  return (
    <BlocoRecolhivel titulo="Tags" extra={tags.length > 0 ? tags.length : undefined}>
      <div className="flex flex-wrap items-center gap-1.5">
        {tags.map((t) => (
          <TagChip key={t.id} tag={t} aoRemover={podeEditar ? () => remover.mutate({ leadId, tagId: t.id }) : undefined} />
        ))}
        {podeEditar ? (
          <TagCombobox
            aplicadas={tagIds}
            aoAplicar={(tagId) => aplicar.mutate({ leadId, tagId })}
            aoCriar={(nome, cor) => aplicar.mutate({ leadId, nome, cor })}
          />
        ) : tags.length === 0 ? (
          <span className="text-[13px] text-texto-3">Sem tags</span>
        ) : null}
      </div>
    </BlocoRecolhivel>
  )
}

const HISTORICO_INICIAL = 5

function SecaoHistorico({ leadId }: { leadId: string }) {
  const movimentos = useMovimentos(leadId)
  const mapa = useMapaMembros()
  const [todos, setTodos] = useState(false)
  const lista = movimentos.data ?? []
  const visiveis = todos ? lista : lista.slice(0, HISTORICO_INICIAL)
  return (
    <BlocoRecolhivel titulo="Histórico" extra={lista.length > 0 ? lista.length : undefined}>
      {movimentos.isPending ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
        </div>
      ) : movimentos.isError ? (
        <p className="text-[13px] text-texto-3">Não foi possível carregar o histórico.</p>
      ) : lista.length === 0 ? (
        <p className="text-[13px] text-texto-3">Sem movimentos ainda.</p>
      ) : (
        <>
          <ol className="relative flex flex-col gap-3 border-l border-borda pl-4">
            {visiveis.map((m, i) => (
              <li key={m.id} className="relative">
                <span
                  aria-hidden
                  className={`absolute -left-[21px] top-1.5 size-2.5 rounded-full border-2 border-superficie ${i === 0 ? 'bg-primaria' : 'bg-borda-forte'}`}
                />
                <p className="text-[13px] leading-5">{descreverMovimento(m, m.usuario_id ? mapa.get(m.usuario_id)?.nome : null)}</p>
                <p className="text-[11px] tabular-nums text-texto-3">{dataHora(m.criado_em)}</p>
              </li>
            ))}
          </ol>
          {lista.length > HISTORICO_INICIAL ? (
            <Button variant="link" tamanho="sm" className="mt-3 text-[13px] pointer-coarse:min-h-11" onClick={() => setTodos((v) => !v)}>
              {todos ? 'Ver menos' : `Ver todos (${lista.length})`}
            </Button>
          ) : null}
        </>
      )}
    </BlocoRecolhivel>
  )
}
