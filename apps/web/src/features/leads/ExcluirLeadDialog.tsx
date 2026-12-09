import { toast } from 'sonner'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { Spinner } from '@/components/ui/spinner'
import { ApiError, mensagemDeErro } from '@/lib/api'
import { useExcluirLead, useExclusaoLead } from './hooks'

const rotuloConversas = (n: number | null) =>
  n === null ? null :
  n === 0 ? 'Sem conversas.' : n === 1 ? '1 conversa será apagada.' : `${n} conversas serão apagadas.`

/**
 * Confirmação de "Excluir lead" (Leads e Funil). `lead` null = fechado. Ao abrir, pergunta à API se a pessoa
 * pode excluir (precisa ver todas as conversas do lead) e quantas conversas vão junto.
 */
export function ExcluirLeadDialog({
  lead,
  aoFechar,
  aoExcluir,
}: {
  lead: { id: string; nome: string } | null
  aoFechar: () => void
  aoExcluir?: () => void
}) {
  const excluir = useExcluirLead()
  const avaliacao = useExclusaoLead(lead?.id ?? null)
  const dados = avaliacao.data

  return (
    <ConfirmarDialog
      aberto={Boolean(lead)}
      aoMudar={(v) => !v && !excluir.isPending && aoFechar()}
      titulo={`Excluir ${lead?.nome ?? ''}?`}
      descricao="Isso apaga o lead, as conversas e as mensagens. Não dá para desfazer."
      rotuloConfirmar="Excluir lead"
      destrutivo
      carregando={excluir.isPending}
      desabilitado={!dados?.podeExcluir}
      aoConfirmar={() =>
        lead &&
        excluir.mutate(lead.id, {
          onSuccess: () => {
            toast.success('Lead excluído', { description: lead.nome })
            aoExcluir?.()
            aoFechar()
          },
          onError: (e) => {
            toast.error(mensagemDeErro(e))
            // Conversas mudaram (ou ficaram ocultas) entre a checagem e o DELETE: confere de novo.
            if (e instanceof ApiError && ['lead_com_conversas_ocultas', 'lead_conversas_mudaram'].includes(e.codigo)) {
              void avaliacao.refetch()
            }
          },
        })
      }
    >
      {avaliacao.isPending ? (
        <p className="flex items-center gap-2 text-[13px] text-texto-3">
          <Spinner /> Verificando…
        </p>
      ) : avaliacao.isError ? (
        <p role="alert" className="text-[13px] text-perigo-texto">
          {mensagemDeErro(avaliacao.error)}
        </p>
      ) : dados && !dados.podeExcluir ? (
        <p role="alert" className="rounded-ui border border-perigo-borda bg-perigo-suave px-3 py-2 text-[13px] text-perigo-texto">
          {dados.motivo ?? 'Você não pode excluir este lead.'}
        </p>
      ) : dados ? (
        <p className="text-[13px] font-medium text-texto">{rotuloConversas(dados.conversas)}</p>
      ) : null}
    </ConfirmarDialog>
  )
}
