import { useMemo, useState, type ReactNode } from 'react'
import { useDndMonitor, useDroppable, type DragEndEvent } from '@dnd-kit/core'
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronsLeft,
  Filter,
  FolderInput,
  FolderPlus,
  GripVertical,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { ExcluirGrupoDialog, GrupoDialog } from './DialogsFunil'
import { abaElegivel, idAba } from './destinos'
import {
  useEditarFunil,
  useReordenarFunis,
  useReordenarGruposFunil,
  type FunilComEtapas,
  type GrupoFunil,
} from './hooks-funis'
import type { CardNegocio } from './hooks-quadro'
import { CHAVE_RECOLHIDOS, idPipeline, lerRecolhidos, secoesPipelines, TIPO_PIPELINE, type SecaoPipelines } from './pipelines'

export function BarraPipelines({
  funis,
  grupos,
  ativoId,
  contagens,
  arrastando,
  gerencia,
  aoEscolher,
  aoAdicionar,
  aoRecolher,
  espacoFechar,
  className,
}: {
  funis: FunilComEtapas[]
  grupos: GrupoFunil[]
  ativoId: string | null
  contagens?: Record<string, number>
  /** Card sendo arrastado no quadro: os funis elegíveis viram alvo de soltar. */
  arrastando: CardNegocio | null
  /** `funis.gerenciar`: adicionar, reordenar e mexer em grupos. */
  gerencia: boolean
  aoEscolher: (id: string) => void
  aoAdicionar: () => void
  /** Botão ← de recolher (só na barra lateral). */
  aoRecolher?: () => void
  /** No sheet do celular: espaço à direita do título para o X de fechar. */
  espacoFechar?: boolean
  className?: string
}) {
  const [busca, setBusca] = useState('')
  const [recolhidos, setRecolhidos] = useState<Set<string>>(lerRecolhidos)
  const [grupoEditando, setGrupoEditando] = useState<GrupoFunil | null | 'novo'>(null)
  const [grupoExcluindo, setGrupoExcluindo] = useState<GrupoFunil | null>(null)
  /** Funil que vai para o grupo criado agora pelo "Mover para grupo → Novo grupo". */
  const [moverParaNovo, setMoverParaNovo] = useState<string | null>(null)
  const reordenar = useReordenarFunis()
  const reordenarGrupos = useReordenarGruposFunil()
  const editar = useEditarFunil()

  const secoes = useMemo(() => secoesPipelines(funis, grupos, busca), [funis, grupos, busca])
  const buscando = Boolean(busca.trim())
  const ordenavel = gerencia && !buscando

  function alternar(id: string) {
    setRecolhidos((atual) => {
      const novo = new Set(atual)
      if (novo.has(id)) novo.delete(id)
      else novo.add(id)
      try {
        localStorage.setItem(CHAVE_RECOLHIDOS, JSON.stringify([...novo]))
      } catch {
        // Sem localStorage (modo privado): só não lembra.
      }
      return novo
    })
  }

  /** Troca o funil de lugar com o vizinho da mesma seção (−1 sobe, +1 desce). */
  function moverNaSecao(secao: SecaoPipelines, funilId: string, lado: -1 | 1) {
    const i = secao.funis.findIndex((f) => f.id === funilId)
    const vizinho = secao.funis[i + lado]
    if (!vizinho) return
    const ids = funis.map((f) => f.id)
    reordenar.mutate(arrayMove(ids, ids.indexOf(funilId), ids.indexOf(vizinho.id)))
  }

  function moverGrupo(grupoId: string, lado: -1 | 1) {
    const ids = grupos.map((g) => g.id)
    const i = ids.indexOf(grupoId)
    if (i < 0 || !ids[i + lado]) return
    reordenarGrupos.mutate(arrayMove(ids, i, i + lado))
  }

  // Arrastar pelo ⠿ (no mesmo DndContext do quadro; a colisão só deixa soltar na mesma seção).
  useDndMonitor({
    onDragEnd(e: DragEndEvent) {
      if (e.active.data.current?.tipo !== TIPO_PIPELINE || !e.over || e.active.id === e.over.id) return
      const ids = funis.map((f) => f.id)
      const de = ids.indexOf(String(e.active.id).slice('pipeline:'.length))
      const para = ids.indexOf(String(e.over.id).slice('pipeline:'.length))
      if (de < 0 || para < 0) return
      reordenar.mutate(arrayMove(ids, de, para))
    },
  })

  return (
    <nav aria-label="Pipelines" className={cn('flex min-h-0 flex-col bg-superficie', className)}>
      <div className={cn('flex shrink-0 items-center gap-1 px-4 pb-2 pt-4', espacoFechar && 'pr-14')}>
        <h2 className="min-w-0 flex-1 truncate text-base font-bold uppercase tracking-wide">Pipelines</h2>
        {gerencia ? (
          <Menu>
            <MenuTrigger asChild>
              <Button variant="fantasma" tamanho="icone-sm" aria-label="Opções dos pipelines">
                <MoreHorizontal />
              </Button>
            </MenuTrigger>
            <MenuContent>
              <MenuItem onSelect={() => setGrupoEditando('novo')}>
                <FolderPlus /> Novo grupo
              </MenuItem>
            </MenuContent>
          </Menu>
        ) : null}
        {aoRecolher ? (
          <Button variant="fantasma" tamanho="icone-sm" aria-label="Recolher pipelines" title="Recolher" onClick={aoRecolher}>
            <ChevronsLeft />
          </Button>
        ) : null}
      </div>

      <div className="flex shrink-0 flex-col gap-2 px-4 pb-3">
        <div className="relative">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-texto-3" />
          <Input
            type="search"
            aria-label="Buscar pipeline"
            placeholder="Buscar pipeline"
            value={busca}
            maxLength={60}
            onChange={(e) => setBusca(e.target.value)}
            className="h-8 pl-9 text-[13px] pointer-coarse:h-11"
          />
        </div>
        {gerencia ? (
          <Button tamanho="sm" onClick={aoAdicionar} className="w-full">
            <Plus /> Adicionar pipeline
          </Button>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {secoes.length === 0 ? (
          <p className="px-2 py-6 text-center text-[13px] text-texto-3">
            {buscando ? 'Nenhum pipeline encontrado' : 'Nenhum pipeline'}
          </p>
        ) : (
          secoes.map((secao, iSecao) => {
            const temGrupos = grupos.length > 0
            // Arrastando um card, todo grupo abre (funis viram alvo de soltar) sem mexer no que foi gravado.
            const aberto = buscando || Boolean(arrastando) || !recolhidos.has(secao.id)
            const lista = (
              <SortableContext items={secao.funis.map((f) => idPipeline(f.id))} strategy={verticalListSortingStrategy}>
                <ul className="flex flex-col gap-0.5" id={`secao-${secao.id}`}>
                  {secao.funis.map((f, i) => (
                    <ItemPipeline
                      key={f.id}
                      funil={f}
                      secaoId={secao.id}
                      ativo={f.id === ativoId}
                      total={contagens?.[f.id]}
                      arrastando={arrastando}
                      ordenavel={ordenavel}
                      gerencia={gerencia}
                      aoEscolher={aoEscolher}
                      menu={
                        <>
                          <MenuItem disabled={buscando || i === 0} onSelect={() => moverNaSecao(secao, f.id, -1)}>
                            <ArrowUp /> Subir
                          </MenuItem>
                          <MenuItem
                            disabled={buscando || i === secao.funis.length - 1}
                            onSelect={() => moverNaSecao(secao, f.id, 1)}
                          >
                            <ArrowDown /> Descer
                          </MenuItem>
                          <MenuSeparator />
                          <MenuSub>
                            <MenuSubTrigger>
                              <FolderInput /> Mover para grupo
                            </MenuSubTrigger>
                            <MenuSubContent>
                              {grupos.map((g) => (
                                <MenuItem
                                  key={g.id}
                                  disabled={f.grupo_id === g.id}
                                  onSelect={() => editar.mutate({ id: f.id, grupoId: g.id })}
                                >
                                  <span className="truncate">{g.nome}</span>
                                </MenuItem>
                              ))}
                              <MenuItem disabled={!f.grupo_id} onSelect={() => editar.mutate({ id: f.id, grupoId: null })}>
                                Sem grupo
                              </MenuItem>
                              <MenuSeparator />
                              <MenuItem
                                onSelect={() => {
                                  setMoverParaNovo(f.id)
                                  setGrupoEditando('novo')
                                }}
                              >
                                <FolderPlus /> Novo grupo
                              </MenuItem>
                            </MenuSubContent>
                          </MenuSub>
                        </>
                      }
                    />
                  ))}
                </ul>
              </SortableContext>
            )
            if (!temGrupos) return <div key={secao.id}>{lista}</div>
            const nome = secao.grupo?.nome ?? 'Sem grupo'
            const iGrupo = secao.grupo ? grupos.findIndex((g) => g.id === secao.grupo?.id) : -1
            return (
              <section key={secao.id} aria-label={nome} className={cn(iSecao > 0 && 'mt-2')}>
                <div className="group/grupo flex items-center gap-0.5">
                  <button
                    type="button"
                    aria-expanded={aberto}
                    aria-controls={`secao-${secao.id}`}
                    onClick={() => alternar(secao.id)}
                    disabled={buscando}
                    className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-ui px-2 text-left text-xs font-semibold uppercase tracking-wide text-texto-2 hover:bg-hover disabled:hover:bg-transparent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco pointer-coarse:h-11"
                  >
                    <ChevronDown className={cn('size-4 shrink-0 transition-transform', !aberto && '-rotate-90')} aria-hidden />
                    <span className="truncate" title={nome}>
                      {nome}
                    </span>
                    <span className="ml-auto shrink-0 text-[11px] font-medium tabular-nums text-texto-3">{secao.funis.length}</span>
                  </button>
                  {gerencia && secao.grupo ? (
                    <Menu>
                      <MenuTrigger asChild>
                        <Button
                          variant="fantasma"
                          tamanho="icone-sm"
                          aria-label={`Opções do grupo ${nome}`}
                          className="opacity-0 group-hover/grupo:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100"
                        >
                          <MoreHorizontal />
                        </Button>
                      </MenuTrigger>
                      <MenuContent>
                        <MenuItem onSelect={() => setGrupoEditando(secao.grupo)}>
                          <Pencil /> Renomear
                        </MenuItem>
                        <MenuItem disabled={iGrupo <= 0} onSelect={() => secao.grupo && moverGrupo(secao.grupo.id, -1)}>
                          <ArrowUp /> Subir grupo
                        </MenuItem>
                        <MenuItem
                          disabled={iGrupo < 0 || iGrupo === grupos.length - 1}
                          onSelect={() => secao.grupo && moverGrupo(secao.grupo.id, 1)}
                        >
                          <ArrowDown /> Descer grupo
                        </MenuItem>
                        <MenuItem onSelect={() => setGrupoEditando('novo')}>
                          <FolderPlus /> Novo grupo
                        </MenuItem>
                        <MenuSeparator />
                        <MenuItem destrutivo onSelect={() => setGrupoExcluindo(secao.grupo)}>
                          <Trash2 /> Excluir grupo
                        </MenuItem>
                      </MenuContent>
                    </Menu>
                  ) : null}
                </div>
                {aberto ? (
                  secao.funis.length > 0 ? (
                    lista
                  ) : (
                    <p className="px-8 py-1.5 text-xs text-texto-3">Nenhum funil</p>
                  )
                ) : null}
              </section>
            )
          })
        )}
      </div>

      {gerencia ? (
        <>
          <GrupoDialog
            grupo={grupoEditando === 'novo' ? null : grupoEditando}
            aberto={grupoEditando !== null}
            aoMudar={(v) => {
              if (!v) {
                setGrupoEditando(null)
                setMoverParaNovo(null)
              }
            }}
            aoSalvo={(g) => {
              if (moverParaNovo) editar.mutate({ id: moverParaNovo, grupoId: g.id })
              setMoverParaNovo(null)
            }}
          />
          <ExcluirGrupoDialog grupo={grupoExcluindo} aoFechar={() => setGrupoExcluindo(null)} />
        </>
      ) : null}
    </nav>
  )
}

function ItemPipeline({
  funil,
  secaoId,
  ativo,
  total,
  arrastando,
  ordenavel,
  gerencia,
  aoEscolher,
  menu,
}: {
  funil: FunilComEtapas
  secaoId: string
  ativo: boolean
  total: number | undefined
  arrastando: CardNegocio | null
  ordenavel: boolean
  gerencia: boolean
  aoEscolher: (id: string) => void
  menu: ReactNode
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: idPipeline(funil.id),
    disabled: !ordenavel,
    data: { tipo: TIPO_PIPELINE, secao: secaoId },
  })
  const elegivel = Boolean(arrastando && abaElegivel(funil, arrastando))
  const { setNodeRef: refAlvo, isOver } = useDroppable({ id: idAba(funil.id), disabled: !elegivel })

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn('group/item relative', isDragging && 'z-10 opacity-60')}
    >
      <div
        ref={refAlvo}
        data-alvo={elegivel ? (isOver ? 'sobre' : 'elegivel') : undefined}
        className={cn(
          'flex items-center rounded-ui transition-colors',
          ativo ? 'bg-primaria-suave text-primaria-texto' : 'text-texto-2 hover:bg-hover hover:text-texto',
          elegivel && 'outline-2 -outline-offset-2 outline-dashed outline-primaria-traco',
          elegivel && isOver && 'bg-primaria-suave ring-2 ring-primaria-traco ring-inset outline-none',
        )}
      >
        {ordenavel ? (
          <button
            type="button"
            aria-label={`Reordenar ${funil.nome}`}
            title="Arraste para reordenar"
            className="inline-flex h-9 w-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-ui text-texto-3 opacity-0 group-hover/item:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-foco active:cursor-grabbing pointer-coarse:h-11 pointer-coarse:w-11 pointer-coarse:opacity-100"
            {...attributes}
            {...listeners}
          >
            <GripVertical className="size-4" aria-hidden />
          </button>
        ) : (
          <span className="w-2 shrink-0" />
        )}
        <button
          type="button"
          aria-current={ativo ? 'page' : undefined}
          title={funil.nome}
          onClick={() => aoEscolher(funil.id)}
          className={cn(
            'flex h-9 min-w-0 flex-1 items-center gap-2 rounded-ui pr-2 text-left text-[13px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco pointer-coarse:h-11',
            ativo ? 'font-semibold' : 'font-medium',
          )}
        >
          <Filter className={cn('size-4 shrink-0', ativo ? 'text-primaria-traco' : 'text-texto-3')} aria-hidden />
          <span className="min-w-0 flex-1 truncate">{funil.nome}</span>
          {total !== undefined ? (
            <span
              className="shrink-0 text-[11px] tabular-nums text-texto-3"
              aria-label={`${total} ${total === 1 ? 'negócio' : 'negócios'}`}
            >
              {total}
            </span>
          ) : null}
        </button>
        {gerencia ? (
          <Menu>
            <MenuTrigger asChild>
              <Button
                variant="fantasma"
                tamanho="icone-sm"
                aria-label={`Opções de ${funil.nome}`}
                className="mr-0.5 size-8 opacity-0 group-hover/item:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:size-11 pointer-coarse:opacity-100"
              >
                <MoreHorizontal />
              </Button>
            </MenuTrigger>
            <MenuContent className="w-52">{menu}</MenuContent>
          </Menu>
        ) : null}
      </div>
    </li>
  )
}
