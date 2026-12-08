import { useState } from 'react'
import { Link } from 'react-router'
import { AlertTriangle, ArrowLeft, ChevronRight, Smartphone, X } from 'lucide-react'
import { EstadoErro } from '@/components/estado'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { dataHora, descreverMovimento, formatarTelefone } from '@/lib/formato'
import type { Etapa, Tag } from '@/lib/tipos'
import { useEuObrigatorio } from '../auth/sessao'
import { useMapaMembros, useMembros } from '../config/hooks'
import { useMapaConexoes } from '../conexoes/hooks'
import { PontoStatus, SeloStatus } from '../conexoes/status'
import { corDaEtapa, estilosDaEtapa } from '../funil/cores-etapa'
import { useFunis } from '../funil/hooks-funis'
import { useMapaPermissoes } from '../permissoes/hooks'
import { acoesResponsavel } from '../permissoes/perfis'
import { TagChip, TagCombobox } from '../tags/componentes'
import { useMapaTags } from '../tags/hooks'
import { BlocoRecolhivel } from './BlocoRecolhivel'
import { CabecalhoLead } from './CabecalhoLead'
import { useAssumir, useTransferir, type ConversaDetalhe } from './hooks-conversas'
import { useConversasDoLead } from './hooks-iniciar'
import { useAcessoConexao, useAplicarTag, useLead, useMoverLead, useMovimentos, useRemoverTag } from './hooks-lead'

/** Onde o painel aparece: coluna fixa ao lado do chat, gaveta por cima ou tela cheia (celular). */
export type VariantePainel = 'coluna' | 'gaveta' | 'tela-cheia'

export function PainelLead({
  conversa,
  variante,
  aoFechar,
}: {
  conversa: ConversaDetalhe
  variante: VariantePainel
  /** Fecha a gaveta ou volta para a conversa (celular). Na coluna, quem recolhe é o botão do chat. */
  aoFechar?: () => void
}) {
  const lead = useLead(conversa.lead_id)

  return (
    <div className="flex h-full min-h-0 flex-col bg-superficie">
      {variante !== 'coluna' ? (
        <div className="flex h-14 shrink-0 items-center gap-1 border-b border-borda px-2">
          {variante === 'tela-cheia' ? (
            <Button variant="fantasma" tamanho="icone" aria-label="Voltar para a conversa" onClick={aoFechar}>
              <ArrowLeft />
            </Button>
          ) : null}
          <p className="flex-1 px-2 text-[15px] font-semibold" aria-hidden>
            Dados do lead
          </p>
          {variante === 'gaveta' ? (
            <Button variant="fantasma" tamanho="icone-sm" aria-label="Fechar painel" onClick={aoFechar}>
              <X />
            </Button>
          ) : null}
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {lead.isPending ? (
          <PainelCarregando />
        ) : lead.isError || !lead.data ? (
          <EstadoErro texto="Não foi possível carregar o lead." aoTentar={() => void lead.refetch()} />
        ) : (
          <>
            <CabecalhoLead lead={lead.data} />
            <SecaoFunil leadId={lead.data.id} etapaId={lead.data.etapa_id} />
            <BlocoRecolhivel titulo="Responsável">
              <SecaoResponsavel conversa={conversa} />
            </BlocoRecolhivel>
            <BlocoRecolhivel titulo="Número">
              <SecaoNumero conversa={conversa} />
            </BlocoRecolhivel>
            <SecaoTags leadId={lead.data.id} tagIds={lead.data.lead_tags.map((t) => t.tag_id)} />
            <SecaoHistorico leadId={lead.data.id} />
          </>
        )}
      </div>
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

/** Bolinha na cor da etapa (mesma regra do quadro do funil). */
function BolinhaEtapa({ etapa, indice }: { etapa: Pick<Etapa, 'tipo'>; indice: number }) {
  return (
    <span aria-hidden className="size-2 shrink-0 rounded-full" style={estilosDaEtapa(corDaEtapa(etapa.tipo, indice)).bolinha} />
  )
}

function SecaoFunil({ leadId, etapaId }: { leadId: string; etapaId: string }) {
  const { data: funis = [] } = useFunis()
  const mover = useMoverLead()
  const funil = funis.find((f) => f.etapas.some((e) => e.id === etapaId))
  return (
    <BlocoRecolhivel titulo="Funil" extra={funil?.nome}>
      <Select
        value={etapaId}
        onValueChange={(v) => {
          const destino = funis.find((f) => f.etapas.some((e) => e.id === v))
          mover.mutate({ leadId, etapaId: v, funilId: destino?.id })
        }}
      >
        <SelectTrigger aria-label="Etapa do funil">
          <SelectValue placeholder="—" />
        </SelectTrigger>
        <SelectContent>
          {funis.map((f, i) => (
            <SelectGroup key={f.id}>
              {i > 0 ? <SelectSeparator /> : null}
              <SelectLabel>{f.nome}</SelectLabel>
              {f.etapas.map((e, j) => (
                <SelectItem key={e.id} value={e.id}>
                  <span className="flex min-w-0 items-center gap-2">
                    <BolinhaEtapa etapa={e} indice={j} />
                    <span className="truncate">{e.nome}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
    </BlocoRecolhivel>
  )
}

function SecaoResponsavel({ conversa }: { conversa: ConversaDetalhe }) {
  const eu = useEuObrigatorio()
  const mapa = useMapaMembros()
  const { data: membros = [] } = useMembros()
  const acesso = useAcessoConexao(conversa.conexao_id)
  const assumir = useAssumir()
  const transferir = useTransferir()
  const [transferindo, setTransferindo] = useState(false)

  const permissoes = useMapaPermissoes()
  const responsavel = conversa.responsavel_id ? mapa.get(conversa.responsavel_id) : null
  const { podeAssumir, podeTransferir } = acoesResponsavel(eu, conversa, permissoes.get(conversa.conexao_id))
  const candidatos = membros.filter(
    (m) =>
      m.usuario_id !== conversa.responsavel_id &&
      (m.papel === 'admin' || (acesso.data ?? []).includes(m.usuario_id)),
  )

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        {conversa.responsavel_id ? (
          <span className="flex min-w-0 items-center gap-2">
            <Avatar nome={responsavel?.nome ?? '—'} semente={conversa.responsavel_id} className="size-7 text-[11px]" />
            <span className="truncate text-sm font-medium">
              {responsavel ? (responsavel.usuario_id === eu.usuarioId ? `${responsavel.nome} (você)` : responsavel.nome) : '—'}
            </span>
          </span>
        ) : (
          <span className="inline-flex min-w-0 items-center gap-1.5 rounded-ui border border-aviso-borda bg-aviso-suave px-2 py-1 text-[13px] font-medium text-aviso-texto">
            <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">Sem responsável</span>
          </span>
        )}
        <div className="flex shrink-0 gap-1.5">
          {podeAssumir ? (
            <Button tamanho="sm" carregando={assumir.isPending} onClick={() => assumir.mutate(conversa.id)}>
              Assumir
            </Button>
          ) : null}
          {podeTransferir && !transferindo ? (
            <Button variant="secundaria" tamanho="sm" onClick={() => setTransferindo(true)}>
              Transferir
            </Button>
          ) : null}
        </div>
      </div>
      {transferindo ? (
        <div className="mt-2 flex gap-1.5">
          <Select
            onValueChange={(usuarioId) =>
              transferir.mutate({ conversaId: conversa.id, usuarioId }, { onSettled: () => setTransferindo(false) })
            }
          >
            <SelectTrigger aria-label="Transferir para" className="h-8 text-[13px]">
              <SelectValue placeholder="Transferir para…" />
            </SelectTrigger>
            <SelectContent>
              {candidatos.length === 0 ? (
                <div className="px-2 py-1.5 text-[13px] text-texto-3">Ninguém disponível</div>
              ) : (
                candidatos.map((m) => (
                  <SelectItem key={m.usuario_id} value={m.usuario_id}>
                    {m.nome}
                    {m.papel === 'admin' ? ' · admin' : ''}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
          <Button variant="fantasma" tamanho="icone-sm" aria-label="Cancelar transferência" onClick={() => setTransferindo(false)}>
            <X />
          </Button>
        </div>
      ) : null}
    </>
  )
}

/** Conexão desta conversa (com status) e as outras conversas do lead por outros números. */
function SecaoNumero({ conversa }: { conversa: ConversaDetalhe }) {
  const conexoes = useMapaConexoes()
  const doLead = useConversasDoLead(conversa.lead_id)
  const atual = conexoes.get(conversa.conexao_id)
  const outras = (doLead.data ?? []).filter((c) => c.id !== conversa.id)

  return (
    <>
      <div className="flex items-center gap-2.5">
        <span
          aria-hidden
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-ui bg-sucesso-suave text-sucesso-texto"
        >
          <Smartphone className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{atual?.nome ?? '—'}</p>
          {atual?.numero ? <p className="truncate text-xs tabular-nums text-texto-3">{formatarTelefone(atual.numero)}</p> : null}
        </div>
        {atual ? <SeloStatus status={atual.status} /> : null}
      </div>
      {outras.length > 0 ? (
        <div className="mt-3">
          <p className="mb-1 text-xs text-texto-3">Outras conversas</p>
          <ul className="-mx-2 flex flex-col">
            {outras.map((c) => {
              const cx = conexoes.get(c.conexao_id)
              return (
                <li key={c.id}>
                  <Link
                    to={`/mensagens/${c.id}`}
                    className="flex min-h-9 items-center gap-2 rounded-ui px-2 text-[13px] hover:bg-hover focus-visible:outline-2 focus-visible:outline-foco pointer-coarse:min-h-11"
                  >
                    {cx ? <PontoStatus status={cx.status} /> : null}
                    <span className="truncate font-medium text-primaria-texto">{cx?.nome ?? 'Outro número'}</span>
                    {cx?.numero ? <span className="truncate tabular-nums text-texto-3">{formatarTelefone(cx.numero)}</span> : null}
                    <ChevronRight className="ml-auto size-4 shrink-0 text-texto-3" aria-hidden />
                  </Link>
                </li>
              )
            })}
          </ul>
        </div>
      ) : null}
    </>
  )
}

function SecaoTags({ leadId, tagIds }: { leadId: string; tagIds: string[] }) {
  const mapa = useMapaTags()
  const aplicar = useAplicarTag()
  const remover = useRemoverTag()
  const tags = tagIds.map((id) => mapa.get(id)).filter((t): t is Tag => Boolean(t))
  return (
    <BlocoRecolhivel titulo="Tags" extra={tags.length > 0 ? tags.length : undefined}>
      <div className="flex flex-wrap items-center gap-1.5">
        {tags.map((t) => (
          <TagChip key={t.id} tag={t} aoRemover={() => remover.mutate({ leadId, tagId: t.id })} />
        ))}
        <TagCombobox
          aplicadas={tagIds}
          aoAplicar={(tagId) => aplicar.mutate({ leadId, tagId })}
          aoCriar={(nome, cor) => aplicar.mutate({ leadId, nome, cor })}
        />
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
            <Button variant="link" tamanho="sm" className="mt-3 text-[13px]" onClick={() => setTodos((v) => !v)}>
              {todos ? 'Ver menos' : `Ver todos (${lista.length})`}
            </Button>
          ) : null}
        </>
      )}
    </BlocoRecolhivel>
  )
}
