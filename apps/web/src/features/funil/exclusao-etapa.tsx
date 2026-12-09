import { useState } from 'react'
import { toast } from 'sonner'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { mensagemDeErro } from '@/lib/api'
import type { Etapa } from '@/lib/tipos'
import { contarLeadsNaEtapa, useExcluirEtapa } from './hooks-funis'

/**
 * Excluir etapa com escolha de destino: conta os leads da etapa e, se houver, pede para onde movê-los.
 * Usado no painel "Editar funil" e no menu ⋯ da coluna do quadro.
 */
export function useExclusaoEtapa(etapa: Etapa, outras: Etapa[]) {
  const excluir = useExcluirEtapa()
  const [exclusao, setExclusao] = useState<{ leads: number } | null>(null)
  const [destino, setDestino] = useState<string>('')
  const [verificando, setVerificando] = useState(false)

  async function pedirAsync() {
    setVerificando(true)
    try {
      const leads = await contarLeadsNaEtapa(etapa.id)
      setDestino(outras[0]?.id ?? '')
      setExclusao({ leads })
    } catch (e) {
      toast.error(mensagemDeErro(e))
    } finally {
      setVerificando(false)
    }
  }

  const dialogo = (
    <ConfirmarDialog
      aberto={Boolean(exclusao)}
      aoMudar={(v) => !v && setExclusao(null)}
      titulo={`Excluir ${etapa.nome}?`}
      descricao={
        exclusao && exclusao.leads > 0
          ? `${exclusao.leads} ${exclusao.leads === 1 ? 'lead está' : 'leads estão'} nessa etapa. Escolha para onde movê-los.`
          : 'Essa ação não pode ser desfeita.'
      }
      rotuloConfirmar="Excluir"
      destrutivo
      carregando={excluir.isPending}
      desabilitado={Boolean(exclusao?.leads) && !destino}
      aoConfirmar={() =>
        excluir.mutate(
          { id: etapa.id, moverPara: exclusao && exclusao.leads > 0 ? destino : undefined },
          { onSettled: () => setExclusao(null), onSuccess: () => toast.success('Etapa excluída') },
        )
      }
    >
      {exclusao && exclusao.leads > 0 ? (
        <Select value={destino} onValueChange={setDestino}>
          <SelectTrigger aria-label="Mover leads para">
            <SelectValue placeholder="Mover para…" />
          </SelectTrigger>
          <SelectContent>
            {outras.map((o) => (
              <SelectItem key={o.id} value={o.id}>
                {o.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
    </ConfirmarDialog>
  )

  return { pedir: () => void pedirAsync(), verificando, dialogo }
}
