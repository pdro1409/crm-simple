import type { Tag } from '@/lib/tipos'
import { usePode } from '../auth/sessao'
import { useAplicarTag, useRemoverTag } from '../mensagens/hooks-lead'
import { TagChip, TagCombobox } from '../tags/componentes'
import { useMapaTags } from '../tags/hooks'

/**
 * Tags do lead no cabeçalho da ficha: chips (o "×" remove) e a pílula "+ Adicionar tags", que aplica ou cria
 * (com `leads.editar`). Sem a permissão e sem tags, não mostra nada.
 */
export function TagsLead({ leadId, tagIds }: { leadId: string; tagIds: string[] }) {
  const mapa = useMapaTags()
  const aplicar = useAplicarTag()
  const remover = useRemoverTag()
  const podeEditar = usePode('leads.editar')
  const tags = tagIds.map((id) => mapa.get(id)).filter((t): t is Tag => Boolean(t))
  if (!podeEditar && tags.length === 0) return null
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5" role="group" aria-label="Tags do lead">
      {tags.map((t) => (
        <TagChip
          key={t.id}
          tag={t}
          className="max-w-full"
          aoRemover={podeEditar ? () => remover.mutate({ leadId, tagId: t.id }) : undefined}
        />
      ))}
      {podeEditar ? (
        <TagCombobox
          aplicadas={tagIds}
          aoAplicar={(tagId) => aplicar.mutate({ leadId, tagId })}
          aoCriar={(nome, cor) => aplicar.mutate({ leadId, nome, cor })}
          rotulo="Adicionar tags"
          classeGatilho="inline-flex h-8 items-center gap-1 rounded-full border border-borda-forte bg-superficie px-2.5 text-xs font-medium text-texto-2 hover:bg-hover hover:text-texto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco pointer-coarse:h-11 pointer-coarse:px-3.5"
        />
      ) : null}
    </div>
  )
}
