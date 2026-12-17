import { useState } from 'react'
import { Link } from 'react-router'
import { AlertTriangle, ArrowLeft, ChevronRight, X } from 'lucide-react'
import { AvatarMembro } from '@/components/avatar-membro'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { formatarTelefone } from '@/lib/formato'
import { useEuObrigatorio } from '../auth/sessao'
import { useMapaCargosConta } from '../cargos/hooks'
import { useMapaMembros, useMembros } from '../config/hooks'
import { useMapaConexoes } from '../conexoes/hooks'
import { PontoStatus, SeloStatus } from '../conexoes/status'
import { FichaLead } from '../ficha/FichaLead'
import { LinhaFicha } from '../ficha/partes'
import { ChipEtapa } from '../funil/ChipEtapa'
import { useEtapasVisuais } from '../funil/etapas-visuais'
import { useMapaPermissoes } from '../permissoes/hooks'
import { acoesResponsavel, podeReceberConversa } from '../permissoes/acoes'
import { DICA_REABRIR_ATENDENTE, trocaAtendente } from '../atendimento/situacao'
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
      <div className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
        <FichaLead
          leadId={conversa.lead_id}
          conversaId={conversa.id}
          atendimento={{
            antes: <LinhaAtendenteConversa conversa={conversa} />,
            depois: (
              <>
                <LinhaNumero conversa={conversa} />
                <LinhaEtapa etapaId={conversa.lead.etapa_id ?? null} />
              </>
            ),
          }}
        />
      </div>
    </div>
  )
}

/** "Atendente": responsável da conversa, com Assumir e Transferir (só aberta ou em espera). */
function LinhaAtendenteConversa({ conversa }: { conversa: ConversaDetalhe }) {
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
  // Finalizada ou arquivada: sem responsável e sem Assumir/Transferir (a API responde 409); quem reabre vira o atendente.
  const encerrada = !trocaAtendente(conversa.situacao)
  const nome = responsavel ? (responsavel.usuario_id === eu.usuarioId ? `${responsavel.nome} (você)` : responsavel.nome) : '—'

  return (
    <div className="flex flex-col">
      <LinhaFicha rotulo="Atendente">
        {encerrada ? (
          <span className="text-[13px] text-texto-3" title={DICA_REABRIR_ATENDENTE} data-testid="atendente-encerrada">
            —<span className="sr-only">. {DICA_REABRIR_ATENDENTE}</span>
          </span>
        ) : conversa.responsavel_id ? (
          <span className="flex min-w-0 items-center gap-2" title={nome}>
            <AvatarMembro membro={responsavel} className="size-6 text-[10px]" />
            <span className="truncate text-[13px] font-medium">{nome}</span>
          </span>
        ) : (
          <span className="inline-flex min-w-0 items-center gap-1.5 rounded-ui border border-aviso-borda bg-aviso-suave px-2 py-0.5 text-xs font-medium text-aviso-texto">
            <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">Sem responsável</span>
          </span>
        )}
      </LinhaFicha>
      {(podeAssumir || podeTransferir) && !transferindo ? (
        <div className="flex flex-wrap justify-end gap-1.5 pb-1">
          {podeAssumir ? (
            <Button tamanho="sm" carregando={assumir.isPending} onClick={() => assumir.mutate(conversa.id)}>
              Assumir
            </Button>
          ) : null}
          {podeTransferir ? (
            <Button variant="secundaria" tamanho="sm" onClick={() => setTransferindo(true)}>
              Transferir
            </Button>
          ) : null}
        </div>
      ) : null}
      {transferindo && !encerrada ? (
        <div className="flex gap-1.5 pb-1">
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
    </div>
  )
}

/** "Etapa": etapa do lead no funil, com a cor dela (só leitura; a etapa muda pelo negócio). */
function LinhaEtapa({ etapaId }: { etapaId: string | null }) {
  const etapa = useEtapasVisuais().get(etapaId ?? '')
  return (
    <LinhaFicha rotulo="Etapa">
      {etapa ? <ChipEtapa etapa={etapa} className="max-w-full" /> : <span className="text-[13px] text-texto-3">Sem etapa</span>}
    </LinhaFicha>
  )
}

/** "Número": conexão desta conversa (com status) e as outras conversas do lead por outros números. */
function LinhaNumero({ conversa }: { conversa: ConversaDetalhe }) {
  const conexoes = useMapaConexoes()
  const doLead = useConversasDoLead(conversa.lead_id)
  const atual = conexoes.get(conversa.conexao_id)
  const outras = (doLead.data ?? []).filter((c) => c.id !== conversa.id)
  const dica = atual ? [atual.nome, atual.numero ? formatarTelefone(atual.numero) : null].filter(Boolean).join(' · ') : undefined

  return (
    <div className="flex flex-col">
      <LinhaFicha rotulo="Número">
        <span className="flex min-w-0 items-center gap-1.5" title={dica}>
          {atual ? <PontoStatus status={atual.status} /> : null}
          <span className="flex min-w-0 flex-col items-end">
            <span className="max-w-full truncate text-[13px] font-medium">{atual?.nome ?? '—'}</span>
            {atual?.numero ? (
              <span className="max-w-full truncate text-xs tabular-nums text-texto-3">{formatarTelefone(atual.numero)}</span>
            ) : null}
          </span>
          {atual?.status === 'conectado' ? <span className="sr-only">Conectado</span> : null}
        </span>
      </LinhaFicha>
      {atual && atual.status !== 'conectado' ? (
        <div className="flex justify-end pb-1">
          <SeloStatus status={atual.status} />
        </div>
      ) : null}
      {outras.length > 0 ? (
        <div className="pb-1">
          <p className="mb-0.5 text-xs text-texto-3">Outras conversas</p>
          <ul className="-mx-2 flex flex-col">
            {outras.map((c) => {
              const cx = conexoes.get(c.conexao_id)
              return (
                <li key={c.id}>
                  <Link
                    to={`/mensagens/${c.id}`}
                    className="flex min-h-9 min-w-0 items-center gap-2 rounded-ui px-2 text-[13px] hover:bg-hover focus-visible:outline-2 focus-visible:outline-foco pointer-coarse:min-h-11"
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
    </div>
  )
}
