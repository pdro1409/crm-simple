import { memo, type CSSProperties, type SyntheticEvent } from 'react'
import { useNavigate } from 'react-router'
import { useDraggable } from '@dnd-kit/core'
import { ArrowRightLeft, GripVertical, MessageCircle, MoreHorizontal, ThumbsDown, Trash2, Trophy } from 'lucide-react'
import { AvatarMembro } from '@/components/avatar-membro'
import { Avatar } from '@/components/ui/avatar'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Dica } from '@/components/ui/tooltip'
import { formatarTelefone, nomeOuTelefone, tempoCurto, dataHora } from '@/lib/formato'
import type { Etapa, Membro, Tag } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { textoSemMarcadores } from '../mensagens/formatar-whatsapp'
import { ListaTags } from '../tags/componentes'
import { conversaMaisRecente, type CardLead } from './hooks-quadro'
import { textoAtendentes } from './texto-atendentes'

export type DadosArrasto = { card: CardLead; fotoUrl: string | null }

/** O que o menu do card oferece (alternativa ao arrasto, também pelo teclado). */
export type AcoesCard = {
  etapas: (Etapa & { cor: string })[]
  ganho: Etapa | null
  perdido: Etapa | null
  aoMover: (card: CardLead, etapa: Etapa) => void
  /** `funil.mover`: arrastar e as opções de mover do menu. */
  podeMover: boolean
  /** `mensagens.ver`: abrir a conversa do lead. */
  podeAbrir: boolean
  /** `leads.excluir`: "Excluir lead" no menu. */
  aoExcluir?: (card: CardLead, nome: string) => void
}

type Comum = {
  card: CardLead
  cor: string
  membros: Map<string, Membro>
  tags: Map<string, Tag>
  /** Nome da conexão quando a conversa não trouxe o embed. */
  nomeConexao: (id: string | null) => string | undefined
  fotoUrl: string | null
  agora: Date
}

/** Card arrastável. Clicar (fora dos botões) abre a conversa mais recente. */
export const CardFunil = memo(function CardFunil({
  recente,
  acoes,
  ...p
}: Comum & { recente: boolean; acoes: AcoesCard }) {
  const navigate = useNavigate()
  const { listeners, setNodeRef, isDragging } = useDraggable({
    id: p.card.id,
    data: { card: p.card, fotoUrl: p.fotoUrl } satisfies DadosArrasto,
    disabled: !acoes.podeMover,
  })
  const conversa = acoes.podeAbrir ? conversaMaisRecente(p.card) : undefined
  const abrir = () => {
    if (conversa) void navigate(`/mensagens/${conversa.id}`)
  }

  return (
    <div ref={setNodeRef} {...listeners} onClick={abrir} className="shrink-0 touch-manipulation">
      <CorpoCard
        {...p}
        conversaId={conversa?.id ?? null}
        aoAbrir={abrir}
        acoes={acoes}
        className={cn(isDragging && 'opacity-20', recente && 'ring-2 ring-primaria ring-offset-2 ring-offset-superficie-2')}
      />
    </div>
  )
})

/** Cópia que segue o cursor durante o arrasto. */
export function CardFlutuante(p: Comum) {
  return (
    <div className="w-[276px] rotate-[1.5deg] cursor-grabbing">
      <CorpoCard {...p} conversaId={null} className="shadow-2xl" />
    </div>
  )
}

const parar = (e: SyntheticEvent) => e.stopPropagation()

function CorpoCard({
  card,
  cor,
  membros,
  tags: mapaTags,
  nomeConexao,
  fotoUrl,
  agora,
  conversaId,
  aoAbrir,
  acoes,
  className,
}: Comum & { conversaId: string | null; aoAbrir?: () => void; acoes?: AcoesCard; className?: string }) {
  const conversa = conversaMaisRecente(card)
  const tags = card.lead_tags.map((t) => mapaTags.get(t.tag_id)).filter((t): t is Tag => Boolean(t))
  const nome = nomeOuTelefone(card.nome, card.telefone)
  const temNome = Boolean(card.nome?.trim())
  // Avatar do rodapé: o atendente principal do lead. A dica cita o responsável da conversa quando é outra pessoa.
  const principalId = card.responsavel_id ?? null
  const principal = principalId ? membros.get(principalId) : undefined
  const daConversaId = conversa?.responsavel_id ?? null
  const daConversa = daConversaId ? membros.get(daConversaId) : undefined
  const dicaAtendente = textoAtendentes(principalId ? (principal?.nome ?? 'Ex-membro') : null, daConversaId && daConversaId !== principalId ? (daConversa?.nome ?? 'Ex-membro') : null)
  const conexao = conversa?.conexoes?.nome ?? nomeConexao(conversa?.conexao_id ?? null)
  const ultimo = conversa?.ultima_mensagem_em ?? card.ultima_mensagem_em

  return (
    <article
      data-card-lead
      aria-label={nome}
      className={cn(
        'group relative flex overflow-hidden rounded-[5px] border border-borda bg-superficie shadow-card-funil transition-all duration-200',
        'hover:-translate-y-px hover:border-borda-forte hover:shadow-card-funil-hover',
        acoes?.podeMover !== false && 'cursor-grab active:cursor-grabbing',
        className,
      )}
    >
      <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ backgroundColor: cor }} />
      <div className="flex min-w-0 flex-1 flex-col gap-[7px] pb-2.5 pl-4 pr-3 pt-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar
            nome={nome}
            semente={card.id}
            src={fotoUrl}
            className="h-[34px] w-[34px] rounded-[10px] text-[11px]"
          />
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-sm font-semibold leading-5" title={nome}>
              {nome}
            </h3>
            {temNome ? (
              <p className="truncate text-xs leading-4 tabular-nums text-texto-3">{formatarTelefone(card.telefone)}</p>
            ) : null}
          </div>
          {acoes?.podeMover !== false ? (
            <GripVertical
              aria-hidden
              className="size-4 shrink-0 text-texto-3 opacity-0 transition-opacity group-hover:opacity-100"
            />
          ) : null}
        </div>

        {conversa?.previa ? (
          <p className="truncate text-[13px] leading-5 text-texto-2" title={textoSemMarcadores(conversa.previa)}>
            {textoSemMarcadores(conversa.previa)}
          </p>
        ) : null}

        {tags.length > 0 ? <ListaTags tags={tags} max={3} /> : null}

        <div className="flex min-w-0 items-center gap-2 border-t border-borda pt-2">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <span
              aria-hidden
              className="inline-flex size-5 shrink-0 items-center justify-center rounded-[5px] bg-sucesso-suave text-sucesso"
            >
              <IconeWhatsApp className="size-3" />
            </span>
            <span className="min-w-0 truncate text-xs text-texto-2" title={conexao ? `Conexão: ${conexao}` : undefined}>
              {conexao ?? 'Sem conexão'}
            </span>
            <Dica texto={dicaAtendente} lado="top">
              <span className="inline-flex shrink-0" data-testid="atendente-principal-card">
                {principalId ? (
                  <AvatarMembro membro={principal} titulo={dicaAtendente} className="size-6 text-[10px]" />
                ) : (
                  <Avatar nome="—" neutro titulo={dicaAtendente} className="size-6 text-[10px]" />
                )}
              </span>
            </Dica>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {ultimo ? (
              <time
                dateTime={ultimo}
                title={`Último contato: ${dataHora(ultimo)}`}
                className="text-[11px] tabular-nums text-texto-3"
              >
                {tempoCurto(ultimo, agora)}
              </time>
            ) : null}
            {acoes ? <MenuCard card={card} nome={nome} acoes={acoes} conversaId={conversaId} aoAbrir={aoAbrir} /> : null}
            {acoes ? (
              <button
                type="button"
                aria-label={conversaId ? `Abrir conversa com ${nome}` : `${nome} não tem conversa visível`}
                title={conversaId ? 'Abrir conversa' : 'Sem conversa visível'}
                disabled={!conversaId}
                onClick={(e) => {
                  e.stopPropagation()
                  aoAbrir?.()
                }}
                onPointerDown={parar}
                onMouseDown={parar}
                onTouchStart={parar}
                className={cn(
                  // No toque, o botão tem 44 px (área transparente) e o quadrado azul continua com 28 px.
                  'group/abrir relative inline-flex size-7 items-center justify-center rounded-[5px] after:absolute after:-inset-1 pointer-coarse:size-11 pointer-coarse:after:hidden',
                  'disabled:pointer-events-none disabled:opacity-40',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco',
                )}
              >
                <span className="inline-flex size-7 items-center justify-center rounded-[5px] bg-primaria text-sobre-primaria shadow-ui transition-transform group-hover/abrir:bg-primaria-hover group-active/abrir:scale-95">
                  <MessageCircle className="size-3.5" aria-hidden />
                </span>
              </button>
            ) : (
              <span aria-hidden className="inline-flex size-7 items-center justify-center rounded-[5px] bg-primaria text-sobre-primaria">
                <MessageCircle className="size-3.5" />
              </span>
            )}
          </div>
        </div>
      </div>
    </article>
  )
}

function MenuCard({
  card,
  nome,
  acoes,
  conversaId,
  aoAbrir,
}: {
  card: CardLead
  nome: string
  acoes: AcoesCard
  conversaId: string | null
  aoAbrir?: () => void
}) {
  const bloquear = { onClick: parar, onPointerDown: parar, onMouseDown: parar, onTouchStart: parar }
  const naEtapa = (e: Etapa | null) => Boolean(e && e.id === card.etapa_id)
  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          aria-label={`Ações de ${nome}`}
          {...bloquear}
          className={cn(
            'relative inline-flex size-7 items-center justify-center rounded-[5px] text-texto-3 transition-colors after:absolute after:-inset-1 pointer-coarse:size-11 pointer-coarse:after:hidden',
            'hover:bg-hover hover:text-texto data-[state=open]:bg-hover data-[state=open]:text-texto',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco',
          )}
        >
          <MoreHorizontal className="size-4" aria-hidden />
        </button>
      </MenuTrigger>
      <MenuContent {...bloquear} className="w-56">
        {acoes.podeMover ? (
          <>
            <MenuItem
              disabled={!acoes.ganho || naEtapa(acoes.ganho)}
              onSelect={() => acoes.ganho && acoes.aoMover(card, acoes.ganho)}
            >
              <Trophy /> {acoes.ganho ? 'Mover para Ganho' : 'Sem etapa de ganho'}
            </MenuItem>
            <MenuItem
              disabled={!acoes.perdido || naEtapa(acoes.perdido)}
              onSelect={() => acoes.perdido && acoes.aoMover(card, acoes.perdido)}
            >
              <ThumbsDown /> {acoes.perdido ? 'Mover para Perdido' : 'Sem etapa de perda'}
            </MenuItem>
            <MenuSub>
              <MenuSubTrigger>
                <ArrowRightLeft /> Mover para etapa
              </MenuSubTrigger>
              <MenuSubContent {...bloquear}>
                {acoes.etapas.map((e) => (
                  <MenuItem key={e.id} disabled={e.id === card.etapa_id} onSelect={() => acoes.aoMover(card, e)}>
                    <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: e.cor } satisfies CSSProperties} />
                    <span className="truncate">{e.nome}</span>
                  </MenuItem>
                ))}
              </MenuSubContent>
            </MenuSub>
            <MenuSeparator />
          </>
        ) : null}
        <MenuItem disabled={!conversaId} onSelect={() => aoAbrir?.()}>
          <MessageCircle /> Abrir conversa
        </MenuItem>
        {acoes.aoExcluir ? (
          <>
            <MenuSeparator />
            <MenuItem destrutivo onSelect={() => acoes.aoExcluir?.(card, nome)}>
              <Trash2 /> Excluir lead
            </MenuItem>
          </>
        ) : null}
      </MenuContent>
    </Menu>
  )
}

/** Marca do WhatsApp simplificada (balão com fone), no traço do lucide. */
function IconeWhatsApp({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M3.5 20.5l1.3-4.1A8.5 8.5 0 1 1 8 19.4z" />
      <path d="M9 8.6c.2-.5.6-.6.9-.6h.4c.2 0 .4.1.5.4l.7 1.6c.1.2 0 .5-.1.6l-.5.6c-.1.1-.1.3 0 .5.6 1 1.4 1.8 2.4 2.4.2.1.4.1.5 0l.6-.5c.2-.1.4-.2.6-.1l1.6.7c.3.1.4.3.4.5v.4c0 .3-.1.7-.6.9-.6.3-1.4.4-2.2.1-2.1-.7-3.8-2.4-4.5-4.5-.3-.8-.2-1.6.1-2.2z" />
    </svg>
  )
}
