import { useState, type FormEvent } from 'react'
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { AvisoErro, Campo, Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { mensagemDeErro } from '@/lib/api'
import type { Etapa, EtapaTipo } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import {
  contarLeadsNaEtapa,
  useCriarEtapa,
  useCriarFunil,
  useEditarEtapa,
  useExcluirEtapa,
  useExcluirFunil,
  useRenomearFunil,
  useReordenarEtapas,
  type FunilComEtapas,
} from './hooks-funis'
import { corDaEtapa, corTransparente } from './cores-etapa'
import { COR_TIPO, ROTULO_TIPO } from './etapa-tipo'

function PontoTipo({ tipo }: { tipo: EtapaTipo }) {
  return <span aria-hidden className={cn('size-2 shrink-0 rounded-full', COR_TIPO[tipo])} />
}

/** Painel lateral (direita) de edição do funil. Só admin. */
export function EditarFunilPainel({
  funil,
  aberto,
  aoMudar,
  aoExcluido,
}: {
  funil: FunilComEtapas | null
  aberto: boolean
  aoMudar: (v: boolean) => void
  aoExcluido?: () => void
}) {
  return (
    <Sheet open={aberto && Boolean(funil)} onOpenChange={aoMudar}>
      {funil ? (
        <SheetContent side="right" className="w-full gap-0 sm:max-w-[440px]">
          <SheetHeader className="border-b border-borda px-5 py-4 pr-14">
            <SheetTitle className="text-base">Editar funil</SheetTitle>
            <SheetDescription className="text-[13px] text-texto-2">Nome, etapas e ordem das colunas.</SheetDescription>
          </SheetHeader>
          <EditorFunil
            key={funil.id}
            funil={funil}
            aoExcluido={() => {
              aoMudar(false)
              aoExcluido?.()
            }}
          />
        </SheetContent>
      ) : null}
    </Sheet>
  )
}

/** Nome mantido: usado também em Configurações. */
export const EditarFunilDialog = EditarFunilPainel

function EditorFunil({ funil, aoExcluido }: { funil: FunilComEtapas; aoExcluido: () => void }) {
  const [nome, setNome] = useState(funil.nome)
  const renomear = useRenomearFunil()
  const reordenar = useReordenarEtapas()
  const criarEtapa = useCriarEtapa()
  const excluirFunil = useExcluirFunil()
  const [novaEtapa, setNovaEtapa] = useState('')
  const [confirmarExclusao, setConfirmarExclusao] = useState(false)
  const [erroExclusao, setErroExclusao] = useState<string | null>(null)
  const sensores = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  function salvarNome() {
    const limpo = nome.trim()
    if (!limpo) return setNome(funil.nome)
    if (limpo !== funil.nome) renomear.mutate({ id: funil.id, nome: limpo }, { onSuccess: () => toast.success('Funil renomeado') })
  }

  function aoSoltar(e: DragEndEvent) {
    const { active, over } = e
    if (!over || active.id === over.id) return
    const ids = funil.etapas.map((x) => x.id)
    const nova = arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id)))
    reordenar.mutate({ funilId: funil.id, etapaIds: nova })
  }

  function adicionar(e: FormEvent) {
    e.preventDefault()
    const limpo = novaEtapa.trim()
    if (!limpo) return
    criarEtapa.mutate({ funilId: funil.id, nome: limpo, tipo: 'normal' }, { onSuccess: () => setNovaEtapa('') })
  }

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-5 py-5">
        <Campo rotulo="Nome do funil" htmlFor="funil-nome">
          <Input
            id="funil-nome"
            value={nome}
            maxLength={80}
            onChange={(e) => setNome(e.target.value)}
            onBlur={salvarNome}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </Campo>

        <section aria-labelledby="funil-etapas">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <h3 id="funil-etapas" className="text-[13px] font-medium">
              Etapas
            </h3>
            <span className="text-xs tabular-nums text-texto-3">{funil.etapas.length}</span>
          </div>
          <DndContext sensors={sensores} collisionDetection={closestCenter} onDragEnd={aoSoltar}>
            <SortableContext items={funil.etapas.map((e) => e.id)} strategy={verticalListSortingStrategy}>
              <ul className="flex flex-col gap-1.5">
                {funil.etapas.map((e, i) => (
                  <LinhaEtapa
                    key={e.id}
                    etapa={e}
                    cor={corDaEtapa(e.tipo, i)}
                    outras={funil.etapas.filter((x) => x.id !== e.id)}
                    unica={funil.etapas.length === 1}
                  />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
          <p className="mt-2 text-xs text-texto-3">Arraste para reordenar. A cor da coluna segue a posição; Ganho fica verde e Perdido, vermelho. A primeira etapa recebe os leads novos e precisa ser Normal.</p>
          <form onSubmit={adicionar} className="mt-3 flex gap-2">
            <Input
              aria-label="Nome da nova etapa"
              placeholder="Nova etapa"
              maxLength={60}
              value={novaEtapa}
              onChange={(e) => setNovaEtapa(e.target.value)}
            />
            <Button type="submit" variant="secundaria" disabled={!novaEtapa.trim()} carregando={criarEtapa.isPending}>
              <Plus /> Adicionar
            </Button>
          </form>
        </section>
      </div>

      <div className="flex shrink-0 flex-col gap-1 border-t border-borda px-5 py-4">
        <div>
          <Button
            variant="perigo-fantasma"
            onClick={() => {
              setErroExclusao(null)
              setConfirmarExclusao(true)
            }}
          >
            <Trash2 /> Excluir funil
          </Button>
        </div>
        <p className="text-xs text-texto-3">Só funil sem leads e que não é entrada de uma conexão.</p>
      </div>

      <ConfirmarDialog
        aberto={confirmarExclusao}
        aoMudar={setConfirmarExclusao}
        titulo={`Excluir ${funil.nome}?`}
        descricao="As etapas serão removidas. Não dá para desfazer."
        rotuloConfirmar="Excluir funil"
        destrutivo
        carregando={excluirFunil.isPending}
        aoConfirmar={() => {
          setErroExclusao(null)
          excluirFunil.mutate(funil.id, {
            onSuccess: () => {
              setConfirmarExclusao(false)
              toast.success('Funil excluído')
              aoExcluido()
            },
            onError: (e) => setErroExclusao(mensagemDeErro(e)),
          })
        }}
      >
        {erroExclusao ? <AvisoErro texto={erroExclusao} /> : null}
      </ConfirmarDialog>
    </>
  )
}

function LinhaEtapa({ etapa, cor, outras, unica }: { etapa: Etapa; cor: string; outras: Etapa[]; unica: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: etapa.id })
  const editar = useEditarEtapa()
  const excluir = useExcluirEtapa()
  const [nome, setNome] = useState(etapa.nome)
  const [exclusao, setExclusao] = useState<{ leads: number } | null>(null)
  const [destino, setDestino] = useState<string>('')
  const [verificando, setVerificando] = useState(false)

  function salvarNome() {
    const limpo = nome.trim()
    if (!limpo) return setNome(etapa.nome)
    if (limpo !== etapa.nome) editar.mutate({ id: etapa.id, nome: limpo })
  }

  async function pedirExclusao() {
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

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        // Estreito (celular): tipo e lixeira descem para uma segunda linha, à direita, e o nome fica inteiro.
        'relative flex flex-wrap items-center justify-end gap-2 rounded-ui border border-borda bg-superficie p-1.5',
        isDragging && 'z-10 shadow-flutuante',
      )}
    >
      <button
        type="button"
        aria-label={`Reordenar ${etapa.nome}`}
        className="inline-flex size-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-ui text-texto-3 hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco active:cursor-grabbing pointer-coarse:size-11"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="size-4" />
      </button>
      <span
        aria-hidden
        title="Cor da coluna no quadro"
        className="size-2.5 shrink-0 rounded-full"
        style={{ backgroundColor: cor, boxShadow: `0 0 0 3px ${corTransparente(cor, 13)}` }}
      />
      <Input
        aria-label={`Nome da etapa ${etapa.nome}`}
        className="h-8 min-w-0 flex-1 basis-32"
        value={nome}
        maxLength={60}
        onChange={(e) => setNome(e.target.value)}
        onBlur={salvarNome}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      <Select value={etapa.tipo} onValueChange={(v) => editar.mutate({ id: etapa.id, tipo: v as EtapaTipo })}>
        <SelectTrigger aria-label={`Tipo da etapa ${etapa.nome}`} className="h-8 w-32 shrink-0">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(Object.keys(ROTULO_TIPO) as EtapaTipo[]).map((t) => (
            <SelectItem key={t} value={t}>
              <span className="inline-flex items-center gap-2">
                <PontoTipo tipo={t} />
                {ROTULO_TIPO[t]}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        variant="fantasma"
        tamanho="icone-sm"
        aria-label={`Excluir etapa ${etapa.nome}`}
        disabled={unica}
        carregando={verificando}
        onClick={() => void pedirExclusao()}
        className="hover:text-perigo-texto"
      >
        <Trash2 />
      </Button>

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
    </li>
  )
}

export function NovoFunilDialog({
  aberto,
  aoMudar,
  aoCriado,
}: {
  aberto: boolean
  aoMudar: (v: boolean) => void
  aoCriado?: (id: string | null) => void
}) {
  return (
    <Dialog open={aberto} onOpenChange={aoMudar}>
      {aberto ? <NovoFunilForm aoMudar={aoMudar} aoCriado={aoCriado} /> : null}
    </Dialog>
  )
}

function NovoFunilForm({ aoMudar, aoCriado }: { aoMudar: (v: boolean) => void; aoCriado?: (id: string | null) => void }) {
  const [nome, setNome] = useState('')
  const criar = useCriarFunil()
  return (
    <DialogContent titulo="Novo funil" largura="sm" descricao="Começa com Novo, Em atendimento, Ganho e Perdido.">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (!nome.trim()) return
          criar.mutate(nome.trim(), {
            onSuccess: (r) => {
              toast.success('Funil criado')
              aoMudar(false)
              aoCriado?.(r?.id ?? r?.funil?.id ?? null)
            },
          })
        }}
      >
        <Campo rotulo="Nome" htmlFor="novo-funil">
          <Input id="novo-funil" autoFocus required maxLength={80} value={nome} onChange={(e) => setNome(e.target.value)} />
        </Campo>
        <div className="flex justify-end gap-2">
          <Button variant="secundaria" onClick={() => aoMudar(false)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={!nome.trim()} carregando={criar.isPending}>
            Criar
          </Button>
        </div>
      </form>
    </DialogContent>
  )
}
