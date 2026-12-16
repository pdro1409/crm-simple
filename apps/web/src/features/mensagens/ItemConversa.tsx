import { memo } from 'react'
import { Link, useLocation } from 'react-router'
import { FolderClock, Timer } from 'lucide-react'
import { IconeWhatsApp } from '@/components/icone-whatsapp'
import { Avatar } from '@/components/ui/avatar'
import { nomeOuTelefone, tempoRelativo } from '@/lib/formato'
import { textoPrevia } from '@/lib/previas'
import { cn } from '@/lib/utils'
import { rotuloQuando } from '../agendadas/horario'
import { pilulaEspera } from '../atendimento/espera'
import { SeloAniversario } from '../ficha/SeloAniversario'
import { textoSemMarcadores } from './formatar-whatsapp'
import type { ConversaItem } from './hooks-conversas'
import { IconeTipoMensagem } from './IconeTipoMensagem'

/**
 * Linha da lista de conversas (docs/plano-fechar-conversas.md, "Item da lista"): foto de 48 px com o selo do canal,
 * nome (semibold se não lida), prévia numa linha (`primaria-texto` se não lida) e, à direita, a hora da última
 * mensagem e a pílula de espera (azul até 2 h, vermelha com relógio depois). Em espera com prazo, "até …" no lugar
 * da pílula. Sem etapa, tags, atendente nem contador.
 */
export const ItemConversa = memo(function ItemConversa({
  conversa: c,
  selecionada,
  agora,
  foto,
  numero,
}: {
  conversa: ConversaItem
  selecionada: boolean
  agora: Date
  /** URL assinada da foto do lead (ou nada: iniciais). */
  foto?: string | null
  /** Nome do número (conexão), só quando a conta tem mais de um. */
  numero?: string | null
}) {
  // Os filtros moram na URL: continuam ao abrir a conversa.
  const { search } = useLocation()
  const nome = nomeOuTelefone(c.lead.nome, c.lead.telefone)
  const naoLida = c.nao_lidas > 0
  // Apagada: a prévia vira "🚫 Mensagem apagada" e o tipo continua o da mensagem; sem ícone do tipo.
  const tipoPrevia = c.previa?.startsWith('🚫') ? null : (c.previaTipo ?? null)
  const esperaAte = c.situacao === 'em_espera' && c.espera_ate ? c.espera_ate : null
  const pilula = esperaAte ? null : pilulaEspera(c, agora)

  return (
    <li>
      <Link
        to={{ pathname: `/mensagens/${c.id}`, search }}
        aria-current={selecionada ? 'page' : undefined}
        data-nao-lida={naoLida || undefined}
        className={cn(
          'group flex min-h-20 items-center gap-3 pl-3 pr-0 hover:bg-hover focus-visible:-outline-offset-2',
          selecionada && 'bg-primaria-suave hover:bg-primaria-suave',
        )}
      >
        <span className="relative shrink-0">
          <Avatar nome={nome} semente={c.lead_id} src={foto} className="size-12 text-sm" />
          <span
            className="absolute -bottom-0.5 -right-0.5 inline-flex size-[18px] items-center justify-center rounded-full bg-sucesso text-sobre-primaria ring-2 ring-superficie"
            title="WhatsApp"
            data-testid="selo-canal"
          >
            <IconeWhatsApp className="size-3" />
          </span>
        </span>
        <div className="flex min-h-20 min-w-0 flex-1 flex-col justify-center border-b border-borda py-3 pr-3 group-last:border-transparent">
          <div className="flex items-baseline justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1">
              <span className={cn('truncate text-[15px]', naoLida ? 'font-semibold text-texto' : 'font-medium text-texto')}>{nome}</span>
              <SeloAniversario dia={c.lead.aniversario_dia} mes={c.lead.aniversario_mes} agora={agora} className="text-sm" />
            </span>
            <span className={cn('shrink-0 text-xs tabular-nums', naoLida ? 'font-semibold text-primaria-texto' : 'text-texto-3')}>
              {tempoRelativo(c.ultima_mensagem_em, agora)}
            </span>
          </div>
          <div className="mt-1 flex min-h-5 items-center justify-between gap-2">
            <span
              className={cn('flex min-w-0 items-center gap-1 text-[13px]', naoLida ? 'text-primaria-texto' : 'text-texto-3')}
              data-testid="previa-item"
            >
              {numero ? <span className="shrink-0 font-medium text-texto-3">{numero} · </span> : null}
              <IconeTipoMensagem tipo={tipoPrevia} />
              <span className="truncate">{textoSemMarcadores(textoPrevia(c.previa, tipoPrevia)) || ' '}</span>
            </span>
            {naoLida ? <span className="sr-only">Não lida</span> : null}
            {esperaAte ? (
              <span className="inline-flex shrink-0 items-center gap-1 text-xs text-texto-3" data-testid="espera-ate">
                <FolderClock className="size-3.5" aria-hidden />
                até {rotuloQuando(esperaAte, agora)}
              </span>
            ) : pilula ? (
              <span
                className={cn(
                  'inline-flex h-5 shrink-0 items-center gap-0.5 rounded-full px-1.5 text-[11px] font-semibold tabular-nums',
                  pilula.atrasada
                    ? 'bg-perigo-suave text-perigo-texto'
                    : 'bg-primaria-suave text-primaria-texto group-aria-[current=page]:bg-primaria-suave-2',
                )}
                title={`Aguardando resposta há ${pilula.texto}`}
                data-testid="pilula-espera"
                data-atrasada={pilula.atrasada || undefined}
              >
                {pilula.atrasada ? <Timer className="size-3" aria-hidden /> : null}
                <span className="sr-only">Aguardando resposta há </span>
                {pilula.texto}
              </span>
            ) : null}
          </div>
        </div>
      </Link>
    </li>
  )
})
