import { useState, type KeyboardEvent } from 'react'
import { Pencil, X } from 'lucide-react'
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
import { EstadoErro } from '@/components/estado'
import { dataHora, descreverMovimento, formatarTelefone } from '@/lib/formato'
import { useFotoLead } from '@/lib/fotos-leads'
import type { Tag } from '@/lib/tipos'
import { useEuObrigatorio, usePode } from '../auth/sessao'
import { useMapaCargosConta } from '../cargos/hooks'
import { useMapaMembros, useMembros } from '../config/hooks'
import { useFunis, useMapaEtapas } from '../funil/hooks-funis'
import { useMapaPermissoes } from '../permissoes/hooks'
import { acoesResponsavel, podeReceberConversa } from '../permissoes/acoes'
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
    <section className="border-b border-borda px-5 py-4 last:border-b-0">
      <div className="mb-2.5 flex min-h-6 items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-texto-3">{titulo}</h3>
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
      <header className="flex h-16 shrink-0 items-center gap-2 border-b border-borda px-3">
        <Button variant="fantasma" tamanho="icone-sm" aria-label="Fechar painel" onClick={aoFechar}>
          <X />
        </Button>
        <h2 className="text-[15px] font-semibold">Dados do lead</h2>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {lead.isPending ? (
          <div className="flex flex-col items-center gap-3 px-5 py-6" aria-busy="true">
            <Skeleton className="size-20 rounded-full" />
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="mt-4 h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : lead.isError || !lead.data ? (
          <EstadoErro aoTentar={() => void lead.refetch()} />
        ) : (
          <>
            <NomeTelefone leadId={lead.data.id} nome={lead.data.nome} telefone={lead.data.telefone} fotoPath={lead.data.foto_path} />
            <SecaoEtapaVisual etapaId={lead.data.etapa_id} />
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

function NomeTelefone({
  leadId,
  nome,
  telefone,
  fotoPath,
}: {
  leadId: string
  nome: string | null
  telefone: string
  fotoPath: string | null
}) {
  const podeEditar = usePode('leads.editar')
  const foto = useFotoLead(fotoPath)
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

  const exibido = renomear.isPending ? valor : nome
  return (
    <div className="flex flex-col items-center border-b border-borda px-5 pb-5 pt-6 text-center">
      <Avatar nome={exibido || formatarTelefone(telefone)} semente={leadId} src={foto} className="size-20 text-xl" />
      <div className="mt-3 w-full">
        {!podeEditar ? (
          <p className={exibido ? 'truncate px-2 text-[17px] font-semibold leading-9' : 'truncate px-2 text-[17px] font-semibold leading-9 text-texto-3'}>
            {exibido || 'Sem nome'}
          </p>
        ) : editando ? (
          <input
            autoFocus
            value={valor}
            maxLength={120}
            aria-label="Nome do lead"
            onChange={(e) => setValor(e.target.value)}
            onBlur={salvar}
            onKeyDown={aoTeclar}
            className="h-9 w-full rounded-ui border border-primaria px-2 text-center text-[17px] font-semibold outline-none ring-3 ring-primaria/15"
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setValor(nome ?? '')
              setEditando(true)
            }}
            className="group mx-auto flex h-9 max-w-full items-center justify-center gap-2 rounded-ui px-2 hover:bg-hover"
            aria-label="Editar nome"
          >
            <span className={exibido ? 'truncate text-[17px] font-semibold' : 'truncate text-[17px] font-semibold text-texto-3'}>
              {exibido || 'Sem nome'}
            </span>
            <Pencil className="size-3.5 shrink-0 text-texto-3 opacity-60 group-hover:opacity-100 group-focus-visible:opacity-100" />
          </button>
        )}
      </div>
      <p className="mt-0.5 text-sm tabular-nums text-texto-2">{formatarTelefone(telefone)}</p>
    </div>
  )
}

/** Funil e etapa atuais, com a cor do tipo, logo abaixo do nome. */
function SecaoEtapaVisual({ etapaId }: { etapaId: string }) {
  const etapa = useMapaEtapas().get(etapaId)
  if (!etapa) return null
  const cor = etapa.tipo === 'ganho' ? 'bg-etapa-ganho' : etapa.tipo === 'perdido' ? 'bg-etapa-perdido' : 'bg-etapa-normal'
  return (
    <div className="flex items-center justify-center gap-2 border-b border-borda bg-superficie-2 px-5 py-2 text-[13px] text-texto-2">
      <span aria-hidden className={`size-2 shrink-0 rounded-full ${cor}`} />
      <span className="truncate">
        {etapa.funil.nome} · <span className="font-medium text-texto">{etapa.nome}</span>
      </span>
    </div>
  )
}

function SecaoEtapa({ leadId, etapaId }: { leadId: string; etapaId: string }) {
  const { data: funis = [] } = useFunis()
  const mover = useMoverLead()
  const podeMover = usePode('funil.mover')
  return (
    <Secao titulo="Etapa">
      <Select
        value={etapaId}
        disabled={!podeMover}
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
  const cargos = useMapaCargosConta()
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
      podeReceberConversa(cargos.get(m.cargo_id), (acesso.data ?? []).includes(m.usuario_id)),
  )

  return (
    <Secao titulo="Responsável">
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2">
          {conversa.responsavel_id ? (
            <Avatar nome={responsavel?.nome ?? '—'} semente={conversa.responsavel_id} className="size-7 text-[11px]" />
          ) : null}
          <span className={responsavel ? 'truncate font-medium' : 'truncate text-texto-3'}>
            {responsavel ? (responsavel.usuario_id === eu.usuarioId ? `${responsavel.nome} (você)` : responsavel.nome) : conversa.responsavel_id ? '—' : 'Sem responsável'}
          </span>
        </span>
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
  const podeEditar = usePode('leads.editar')
  const tags = tagIds.map((id) => mapa.get(id)).filter((t): t is Tag => Boolean(t))
  return (
    <Secao titulo="Tags">
      <div className="flex flex-wrap items-center gap-1.5">
        {tags.map((t) => (
          <TagChip key={t.id} tag={t} aoRemover={podeEditar ? () => remover.mutate({ leadId, tagId: t.id }) : undefined} />
        ))}
        {podeEditar ? (
          <TagCombobox
            aplicadas={tagIds}
            aoAplicar={(tagId) => aplicar.mutate({ leadId, tagId })}
            aoCriar={(nome, cor) => aplicar.mutate({ leadId, nome, cor })}
          />
        ) : tags.length === 0 ? (
          <span className="text-[13px] text-texto-3">Sem tags</span>
        ) : null}
      </div>
    </Secao>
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
    <Secao titulo="Histórico do funil">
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
    </Secao>
  )
}
