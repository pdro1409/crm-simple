import { memo, type CSSProperties, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { useDraggable } from '@dnd-kit/core'
import {
  ArrowRightLeft,
  Banknote,
  Calendar,
  CalendarClock,
  ListPlus,
  MessageCircle,
  MoreHorizontal,
  ThumbsDown,
  Trash2,
  Trophy,
} from 'lucide-react'
import { AvatarMembro } from '@/components/avatar-membro'
import { IconeWhatsApp } from '@/components/icone-whatsapp'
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
import { dataCompleta, nomeOuTelefone } from '@/lib/formato'
import type { Etapa, EtapaTipo, Membro, Tag } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { ListaTags } from '../tags/componentes'
import { tituloDoNegocio } from '../negocios/formato'
import { bloquear, ESTILO_ICONE_CARD } from './card-util'
import { EditorTagsCard, LinkSemAtendente } from './CardFunilAcoes'
import { SubmenuAtendente } from '../atendimento/SubmenuAtendente'
import { BotaoNovaAtividade, LinkAtividades, LinkCampos, LinkProdutos, SeloTipo, ValorNoCard } from './CardFunilNegocio'
import { conversaMaisRecente, type CardNegocio, type ConversaCard } from './hooks-quadro'
import { conversaParaAtendente } from '../atendimento/situacao'
import { textoAtendentes } from './texto-atendentes'

export type DadosArrasto = { card: CardNegocio; fotoUrl: string | null }

/** O que o menu do card oferece (alternativa ao arrasto, também pelo teclado). */
export type AcoesCard = {
  etapas: (Etapa & { corCss: string })[]
  ganho: Etapa | null
  perdido: Etapa | null
  aoMover: (card: CardNegocio, etapa: Etapa) => void
  /** `funil.mover`: arrastar e as opções de mover do menu. */
  podeMover: boolean
  /** `mensagens.ver`: abrir a conversa do lead. */
  podeAbrir: boolean
  /** Clique no card: abre o painel do negócio. */
  aoAbrirNegocio?: (card: CardNegocio) => void
  /** `negocios.excluir`: "Excluir negócio" no menu. */
  aoExcluir?: (card: CardNegocio, titulo: string) => void
  /** Regra do Transferir (mensagens.ver + número): "Sem atendente" vira link com a lista de membros. */
  podeTransferir?: (conversa: ConversaCard) => boolean
  /** `leads.editar`: ícone de tags abre o editor (tags do lead do negócio). */
  podeEditarTags?: boolean
  /** `negocios.editar`: valor no próprio card, produtos, atividades e campos editáveis; sem ela, só leitura. */
  podeEditarNegocio?: boolean
}

type Comum = {
  card: CardNegocio
  /** Tipo da etapa do card: ganho e perdido ganham a bandeira no canto. */
  tipoEtapa?: EtapaTipo
  membros: Map<string, Membro>
  tags: Map<string, Tag>
  fotoUrl: string | null
  agora: Date
}

/** Card arrastável. Clicar (fora dos botões) abre o painel do negócio; o ícone do WhatsApp abre a conversa mais recente. */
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
  const conversa = acoes.podeAbrir ? conversaMaisRecente(p.card.lead) : undefined
  const abrir = () => {
    if (conversa) void navigate(`/mensagens/${conversa.id}`)
  }

  return (
    <div ref={setNodeRef} {...listeners} onClick={() => acoes.aoAbrirNegocio?.(p.card)} className="shrink-0 touch-manipulation">
      <CorpoCard
        {...p}
        conversaId={conversa?.id ?? null}
        aoAbrir={abrir}
        acoes={acoes}
        className={cn(isDragging && 'opacity-20', recente && 'ring-2 ring-primaria-traco ring-offset-2 ring-offset-superficie')}
      />
    </div>
  )
})

/** Cópia que segue o cursor durante o arrasto. */
export function CardFlutuante(p: Comum) {
  return (
    <div className="w-[286px] rotate-[1.5deg] cursor-grabbing">
      <CorpoCard {...p} conversaId={null} className="shadow-2xl" />
    </div>
  )
}

const BANDEIRA: Partial<Record<EtapaTipo, { classe: string; rotulo: string }>> = {
  ganho: { classe: 'bg-sucesso', rotulo: 'Ganho' },
  perdido: { classe: 'bg-perigo', rotulo: 'Perdido' },
}

/** Fita em "V" no canto superior direito (ganho verde, perdido vermelho). */
function Bandeira({ tipo }: { tipo: EtapaTipo | undefined }) {
  const b = tipo ? BANDEIRA[tipo] : undefined
  if (!b) return null
  return (
    <span
      role="img"
      aria-label={b.rotulo}
      title={b.rotulo}
      data-bandeira={tipo}
      className={cn('absolute right-3 top-0 h-6 w-4', b.classe)}
      style={{ clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 72%, 0 100%)' } satisfies CSSProperties}
    />
  )
}

function CorpoCard({
  card,
  tipoEtapa,
  membros,
  tags: mapaTags,
  fotoUrl,
  agora,
  conversaId,
  aoAbrir,
  acoes,
  className,
}: Comum & { conversaId: string | null; aoAbrir?: () => void; acoes?: AcoesCard; className?: string }) {
  const lead = card.lead
  const conversa = conversaMaisRecente(lead)
  const tags = lead.lead_tags.map((t) => mapaTags.get(t.tag_id)).filter((t): t is Tag => Boolean(t))
  const nomeLead = nomeOuTelefone(lead.nome, lead.telefone)
  const nome = tituloDoNegocio(card.titulo, lead)
  const temTitulo = Boolean(card.titulo?.trim())
  // Linha do atendente: o atendente principal do lead. A dica cita o responsável da conversa quando é outra pessoa.
  const principalId = lead.responsavel_id ?? null
  const principal = principalId ? membros.get(principalId) : undefined
  const responsavelId = conversa?.responsavel_id ?? null
  const responsavel = responsavelId ? membros.get(responsavelId) : undefined
  const dicaAtendente = textoAtendentes(
    principalId ? (principal?.nome ?? 'Ex-membro') : null,
    responsavelId && responsavelId !== principalId ? (responsavel?.nome ?? 'Ex-membro') : null,
  )
  const naoLidas = (conversa?.nao_lidas ?? 0) > 0
  const comBandeira = Boolean(tipoEtapa && BANDEIRA[tipoEtapa])
  // "Sem atendente" como link: só com conversa aberta ou em espera sem responsável (a mesma do "Atendente ▸").
  const alvo = conversaParaAtendente(lead.conversas)
  const podeTransferir = Boolean(acoes && alvo && !alvo.responsavel_id && acoes.podeTransferir?.(alvo))
  const editaTags = Boolean(acoes?.podeEditarTags)
  const interativo = Boolean(acoes)
  const podeEditar = Boolean(acoes?.podeEditarNegocio)
  const linha = { card, nome, podeEditar, interativo }

  return (
    <article
      data-card-lead
      aria-label={nome}
      className={cn(
        'group relative flex flex-col gap-3 rounded-lg border border-borda bg-superficie p-4 shadow-card-funil transition-[border-color,box-shadow] duration-200',
        'hover:border-borda-forte hover:shadow-card-funil-hover',
        acoes?.podeMover !== false && 'cursor-grab active:cursor-grabbing',
        className,
      )}
    >
      <Bandeira tipo={tipoEtapa} />

      <div className={cn('flex min-w-0 items-start gap-2.5', comBandeira && 'pr-5')}>
        <Avatar nome={nomeLead} semente={lead.id} src={fotoUrl} className="size-8 text-[11px]" />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h3
              className="min-w-0 truncate text-base font-semibold leading-6"
              title={temTitulo ? `${nome} · ${nomeLead}` : nome}
            >
              {nome}
            </h3>
            <SeloTipo documento={lead.documento_mascarado} />
            {card.numero !== undefined ? (
              <span className="ml-auto shrink-0 text-[13px] tabular-nums text-texto-3" data-numero>
                #{card.numero}
              </span>
            ) : null}
          </div>
          <LinkProdutos {...linha} />
        </div>
      </div>

      <div className="flex flex-col gap-2 text-[13px] leading-5 text-texto-2">
        <div className="flex min-w-0 items-center gap-2">
          <AvatarMembro membro={principal} className="size-4 shrink-0 text-[7px]" />
          <span className="sr-only">Atendente principal: </span>
          {principalId ? (
            <span className="flex min-w-0 items-center" title={dicaAtendente} data-testid="atendente-principal-card">
              <span className="truncate">{principal?.nome ?? 'Ex-membro'}</span>
            </span>
          ) : podeTransferir && alvo ? (
            <LinkSemAtendente conversaId={alvo.id} conexaoId={alvo.conexao_id} nome={nomeLead} />
          ) : (
            <span className="truncate text-texto-3" title={dicaAtendente}>
              Sem atendente
            </span>
          )}
        </div>

        <Linha icone={<Banknote />} rotulo="Valor">
          <ValorNoCard {...linha} />
        </Linha>

        {card.criado_em ? (
          <Linha icone={<Calendar />} rotulo="Entrada">
            <time dateTime={card.criado_em} className="tabular-nums">
              {dataCompleta(card.criado_em)}
            </time>
          </Linha>
        ) : null}

        <div className="flex min-w-0 items-center gap-2">
          <Linha icone={<CalendarClock />} rotulo="Atividades" className="flex-1">
            <LinkAtividades {...linha} agora={agora} />
          </Linha>
          <BotaoConversa nome={nome} conversaId={conversaId} naoLidas={naoLidas} aoAbrir={aoAbrir} interativo={interativo} />
        </div>

        <div className="flex min-w-0 items-center gap-2">
          <Linha icone={<ListPlus />} rotulo="Campos adicionais" className="flex-1">
            <LinkCampos {...linha} />
          </Linha>
          {interativo && podeEditar ? <BotaoNovaAtividade card={card} nome={nome} agora={agora} /> : null}
        </div>
      </div>

      {tags.length > 0 || interativo ? (
        <div className="-mb-1 flex min-w-0 items-center gap-1 border-t border-borda pt-3">
          <div className="min-w-0 flex-1">{tags.length > 0 ? <ListaTags tags={tags} max={3} /> : null}</div>
          {acoes ? (
            <MenuCard
              card={card}
              nome={nome}
              acoes={acoes}
              conversaId={conversaId}
              aoAbrir={aoAbrir}
              className="-my-1.5"
            />
          ) : null}
          {editaTags ? (
            <EditorTagsCard leadId={lead.id} nome={nomeLead} aplicadas={lead.lead_tags.map((t) => t.tag_id)} />
          ) : null}
        </div>
      ) : null}
    </article>
  )
}

/** Linha de informação: ícone de 16 px à esquerda e o texto. */
function Linha({
  icone,
  rotulo,
  children,
  className,
}: {
  icone: ReactNode
  rotulo: string
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex min-w-0 items-center gap-2', className)}>
      <span aria-hidden title={rotulo} className="inline-flex shrink-0 text-texto-3 [&_svg]:size-4">
        {icone}
      </span>
      <span className="sr-only">{rotulo}: </span>
      {children}
    </div>
  )
}

/** Ícone do WhatsApp (contorno) que abre a conversa; ponto vermelho com mensagens não lidas. */
function BotaoConversa({
  nome,
  conversaId,
  naoLidas,
  aoAbrir,
  interativo,
}: {
  nome: string
  conversaId: string | null
  naoLidas: boolean
  aoAbrir?: () => void
  interativo: boolean
}) {
  const ponto = naoLidas ? (
    <span aria-hidden data-nao-lidas className="absolute right-1 top-1 size-2 rounded-full bg-perigo ring-2 ring-superficie" />
  ) : null
  if (!interativo) {
    return (
      <span aria-hidden className={cn(ESTILO_ICONE_CARD, 'text-sucesso')}>
        <IconeWhatsApp className="size-[18px]" />
        {ponto}
      </span>
    )
  }
  const rotulo = conversaId
    ? `Abrir conversa com ${nome}${naoLidas ? ' (mensagens não lidas)' : ''}`
    : `${nome} não tem conversa visível`
  return (
    <button
      type="button"
      aria-label={rotulo}
      title={conversaId ? (naoLidas ? 'Abrir conversa · não lidas' : 'Abrir conversa') : 'Sem conversa visível'}
      disabled={!conversaId}
      {...bloquear}
      onClick={(e) => {
        e.stopPropagation()
        aoAbrir?.()
      }}
      className={cn(ESTILO_ICONE_CARD, '-my-1.5 -mr-2 text-sucesso hover:text-sucesso-texto')}
    >
      <IconeWhatsApp className="size-[18px]" />
      {ponto}
    </button>
  )
}

function MenuCard({
  card,
  nome,
  acoes,
  conversaId,
  aoAbrir,
  className,
}: {
  card: CardNegocio
  nome: string
  acoes: AcoesCard
  conversaId: string | null
  aoAbrir?: () => void
  className?: string
}) {
  const naEtapa = (e: Etapa | null) => Boolean(e && e.id === card.etapa_id)
  // "Atendente ▸": só com mensagens.ver (a rota exige) e conversa visível; age na aberta ou em espera mais recente.
  const temConversa = Boolean(acoes.podeAbrir && card.lead.conversas.length > 0)
  const alvo = temConversa ? conversaParaAtendente(card.lead.conversas) : null
  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          aria-label={`Ações de ${nome}`}
          {...bloquear}
          className={cn(
            ESTILO_ICONE_CARD,
            // Aparece no hover e no foco do card; no toque, sempre.
            'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100',
            className,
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
                    <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: e.corCss } satisfies CSSProperties} />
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
        {temConversa ? (
          <SubmenuAtendente
            leadId={card.lead.id}
            nomeLead={nomeOuTelefone(card.lead.nome, card.lead.telefone)}
            conexaoId={alvo?.conexao_id ?? null}
            responsavelId={alvo?.responsavel_id ?? null}
            bloqueado={!alvo}
            bloquear={bloquear}
          />
        ) : null}
        {acoes.aoExcluir ? (
          <>
            <MenuSeparator />
            <MenuItem destrutivo onSelect={() => acoes.aoExcluir?.(card, nome)}>
              <Trash2 /> Excluir negócio
            </MenuItem>
          </>
        ) : null}
      </MenuContent>
    </Menu>
  )
}

