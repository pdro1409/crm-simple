import { useState } from 'react'
import { Link } from 'react-router'
import { AlertTriangle, ArrowLeft, ChevronRight, Smartphone, X } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { formatarTelefone } from '@/lib/formato'
import { useEuObrigatorio } from '../auth/sessao'
import { useMapaCargosConta } from '../cargos/hooks'
import { useMapaMembros, useMembros } from '../config/hooks'
import { useMapaConexoes } from '../conexoes/hooks'
import { PontoStatus, SeloStatus } from '../conexoes/status'
import { FichaLead } from '../ficha/FichaLead'
import { useMapaPermissoes } from '../permissoes/hooks'
import { acoesResponsavel, podeReceberConversa } from '../permissoes/acoes'
import { BlocoRecolhivel } from './BlocoRecolhivel'
import { useAssumir, useTransferir, type ConversaDetalhe } from './hooks-conversas'
import { useConversasDoLead } from './hooks-iniciar'
import { useAcessoConexao } from './hooks-lead'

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
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
        <FichaLead
          leadId={conversa.lead_id}
          blocosConversa={
            <>
              <BlocoRecolhivel titulo="Responsável">
                <SecaoResponsavel conversa={conversa} />
              </BlocoRecolhivel>
              <BlocoRecolhivel titulo="Número">
                <SecaoNumero conversa={conversa} />
              </BlocoRecolhivel>
            </>
          }
        />
      </div>
    </div>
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

