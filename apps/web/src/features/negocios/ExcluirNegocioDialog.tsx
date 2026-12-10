import { toast } from 'sonner'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { mensagemDeErro } from '@/lib/api'
import { useExcluirNegocio } from './hooks'

/** Confirmação de "Excluir negócio" (card do Funil e painel). `negocio` null = fechado. Exige `negocios.excluir`. */
export function ExcluirNegocioDialog({
  negocio,
  aoFechar,
  aoExcluir,
}: {
  negocio: { id: string; titulo: string } | null
  aoFechar: () => void
  aoExcluir?: () => void
}) {
  const excluir = useExcluirNegocio()
  return (
    <ConfirmarDialog
      aberto={Boolean(negocio)}
      aoMudar={(v) => !v && !excluir.isPending && aoFechar()}
      titulo={`Excluir ${negocio?.titulo ?? 'negócio'}?`}
      descricao="Apaga o negócio, os arquivos e o histórico dele. Não dá para desfazer."
      rotuloConfirmar="Excluir negócio"
      destrutivo
      carregando={excluir.isPending}
      aoConfirmar={() =>
        negocio &&
        excluir.mutate(negocio.id, {
          onSuccess: () => {
            toast.success('Negócio excluído', { description: negocio.titulo })
            aoExcluir?.()
            aoFechar()
          },
          onError: (e) => toast.error(mensagemDeErro(e)),
        })
      }
    />
  )
}
