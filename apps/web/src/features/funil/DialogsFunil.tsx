import { useState } from 'react'
import { toast } from 'sonner'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { AvisoErro, Campo, Input } from '@/components/ui/input'
import { mensagemDeErro } from '@/lib/api'
import {
  useCriarGrupoFunil,
  useDuplicarFunil,
  useExcluirFunil,
  useExcluirGrupoFunil,
  useRenomearGrupoFunil,
  type FunilComEtapas,
  type GrupoFunil,
} from './hooks-funis'

/** Confirmação de excluir funil. O 409 (funil com negócios ou entrada de conexão) aparece dentro dela. */
export function ExcluirFunilDialog({
  funil,
  aberto,
  aoMudar,
  aoExcluido,
}: {
  funil: Pick<FunilComEtapas, 'id' | 'nome'> | null
  aberto: boolean
  aoMudar: (v: boolean) => void
  aoExcluido?: () => void
}) {
  const excluir = useExcluirFunil()
  const [erro, setErro] = useState<string | null>(null)
  return (
    <ConfirmarDialog
      aberto={aberto && Boolean(funil)}
      aoMudar={(v) => {
        if (!v) setErro(null)
        aoMudar(v)
      }}
      titulo={`Excluir ${funil?.nome ?? 'funil'}?`}
      descricao="As etapas serão removidas. Não dá para desfazer."
      rotuloConfirmar="Excluir funil"
      destrutivo
      carregando={excluir.isPending}
      aoConfirmar={() => {
        if (!funil) return
        setErro(null)
        excluir.mutate(funil.id, {
          onSuccess: () => {
            aoMudar(false)
            toast.success('Funil excluído')
            aoExcluido?.()
          },
          onError: (e) => setErro(mensagemDeErro(e)),
        })
      }}
    >
      {erro ? <AvisoErro texto={erro} /> : null}
    </ConfirmarDialog>
  )
}

/** Pede o nome da cópia (padrão "<nome> (cópia)") e duplica o funil com as etapas, sem negócios. */
export function DuplicarFunilDialog({
  funil,
  aberto,
  aoMudar,
  aoDuplicado,
}: {
  funil: Pick<FunilComEtapas, 'id' | 'nome'> | null
  aberto: boolean
  aoMudar: (v: boolean) => void
  aoDuplicado?: (id: string) => void
}) {
  return (
    <Dialog open={aberto && Boolean(funil)} onOpenChange={aoMudar}>
      {aberto && funil ? <FormDuplicar key={funil.id} funil={funil} aoMudar={aoMudar} aoDuplicado={aoDuplicado} /> : null}
    </Dialog>
  )
}

function FormDuplicar({
  funil,
  aoMudar,
  aoDuplicado,
}: {
  funil: Pick<FunilComEtapas, 'id' | 'nome'>
  aoMudar: (v: boolean) => void
  aoDuplicado?: (id: string) => void
}) {
  const [nome, setNome] = useState(`${funil.nome} (cópia)`.slice(0, 80))
  const duplicar = useDuplicarFunil()
  return (
    <DialogContent titulo="Duplicar funil" largura="sm" descricao="Copia as etapas e as cores. Os negócios ficam no original.">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          const limpo = nome.trim()
          if (!limpo) return
          duplicar.mutate(
            { id: funil.id, nome: limpo },
            {
              onSuccess: (novo) => {
                toast.success('Funil duplicado')
                aoMudar(false)
                if (novo?.id) aoDuplicado?.(novo.id)
              },
            },
          )
        }}
      >
        <Campo rotulo="Nome" htmlFor="duplicar-funil">
          <Input id="duplicar-funil" autoFocus required maxLength={80} value={nome} onChange={(e) => setNome(e.target.value)} />
        </Campo>
        <div className="flex justify-end gap-2">
          <Button variant="secundaria" onClick={() => aoMudar(false)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!nome.trim()} carregando={duplicar.isPending}>
            Duplicar
          </Button>
        </div>
      </form>
    </DialogContent>
  )
}

/** Criar grupo (sem `grupo`) ou renomear. Nome repetido (409) aparece no campo. */
export function GrupoDialog({
  grupo,
  aberto,
  aoMudar,
  aoSalvo,
}: {
  grupo?: GrupoFunil | null
  aberto: boolean
  aoMudar: (v: boolean) => void
  aoSalvo?: (grupo: GrupoFunil) => void
}) {
  return (
    <Dialog open={aberto} onOpenChange={aoMudar}>
      {aberto ? <FormGrupo key={grupo?.id ?? 'novo'} grupo={grupo ?? null} aoMudar={aoMudar} aoSalvo={aoSalvo} /> : null}
    </Dialog>
  )
}

function FormGrupo({
  grupo,
  aoMudar,
  aoSalvo,
}: {
  grupo: GrupoFunil | null
  aoMudar: (v: boolean) => void
  aoSalvo?: (grupo: GrupoFunil) => void
}) {
  const [nome, setNome] = useState(grupo?.nome ?? '')
  const [erro, setErro] = useState<string | null>(null)
  const criar = useCriarGrupoFunil()
  const renomear = useRenomearGrupoFunil()
  const salvando = criar.isPending || renomear.isPending
  const opcoes = {
    onSuccess: (g: GrupoFunil) => {
      toast.success(grupo ? 'Grupo renomeado' : 'Grupo criado')
      aoMudar(false)
      aoSalvo?.(g)
    },
    onError: (e: unknown) => setErro(mensagemDeErro(e)),
  }
  return (
    <DialogContent titulo={grupo ? 'Renomear grupo' : 'Novo grupo'} largura="sm">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          const limpo = nome.trim()
          if (!limpo) return
          setErro(null)
          if (grupo) renomear.mutate({ id: grupo.id, nome: limpo }, opcoes)
          else criar.mutate(limpo, opcoes)
        }}
      >
        <Campo rotulo="Nome do grupo" htmlFor="grupo-funil" erro={erro}>
          <Input
            id="grupo-funil"
            autoFocus
            required
            maxLength={60}
            value={nome}
            aria-invalid={Boolean(erro) || undefined}
            onChange={(e) => {
              setNome(e.target.value)
              setErro(null)
            }}
          />
        </Campo>
        <div className="flex justify-end gap-2">
          <Button variant="secundaria" onClick={() => aoMudar(false)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!nome.trim()} carregando={salvando}>
            {grupo ? 'Salvar' : 'Criar'}
          </Button>
        </div>
      </form>
    </DialogContent>
  )
}

export function ExcluirGrupoDialog({
  grupo,
  aoFechar,
}: {
  grupo: GrupoFunil | null
  aoFechar: () => void
}) {
  const excluir = useExcluirGrupoFunil()
  return (
    <ConfirmarDialog
      aberto={Boolean(grupo)}
      aoMudar={(v) => !v && aoFechar()}
      titulo={`Excluir o grupo ${grupo?.nome ?? ''}?`}
      descricao="Os funis do grupo vão para Sem grupo. Nenhum funil é excluído."
      rotuloConfirmar="Excluir grupo"
      destrutivo
      carregando={excluir.isPending}
      aoConfirmar={() => {
        if (!grupo) return
        excluir.mutate(grupo.id, {
          onSuccess: () => {
            toast.success('Grupo excluído')
            aoFechar()
          },
        })
      }}
    />
  )
}
