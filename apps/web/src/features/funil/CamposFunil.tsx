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
import { Calendar, GripVertical, Hash, List, Plus, ToggleLeft, Trash2, Type, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { EstadoErro } from '@/components/estado'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { AvisoErro, Campo, Input, Textarea } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { mensagemDeErro } from '@/lib/api'
import { cn } from '@/lib/utils'
import {
  lerOpcoes,
  ROTULO_TIPO_CAMPO,
  TIPOS_CAMPO,
  useCamposFunil,
  useCriarCampo,
  useEditarCampo,
  useExcluirCampo,
  useReordenarCampos,
  type FunilCampo,
  type TipoCampo,
} from './hooks-campos'

const ICONE_TIPO: Record<TipoCampo, LucideIcon> = {
  texto: Type,
  numero: Hash,
  data: Calendar,
  lista: List,
  sim_nao: ToggleLeft,
}

function tipoDe(c: FunilCampo): TipoCampo {
  return (TIPOS_CAMPO as readonly string[]).includes(c.tipo) ? (c.tipo as TipoCampo) : 'texto'
}

/** Seção "Campos adicionais" do Editar funil (`funis.gerenciar`): criar, renomear, opções, reordenar, excluir. */
export function CamposFunil({ funilId }: { funilId: string }) {
  const campos = useCamposFunil(funilId)
  const reordenar = useReordenarCampos(funilId)
  const [excluindo, setExcluindo] = useState<FunilCampo | null>(null)
  const sensores = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const lista = campos.data ?? []

  function aoSoltar(e: DragEndEvent) {
    const { active, over } = e
    if (!over || active.id === over.id) return
    const ids = lista.map((c) => c.id)
    reordenar.mutate(arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))))
  }

  return (
    <section aria-labelledby="funil-campos">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 id="funil-campos" className="text-[13px] font-medium">
          Campos adicionais
        </h3>
        {campos.data ? <span className="text-xs tabular-nums text-texto-3">{lista.length}</span> : null}
      </div>

      {campos.isPending ? (
        <ul aria-busy="true" aria-label="Carregando campos" className="flex flex-col gap-1.5">
          {[0, 1].map((i) => (
            <li key={i}>
              <Skeleton className="h-11 w-full rounded-ui" />
            </li>
          ))}
        </ul>
      ) : campos.isError ? (
        <EstadoErro className="py-4" texto="Não foi possível carregar os campos." aoTentar={() => void campos.refetch()} />
      ) : lista.length === 0 ? (
        <p className="rounded-ui border border-dashed border-borda px-3 py-3 text-[13px] text-texto-2">
          Nenhum campo ainda. Os campos aparecem nos negócios deste funil.
        </p>
      ) : (
        <>
          <DndContext sensors={sensores} collisionDetection={closestCenter} onDragEnd={aoSoltar}>
            <SortableContext items={lista.map((c) => c.id)} strategy={verticalListSortingStrategy}>
              <ul className="flex flex-col gap-1.5">
                {lista.map((c) => (
                  <LinhaCampo key={c.id} campo={c} funilId={funilId} aoExcluir={() => setExcluindo(c)} />
                ))}
              </ul>
            </SortableContext>
          </DndContext>
          {lista.length > 1 ? <p className="mt-2 text-xs text-texto-3">Arraste para reordenar.</p> : null}
        </>
      )}

      {campos.isSuccess ? <NovoCampoForm funilId={funilId} /> : null}

      <ExcluirCampoDialog funilId={funilId} campo={excluindo} aoFechar={() => setExcluindo(null)} />
    </section>
  )
}

function LinhaCampo({ campo, funilId, aoExcluir }: { campo: FunilCampo; funilId: string; aoExcluir: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: campo.id })
  const editar = useEditarCampo(funilId)
  const [nome, setNome] = useState(campo.nome)
  const [editandoOpcoes, setEditandoOpcoes] = useState(false)
  const tipo = tipoDe(campo)
  const Icone = ICONE_TIPO[tipo]

  function salvarNome() {
    const limpo = nome.trim()
    if (!limpo) return setNome(campo.nome)
    if (limpo === campo.nome) return
    editar.mutate(
      { id: campo.id, nome: limpo },
      {
        onError: (e) => {
          setNome(campo.nome)
          toast.error(mensagemDeErro(e))
        },
      },
    )
  }

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn('relative rounded-ui border border-borda bg-superficie p-1.5', isDragging && 'z-10 shadow-flutuante')}
    >
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          aria-label={`Reordenar ${campo.nome}`}
          className="inline-flex size-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-ui text-texto-3 hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco active:cursor-grabbing pointer-coarse:size-11"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="size-4" />
        </button>
        <Input
          aria-label={`Nome do campo ${campo.nome}`}
          className="h-8 min-w-0 flex-1 basis-32"
          value={nome}
          maxLength={60}
          onChange={(e) => setNome(e.target.value)}
          onBlur={salvarNome}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') {
              e.preventDefault()
              setNome(campo.nome)
            }
          }}
        />
        <span
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-ui bg-hover px-2 text-xs text-texto-2"
          title="O tipo não muda depois de criado"
        >
          <Icone aria-hidden className="size-3.5" />
          {ROTULO_TIPO_CAMPO[tipo]}
        </span>
        {tipo === 'lista' ? (
          <Button
            variant="fantasma"
            tamanho="sm"
            aria-expanded={editandoOpcoes}
            aria-label={`Opções de ${campo.nome}`}
            onClick={() => setEditandoOpcoes((v) => !v)}
          >
            Opções <span className="tabular-nums text-texto-3">{campo.opcoes?.length ?? 0}</span>
          </Button>
        ) : null}
        <Button
          variant="fantasma"
          tamanho="icone-sm"
          aria-label={`Excluir campo ${campo.nome}`}
          onClick={aoExcluir}
          className="hover:text-perigo-texto"
        >
          <Trash2 />
        </Button>
      </div>
      {editandoOpcoes ? <EditorOpcoes campo={campo} funilId={funilId} aoFechar={() => setEditandoOpcoes(false)} /> : null}
    </li>
  )
}

function EditorOpcoes({ campo, funilId, aoFechar }: { campo: FunilCampo; funilId: string; aoFechar: () => void }) {
  const editar = useEditarCampo(funilId)
  const [texto, setTexto] = useState((campo.opcoes ?? []).join('\n'))
  const [erro, setErro] = useState<string | null>(null)
  const idCampo = `opcoes-${campo.id}`

  function salvar(e: FormEvent) {
    e.preventDefault()
    const lido = lerOpcoes(texto)
    if ('erro' in lido) return setErro(lido.erro)
    setErro(null)
    const atuais = campo.opcoes ?? []
    if (lido.opcoes.length === atuais.length && lido.opcoes.every((o, i) => o === atuais[i])) return aoFechar()
    editar.mutate(
      { id: campo.id, opcoes: lido.opcoes },
      {
        onSuccess: () => {
          toast.success('Opções salvas')
          aoFechar()
        },
        onError: (e) => setErro(mensagemDeErro(e)),
      },
    )
  }

  return (
    <form
      className="mt-2 flex flex-col gap-2 border-t border-borda px-1.5 pb-1 pt-2"
      aria-label={`Opções de ${campo.nome}`}
      onSubmit={salvar}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          aoFechar()
        }
      }}
    >
      <Campo rotulo="Opções (uma por linha)" htmlFor={idCampo} erro={erro} dica="Tirar uma opção não apaga o que já foi preenchido.">
        <Textarea
          id={idCampo}
          autoFocus
          rows={4}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) e.currentTarget.form?.requestSubmit()
          }}
        />
      </Campo>
      <div className="flex justify-end gap-2">
        <Button variant="secundaria" tamanho="sm" onClick={aoFechar} disabled={editar.isPending}>
          Cancelar
        </Button>
        <Button type="submit" tamanho="sm" carregando={editar.isPending}>
          Salvar opções
        </Button>
      </div>
    </form>
  )
}

function NovoCampoForm({ funilId }: { funilId: string }) {
  const criar = useCriarCampo(funilId)
  const [nome, setNome] = useState('')
  const [tipo, setTipo] = useState<TipoCampo>('texto')
  const [opcoes, setOpcoes] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const limpo = nome.trim()

  function adicionar(e: FormEvent) {
    e.preventDefault()
    if (!limpo) return
    let lista: string[] | undefined
    if (tipo === 'lista') {
      const lido = lerOpcoes(opcoes)
      if ('erro' in lido) return setErro(lido.erro)
      lista = lido.opcoes
    }
    setErro(null)
    criar.mutate(
      { nome: limpo, tipo, ...(lista ? { opcoes: lista } : {}) },
      {
        onSuccess: () => {
          toast.success('Campo criado')
          setNome('')
          setOpcoes('')
          setTipo('texto')
        },
        onError: (e) => setErro(mensagemDeErro(e)),
      },
    )
  }

  return (
    <form onSubmit={adicionar} aria-label="Novo campo" className="mt-3 flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Input
          aria-label="Nome do novo campo"
          placeholder="Novo campo"
          maxLength={60}
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          className="min-w-0 flex-1 basis-40"
        />
        <Select value={tipo} onValueChange={(v) => setTipo(v as TipoCampo)}>
          <SelectTrigger aria-label="Tipo do novo campo" className="w-32 shrink-0">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TIPOS_CAMPO.map((t) => {
              const Icone = ICONE_TIPO[t]
              return (
                <SelectItem key={t} value={t}>
                  <span className="inline-flex items-center gap-2">
                    <Icone aria-hidden className="size-3.5 text-texto-3" />
                    {ROTULO_TIPO_CAMPO[t]}
                  </span>
                </SelectItem>
              )
            })}
          </SelectContent>
        </Select>
        <Button type="submit" variant="secundaria" disabled={!limpo} carregando={criar.isPending}>
          <Plus /> Adicionar
        </Button>
      </div>
      {tipo === 'lista' ? (
        <Campo rotulo="Opções (uma por linha)" htmlFor={`novo-campo-opcoes-${funilId}`}>
          <Textarea
            id={`novo-campo-opcoes-${funilId}`}
            rows={3}
            placeholder={'Indicação\nSite\nInstagram'}
            value={opcoes}
            onChange={(e) => setOpcoes(e.target.value)}
          />
        </Campo>
      ) : null}
      {erro ? <AvisoErro texto={erro} /> : null}
      <p className="text-xs text-texto-3">O tipo não muda depois de criado.</p>
    </form>
  )
}

function ExcluirCampoDialog({ funilId, campo, aoFechar }: { funilId: string; campo: FunilCampo | null; aoFechar: () => void }) {
  const excluir = useExcluirCampo(funilId)
  const [erro, setErro] = useState<string | null>(null)
  return (
    <ConfirmarDialog
      aberto={Boolean(campo)}
      aoMudar={(v) => {
        if (!v) {
          setErro(null)
          aoFechar()
        }
      }}
      titulo={`Excluir o campo ${campo?.nome ?? ''}?`}
      descricao="Os valores preenchidos nos negócios serão apagados. Não dá para desfazer."
      rotuloConfirmar="Excluir campo"
      destrutivo
      carregando={excluir.isPending}
      aoConfirmar={() => {
        if (!campo) return
        setErro(null)
        excluir.mutate(campo.id, {
          onSuccess: () => {
            toast.success('Campo excluído')
            aoFechar()
          },
          onError: (e) => setErro(mensagemDeErro(e)),
        })
      }}
    >
      {erro ? <AvisoErro texto={erro} /> : null}
    </ConfirmarDialog>
  )
}
