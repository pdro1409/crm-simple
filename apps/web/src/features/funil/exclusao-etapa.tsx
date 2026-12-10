import { useState } from 'react'
import { toast } from 'sonner'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { mensagemDeErro } from '@/lib/api'
import type { Etapa } from '@/lib/tipos'
import { contarNegociosNaEtapa, useExcluirEtapa } from './hooks-funis'

/**
 * Excluir etapa com escolha de destino: conta os negócios da etapa e, se houver, pede para onde movê-los.
 * Usado no painel "Editar funil" e no menu ⋯ da coluna do quadro.
 */
export function useExclusaoEtapa(etapa: Etapa, outras: Etapa[]) {
  const excluir = useExcluirEtapa()
  const [exclusao, setExclusao] = useState<{ negocios: number } | null>(null)
  const [destino, setDestino] = useState<string>('')
  const [verificando, setVerificando] = useState(false)

  async function pedirAsync() {
    setVerificando(true)
    try {
      const negocios = await contarNegociosNaEtapa(etapa.id)
      setDestino(outras[0]?.id ?? '')
      setExclusao({ negocios })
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
        exclusao && exclusao.negocios > 0
          ? `${exclusao.negocios} ${exclusao.negocios === 1 ? 'negócio está' : 'negócios estão'} nessa etapa. Escolha para onde movê-los.`
          : 'Essa ação não pode ser desfeita.'
      }
      rotuloConfirmar="Excluir"
      destrutivo
      carregando={excluir.isPending}
      desabilitado={Boolean(exclusao?.negocios) && !destino}
      aoConfirmar={() =>
        excluir.mutate(
          { id: etapa.id, moverPara: exclusao && exclusao.negocios > 0 ? destino : undefined },
          { onSettled: () => setExclusao(null), onSuccess: () => toast.success('Etapa excluída') },
        )
      }
    >
      {exclusao && exclusao.negocios > 0 ? (
        <Select value={destino} onValueChange={setDestino}>
          <SelectTrigger aria-label="Mover negócios para">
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
