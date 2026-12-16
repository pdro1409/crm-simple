import type { ComponentProps } from 'react'
import { Check, Headset, UserRoundCheck } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { MenuItem, MenuLabel, MenuSeparator, MenuSub, MenuSubContent, MenuSubTrigger } from '@/components/ui/dropdown-menu'
import { useEuObrigatorio } from '../auth/sessao'
import { useMapaCargosConta } from '../cargos/hooks'
import { useMembros } from '../config/hooks'
import { useAcessoConexao } from '../mensagens/hooks-lead'
import { podeReceberConversa } from '../permissoes/acoes'
import { useAtendenteLead } from './hooks'
import { DICA_REABRIR_ATENDENTE } from './situacao'

type Props = {
  leadId: string
  nomeLead: string
  /** Conversa mais recente do lead que o usuário vê: o número dela e quem atende hoje. */
  conexaoId: string | null
  responsavelId: string | null
  /** Repassado ao conteúdo (o card do funil para o clique e o arrasto). */
  bloquear?: Pick<ComponentProps<'div'>, 'onClick' | 'onPointerDown' | 'onMouseDown' | 'onTouchStart'>
}

/**
 * "Atendente ▸" no menu do card do funil e da linha de Leads: "Assumir" e quem pode receber a conversa (mesma regra
 * do Transferir). Troca o responsável da conversa aberta ou em espera mais recente do lead
 * (`conversaParaAtendente`, a mesma escolha de `POST /api/leads/:id/atendente`). Com `bloqueado` (nenhuma aberta ou
 * em espera), vira um item desligado com "Reabra a conversa para trocar o atendente".
 */
export function SubmenuAtendente(props: Props & { bloqueado?: boolean }) {
  // Todas as conversas visíveis do lead finalizadas ou arquivadas: a API responde 409. Item desligado com a dica.
  if (props.bloqueado) {
    return (
      <MenuItem disabled title={DICA_REABRIR_ATENDENTE} className="h-auto min-h-8 py-1.5">
        <Headset />
        <span className="flex min-w-0 flex-col">
          <span>Atendente</span>
          <span className="text-xs text-texto-3">{DICA_REABRIR_ATENDENTE}</span>
        </span>
      </MenuItem>
    )
  }
  return (
    <MenuSub>
      <MenuSubTrigger>
        <Headset /> Atendente
      </MenuSubTrigger>
      <MenuSubContent {...props.bloquear} className="w-60">
        <CandidatosAtendente {...props} />
      </MenuSubContent>
    </MenuSub>
  )
}

function CandidatosAtendente({ leadId, nomeLead, conexaoId, responsavelId }: Props) {
  const eu = useEuObrigatorio()
  const membros = useMembros()
  const cargos = useMapaCargosConta()
  const acesso = useAcessoConexao(conexaoId ?? undefined)
  const trocar = useAtendenteLead()
  const carregando = membros.isPending || (Boolean(conexaoId) && acesso.isPending)
  const candidatos = (membros.data ?? []).filter((m) =>
    podeReceberConversa(cargos.get(m.cargo_id), (acesso.data ?? []).includes(m.usuario_id)),
  )
  const comigo = responsavelId === eu.usuarioId

  return (
    <>
      <MenuItem
        disabled={comigo || trocar.isPending}
        onSelect={() => trocar.mutate({ leadId, usuarioId: eu.usuarioId, nomeLead, nomeAtendente: 'você' })}
      >
        <UserRoundCheck /> {comigo ? 'Já está com você' : 'Assumir'}
      </MenuItem>
      <MenuSeparator />
      <MenuLabel className="text-xs font-medium text-texto-3">Atribuir a</MenuLabel>
      {carregando ? (
        <MenuItem disabled>Carregando…</MenuItem>
      ) : candidatos.length === 0 ? (
        <MenuItem disabled>Ninguém disponível</MenuItem>
      ) : (
        candidatos.map((m) => {
          const atual = m.usuario_id === responsavelId
          return (
            <MenuItem
              key={m.usuario_id}
              disabled={atual || trocar.isPending}
              onSelect={() => trocar.mutate({ leadId, usuarioId: m.usuario_id, nomeLead, nomeAtendente: m.nome })}
            >
              <Avatar nome={m.nome} semente={m.usuario_id} className="size-5 text-[9px]" />
              <span className="min-w-0 flex-1 truncate">{m.nome}</span>
              {atual ? <Check aria-label="Atendente atual" /> : null}
            </MenuItem>
          )
        })
      )}
    </>
  )
}
