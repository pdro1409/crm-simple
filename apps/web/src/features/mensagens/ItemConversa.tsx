import { memo } from 'react'
import { Link } from 'react-router'
import { Avatar } from '@/components/ui/avatar'
import { nomeOuTelefone, tempoRelativo } from '@/lib/formato'
import type { Tag } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { ListaTags } from '../tags/componentes'
import type { ConversaItem } from './hooks-conversas'

export const ItemConversa = memo(function ItemConversa({
  conversa: c,
  selecionada,
  tags,
  agora,
}: {
  conversa: ConversaItem
  selecionada: boolean
  tags: Tag[]
  agora: Date
}) {
  const nome = nomeOuTelefone(c.lead.nome, c.lead.telefone)
  const naoLidas = c.nao_lidas > 0
  return (
    <li>
      <Link
        to={`/mensagens/${c.id}`}
        aria-current={selecionada ? 'page' : undefined}
        className={cn(
          'flex gap-3 border-b border-borda px-3 py-2.5 hover:bg-hover focus-visible:-outline-offset-2',
          selecionada && 'bg-selecionado/60 hover:bg-selecionado/60',
        )}
      >
        <Avatar nome={nome} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className={cn('truncate', naoLidas ? 'font-semibold' : 'font-medium')}>{nome}</span>
            <span className={cn('shrink-0 text-[11px] tabular-nums', naoLidas ? 'font-semibold text-primaria-texto' : 'text-texto-3')}>
              {tempoRelativo(c.ultima_mensagem_em, agora)}
            </span>
          </div>
          <div className="mt-0.5 flex items-center justify-between gap-2">
            <span className={cn('truncate text-[13px]', naoLidas ? 'text-texto' : 'text-texto-2')}>
              {c.ultima_mensagem_previa || ' '}
            </span>
            {naoLidas ? (
              <span
                aria-label={`${c.nao_lidas} não lidas`}
                className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primaria px-1.5 text-[11px] font-semibold text-sobre-primaria"
              >
                {c.nao_lidas > 99 ? '99+' : c.nao_lidas}
              </span>
            ) : null}
          </div>
          {tags.length > 0 ? (
            <div className="mt-1.5">
              <ListaTags tags={tags} max={3} />
            </div>
          ) : null}
        </div>
      </Link>
    </li>
  )
})
