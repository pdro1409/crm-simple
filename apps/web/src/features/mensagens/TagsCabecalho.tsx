import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { Tag } from '@/lib/tipos'
import { usePode } from '../auth/sessao'
import { TagChip, TagCombobox } from '../tags/componentes'
import { useMapaTags } from '../tags/hooks'
import { useAplicarTag, useLead, useRemoverTag } from './hooks-lead'

/** Quantas tags aparecem no cabeçalho antes do "+N". */
export const MAX_TAGS_CABECALHO = 3

/** Chips das tags do lead no cabeçalho do chat: "×" remove, "+ Tag" aplica ou cria (com `leads.editar`), "+N" abre todas. */
export function TagsCabecalho({ leadId }: { leadId: string }) {
  const lead = useLead(leadId)
  const mapa = useMapaTags()
  const aplicar = useAplicarTag()
  const remover = useRemoverTag()
  const podeEditar = usePode('leads.editar')
  if (!lead.data) return null

  const tagIds = lead.data.lead_tags.map((t) => t.tag_id)
  const tags = tagIds.map((id) => mapa.get(id)).filter((t): t is Tag => Boolean(t))
  const visiveis = tags.slice(0, MAX_TAGS_CABECALHO)
  const resto = tags.length - visiveis.length
  const tirar = (t: Tag) => (podeEditar ? () => remover.mutate({ leadId, tagId: t.id }) : undefined)

  return (
    <div className="flex min-w-0 items-center gap-1 overflow-hidden" aria-label="Tags do lead" role="group">
      {visiveis.map((t) => (
        <TagChip key={t.id} tag={t} aoRemover={tirar(t)} className="max-w-32 shrink-0" />
      ))}
      {resto > 0 ? (
        <Popover>
          <PopoverTrigger
            aria-label={`Ver todas as ${tags.length} tags`}
            className="inline-flex h-5 shrink-0 items-center rounded-[5px] bg-hover px-1.5 text-[11px] font-medium tabular-nums text-texto-2 hover:bg-selecionado focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco pointer-coarse:h-9"
          >
            +{resto}
          </PopoverTrigger>
          <PopoverContent className="w-64 p-2">
            <p className="mb-1.5 text-xs font-semibold text-texto-3">Tags ({tags.length})</p>
            <div className="flex flex-wrap gap-1.5">
              {tags.map((t) => (
                <TagChip key={t.id} tag={t} aoRemover={tirar(t)} />
              ))}
            </div>
          </PopoverContent>
        </Popover>
      ) : null}
      {podeEditar ? (
        <TagCombobox
          aplicadas={tagIds}
          aoAplicar={(tagId) => aplicar.mutate({ leadId, tagId })}
          aoCriar={(nome, cor) => aplicar.mutate({ leadId, nome, cor })}
        />
      ) : null}
    </div>
  )
}
