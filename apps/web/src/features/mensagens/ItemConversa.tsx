import { memo } from 'react'
import { Link, useLocation } from 'react-router'
import { AvatarMembro } from '@/components/avatar-membro'
import { Avatar } from '@/components/ui/avatar'
import { Contador } from '@/components/ui/badge'
import { nomeOuTelefone, tempoRelativo } from '@/lib/formato'
import { textoPrevia } from '@/lib/previas'
import type { Membro, Tag } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { SeloAniversario } from '../ficha/SeloAniversario'
import { ChipEtapa } from '../funil/ChipEtapa'
import type { EtapaVisual } from '../funil/etapas-visuais'
import { ListaTags } from '../tags/componentes'
import { textoSemMarcadores } from './formatar-whatsapp'
import type { ConversaItem } from './hooks-conversas'
import { IconeTipoMensagem } from './IconeTipoMensagem'
import { dicaResponsavel } from './dica-responsavel'
import { SeloMencao } from '../notas/SeloMencao'

export const ItemConversa = memo(function ItemConversa({
  conversa: c,
  selecionada,
  tags,
  agora,
  foto,
  numero,
  etapa,
  responsavel,
  principal,
  mencionado = false,
}: {
  conversa: ConversaItem
  selecionada: boolean
  tags: Tag[]
  agora: Date
  /** URL assinada da foto do lead (ou nada: iniciais). */
  foto?: string | null
  /** Nome do número (conexão), só quando a conta tem mais de um. */
  numero?: string | null
  /** Etapa do lead no funil (chip na cor da etapa). */
  etapa?: EtapaVisual | null
  /** Responsável pela conversa: mini-avatar no canto da foto do lead. */
  responsavel?: Membro | null
  /** Atendente principal do lead (`leads.responsavel_id`): aparece na linha da etapa e entra na dica do mini-avatar. */
  principal?: Membro | null
  /** O usuário foi mencionado numa nota interna desta conversa e ainda não abriu. */
  mencionado?: boolean
}) {
  // Os filtros moram na URL: continuam ao abrir a conversa.
  const { search } = useLocation()
  const nome = nomeOuTelefone(c.lead.nome, c.lead.telefone)
  const naoLidas = c.nao_lidas > 0
  // Apagada: a prévia vira "🚫 Mensagem apagada" e o tipo continua o da mensagem; sem ícone do tipo.
  const tipoPrevia = c.previa?.startsWith('🚫') ? null : (c.previaTipo ?? null)
  // Atendente do lead na lista: o principal; sem ele, quem responde a conversa.
  const atendente = principal ?? responsavel ?? null
  return (
    <li>
      <Link
        to={{ pathname: `/mensagens/${c.id}`, search }}
        aria-current={selecionada ? 'page' : undefined}
        className={cn(
          'group flex items-center gap-3 pl-3 pr-0 hover:bg-hover focus-visible:-outline-offset-2',
          selecionada && 'bg-selecionado/70 hover:bg-selecionado/70',
        )}
      >
        <span className="relative shrink-0">
          <Avatar nome={nome} semente={c.lead_id} src={foto} className="size-12 text-sm" />
          {responsavel ? (
            <span className="absolute -bottom-0.5 -right-0.5 rounded-full ring-2 ring-superficie" data-testid="responsavel-item">
              <AvatarMembro
                membro={responsavel}
                className="size-5 text-[9px]"
                titulo={dicaResponsavel(responsavel.nome, principal && principal.usuario_id !== responsavel.usuario_id ? principal.nome : null)}
              />
            </span>
          ) : null}
        </span>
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
            <span className={cn('flex min-w-0 items-center gap-1 text-[13px]', naoLidas ? 'text-texto-2' : 'text-texto-3')}>
              {numero ? <span className="shrink-0 font-medium text-texto-3">{numero} · </span> : null}
              <IconeTipoMensagem tipo={tipoPrevia} />
              <span className="truncate">{textoSemMarcadores(textoPrevia(c.previa, tipoPrevia)) || ' '}</span>
            </span>
            <span className="flex shrink-0 items-center gap-1">
              {mencionado ? <SeloMencao /> : null}
              <Contador valor={c.nao_lidas} />
            </span>
          </div>
          {etapa || tags.length > 0 || atendente ? (
            <div className="mt-1.5 flex min-w-0 items-center gap-1">
              <span className="flex min-w-0 items-center gap-1 overflow-hidden">
                {etapa ? <ChipEtapa etapa={etapa} className="shrink-0" /> : null}
                <ListaTags tags={tags} max={2} />
              </span>
              {atendente ? (
                <span
                  className="ml-auto flex min-w-0 shrink-0 items-center gap-1 pl-1 text-xs text-texto-3"
                  data-testid="atendente-item"
                  title={`Atendente: ${atendente.nome}`}
                >
                  <AvatarMembro membro={atendente} className="size-4 text-[8px]" />
                  <span className="max-w-24 truncate">{atendente.nome.trim().split(/\s+/)[0]}</span>
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      </Link>
    </li>
  )
})
