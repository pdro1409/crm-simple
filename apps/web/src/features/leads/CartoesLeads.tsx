import { Avatar } from '@/components/ui/avatar'
import { Skeleton } from '@/components/ui/skeleton'
import { formatarTelefone, nomeOuTelefone } from '@/lib/formato'
import type { Tag } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { SeloAniversario } from '../ficha/SeloAniversario'
import { formatarBRL } from '../negocios/formato'
import { ListaTags } from '../tags/componentes'
import type { LinhaLeadDados } from './hooks'
import type { MapasLeads } from './TabelaLeads'

/**
 * Leads no celular (abaixo de `md`), no lugar da tabela: um cartão por lead com avatar, nome em até
 * 2 linhas e 🎂, telefone, Ganho e Em aberto e tags. Tocar abre a ficha.
 */
export function CartoesLeads({
  itens,
  mapas,
  carregando,
  agora,
  className,
  aoAbrir,
}: {
  itens: LinhaLeadDados[]
  mapas: MapasLeads
  aoAbrir: (leadId: string) => void
  carregando?: boolean
  agora?: Date
  className?: string
}) {
  if (carregando) {
    return (
      <ul className={cn('divide-y divide-borda', className)} aria-label="Carregando leads">
        {Array.from({ length: 8 }, (_, i) => (
          <li key={i} className="flex items-center gap-3 px-4 py-3">
            <Skeleton className="size-10 rounded-full" />
            <div className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-3.5 w-40" />
              <Skeleton className="h-3 w-28" />
            </div>
          </li>
        ))}
      </ul>
    )
  }
  return (
    <ul className={cn('divide-y divide-borda', className)} aria-label="Leads">
      {itens.map((l) => (
        <li key={l.id}>
          <CartaoLead lead={l} mapas={mapas} agora={agora} aoAbrir={aoAbrir} />
        </li>
      ))}
    </ul>
  )
}

function CartaoLead({
  lead,
  mapas,
  agora,
  aoAbrir,
}: {
  lead: LinhaLeadDados
  mapas: MapasLeads
  agora?: Date
  aoAbrir: (leadId: string) => void
}) {
  const nome = nomeOuTelefone(lead.nome, lead.telefone)
  const { ganho, em_aberto: emAberto } = lead.totais
  const tags = lead.lead_tags.map((t) => mapas.tags.get(t.tag_id)).filter((t): t is Tag => Boolean(t))

  return (
    <button
      type="button"
      onClick={() => aoAbrir(lead.id)}
      aria-label={`Abrir ficha de ${nome}`}
      className="flex min-h-16 w-full items-start gap-3 px-4 py-3 text-left hover:bg-hover focus-visible:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primaria-traco"
    >
      <Avatar
        nome={nome}
        semente={lead.id}
        src={lead.foto_path ? mapas.fotos?.get(lead.foto_path) : null}
        className="mt-0.5 size-10 text-xs"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-start gap-1.5">
          <span className="line-clamp-2 min-w-0 break-words text-[15px] font-medium leading-5 text-texto">{nome}</span>
          <SeloAniversario dia={lead.aniversario_dia} mes={lead.aniversario_mes} agora={agora} className="mt-0.5" />
        </span>
        <span className="text-[13px] tabular-nums text-texto-2">{formatarTelefone(lead.telefone)}</span>
        {ganho > 0 || emAberto > 0 ? (
          <span className="flex min-w-0 flex-wrap gap-x-3 text-[13px] tabular-nums">
            {ganho > 0 ? (
              <span>
                <span className="text-texto-2">Ganho </span>
                {formatarBRL(ganho)}
              </span>
            ) : null}
            {emAberto > 0 ? (
              <span>
                <span className="text-texto-2">Em aberto </span>
                {formatarBRL(emAberto)}
              </span>
            ) : null}
          </span>
        ) : null}
        {tags.length ? (
          <span className="mt-1 block">
            <ListaTags tags={tags} max={3} />
          </span>
        ) : null}
      </span>
    </button>
  )
}
