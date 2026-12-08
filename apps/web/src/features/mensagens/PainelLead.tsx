import { useState, type KeyboardEvent } from 'react'
import { Pencil, X } from 'lucide-react'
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
import { EstadoErro } from '@/components/estado'
import { dataHora, descreverMovimento, formatarTelefone } from '@/lib/formato'
import type { Tag } from '@/lib/tipos'
import { useEuObrigatorio } from '../auth/sessao'
import { useMapaMembros, useMembros } from '../config/hooks'
import { useFunis } from '../funil/hooks-funis'
import { TagChip, TagCombobox } from '../tags/componentes'
import { useMapaTags } from '../tags/hooks'
import { useAssumir, useTransferir, type ConversaDetalhe } from './hooks-conversas'
import {
  useAcessoConexao,
  useAplicarTag,
  useLead,
  useMoverLead,
  useMovimentos,
  useRemoverTag,
  useRenomearLead,
} from './hooks-lead'

function Secao({ titulo, children, acao }: { titulo: string; children: React.ReactNode; acao?: React.ReactNode }) {
  return (
    <section className="border-b border-borda px-4 py-3.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-texto-3">{titulo}</h3>
        {acao}
      </div>
      {children}
    </section>
  )
}

export function PainelLead({ conversa, aoFechar }: { conversa: ConversaDetalhe; aoFechar: () => void }) {
  const lead = useLead(conversa.lead_id)

  return (
    <div className="flex h-full min-h-0 flex-col bg-superficie">
      <header className="flex min-h-14 items-center justify-between border-b border-borda px-4">
        <h2 className="font-semibold">Lead</h2>
        <Button variant="fantasma" tamanho="icone-sm" className="xl:hidden" aria-label="Fechar painel" onClick={aoFechar}>
          <X />
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {lead.isPending ? (
          <div className="flex flex-col gap-3 p-4">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-9" />
            <Skeleton className="h-9" />
          </div>
        ) : lead.isError || !lead.data ? (
          <EstadoErro aoTentar={() => void lead.refetch()} />
        ) : (
          <>
            <NomeTelefone leadId={lead.data.id} nome={lead.data.nome} telefone={lead.data.telefone} />
            <SecaoEtapa leadId={lead.data.id} etapaId={lead.data.etapa_id} />
            <SecaoResponsavel conversa={conversa} />
            <SecaoTags leadId={lead.data.id} tagIds={lead.data.lead_tags.map((t) => t.tag_id)} />
            <SecaoHistorico leadId={lead.data.id} />
          </>
        )}
      </div>
    </div>
  )
}

function NomeTelefone({ leadId, nome, telefone }: { leadId: string; nome: string | null; telefone: string }) {
  const [editando, setEditando] = useState(false)
  const [valor, setValor] = useState(nome ?? '')
  const renomear = useRenomearLead()

  function salvar() {
    const limpo = valor.trim()
    setEditando(false)
    if (limpo && limpo !== (nome ?? '')) renomear.mutate({ leadId, nome: limpo })
  }

  function aoTeclar(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') salvar()
    if (e.key === 'Escape') {
      setValor(nome ?? '')
      setEditando(false)
    }
  }

  return (
    <div className="border-b border-borda px-4 py-3.5">
      {editando ? (
        <input
          autoFocus
          value={valor}
          maxLength={120}
          aria-label="Nome do lead"
          onChange={(e) => setValor(e.target.value)}
          onBlur={salvar}
          onKeyDown={aoTeclar}
          className="-mx-1.5 h-8 w-[calc(100%+0.75rem)] rounded-[6px] border border-primaria px-1.5 text-[15px] font-semibold outline-none ring-2 ring-primaria/20"
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            setValor(nome ?? '')
            setEditando(true)
          }}
          className="group -mx-1.5 flex h-8 w-[calc(100%+0.75rem)] items-center gap-2 rounded-[6px] px-1.5 text-left hover:bg-hover"
          aria-label="Editar nome"
        >
          <span className="truncate text-[15px] font-semibold">{renomear.isPending ? valor : nome || 'Sem nome'}</span>
          <Pencil className="size-3.5 shrink-0 text-texto-3 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100" />
        </button>
      )}
      <p className="mt-0.5 text-[13px] tabular-nums text-texto-2">{formatarTelefone(telefone)}</p>
    </div>
  )
}

function SecaoEtapa({ leadId, etapaId }: { leadId: string; etapaId: string }) {
  const { data: funis = [] } = useFunis()
  const mover = useMoverLead()
  return (
    <Secao titulo="Etapa">
      <Select
        value={etapaId}
        onValueChange={(v) => {
          const funil = funis.find((f) => f.etapas.some((e) => e.id === v))
          mover.mutate({ leadId, etapaId: v, funilId: funil?.id })
        }}
      >
        <SelectTrigger aria-label="Etapa">
          <SelectValue placeholder="—" />
        </SelectTrigger>
        <SelectContent>
          {funis.map((f, i) => (
            <SelectGroup key={f.id}>
              {i > 0 ? <SelectSeparator /> : null}
              <SelectLabel>{f.nome}</SelectLabel>
              {f.etapas.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.nome}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
    </Secao>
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

  const responsavel = conversa.responsavel_id ? mapa.get(conversa.responsavel_id) : null
  const podeTransferir = eu.papel === 'admin' || conversa.responsavel_id === eu.usuarioId
  const candidatos = membros.filter(
    (m) =>
      m.usuario_id !== conversa.responsavel_id &&
      (m.papel === 'admin' || (acesso.data ?? []).includes(m.usuario_id)),
  )

  return (
    <Secao titulo="Responsável">
      <div className="flex items-center justify-between gap-2">
        <span className={responsavel ? 'font-medium' : 'text-texto-3'}>
          {responsavel ? (responsavel.usuario_id === eu.usuarioId ? `${responsavel.nome} (você)` : responsavel.nome) : conversa.responsavel_id ? '—' : 'Sem responsável'}
        </span>
        <div className="flex gap-1.5">
          {!conversa.responsavel_id ? (
            <Button tamanho="sm" disabled={assumir.isPending} onClick={() => assumir.mutate(conversa.id)}>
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
              transferir.mutate(
                { conversaId: conversa.id, usuarioId },
                { onSettled: () => setTransferindo(false) },
              )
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
    </Secao>
  )
}

function SecaoTags({ leadId, tagIds }: { leadId: string; tagIds: string[] }) {
  const mapa = useMapaTags()
  const aplicar = useAplicarTag()
  const remover = useRemoverTag()
  const tags = tagIds.map((id) => mapa.get(id)).filter((t): t is Tag => Boolean(t))
  return (
    <Secao titulo="Tags">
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
    </Secao>
  )
}

function SecaoHistorico({ leadId }: { leadId: string }) {
  const movimentos = useMovimentos(leadId)
  const mapa = useMapaMembros()
  return (
    <Secao titulo="Histórico do funil">
      {movimentos.isPending ? (
        <Skeleton className="h-10" />
      ) : !movimentos.data?.length ? (
        <p className="text-[13px] text-texto-3">Sem movimentos.</p>
      ) : (
        <ol className="relative flex flex-col gap-3 border-l border-borda pl-3.5">
          {movimentos.data.map((m) => (
            <li key={m.id} className="relative">
              <span aria-hidden className="absolute -left-[18.5px] top-1.5 size-2 rounded-full border-2 border-superficie bg-borda-forte" />
              <p className="text-[13px]">{descreverMovimento(m, m.usuario_id ? mapa.get(m.usuario_id)?.nome : null)}</p>
              <p className="text-[11px] tabular-nums text-texto-3">{dataHora(m.criado_em)}</p>
            </li>
          ))}
        </ol>
      )}
    </Secao>
  )
}
