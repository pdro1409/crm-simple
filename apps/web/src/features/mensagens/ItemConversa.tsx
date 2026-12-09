import { memo } from 'react'
import { Link } from 'react-router'
import { Avatar } from '@/components/ui/avatar'
import { Contador } from '@/components/ui/badge'
import { nomeOuTelefone, tempoRelativo } from '@/lib/formato'
import type { Tag } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { SeloAniversario } from '../ficha/SeloAniversario'
import { ListaTags } from '../tags/componentes'
import { textoSemMarcadores } from './formatar-whatsapp'
import type { ConversaItem } from './hooks-conversas'

export const ItemConversa = memo(function ItemConversa({
  conversa: c,
  selecionada,
  tags,
  agora,
  foto,
  numero,
}: {
  conversa: ConversaItem
  selecionada: boolean
  tags: Tag[]
  agora: Date
  /** URL assinada da foto do lead (ou nada: iniciais). */
  foto?: string | null
  /** Nome do número (conexão), só quando a conta tem mais de um. */
  numero?: string | null
}) {
  const nome = nomeOuTelefone(c.lead.nome, c.lead.telefone)
  const naoLidas = c.nao_lidas > 0
  return (
    <li>
      <Link
        to={`/mensagens/${c.id}`}
        aria-current={selecionada ? 'page' : undefined}
        className={cn(
          'group flex items-center gap-3 pl-3 pr-0 hover:bg-hover focus-visible:-outline-offset-2',
          selecionada && 'bg-selecionado/70 hover:bg-selecionado/70',
        )}
      >
        <Avatar nome={nome} semente={c.lead_id} src={foto} className="size-12 text-sm" />
        <div className="min-w-0 flex-1 border-b border-borda py-3 pr-3 group-last:border-transparent">
          <div className="flex items-baseline justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1">
              <span className={cn('truncate text-[15px]', naoLidas ? 'font-semibold' : 'font-medium')}>{nome}</span>
              <SeloAniversario dia={c.lead.aniversario_dia} mes={c.lead.aniversario_mes} agora={agora} className="text-sm" />
            </span>
            <span
              className={cn('shrink-0 text-xs tabular-nums', naoLidas ? 'font-semibold text-primaria-texto' : 'text-texto-3')}
            >
              {tempoRelativo(c.ultima_mensagem_em, agora)}
            </span>
          </div>
          <div className="mt-0.5 flex min-h-5 items-center justify-between gap-2">
            <span className={cn('truncate text-[13px]', naoLidas ? 'text-texto-2' : 'text-texto-3')}>
              {numero ? <span className="font-medium text-texto-3">{numero} · </span> : null}
              {textoSemMarcadores(c.ultima_mensagem_previa) || ' '}
            </span>
            <Contador valor={c.nao_lidas} />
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
