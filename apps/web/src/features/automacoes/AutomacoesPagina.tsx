import { useCallback, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  Ellipsis,
  Folder,
  FolderInput,
  FolderPlus,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
  Workflow,
} from 'lucide-react'
import { Cabecalho, EstadoErro, EstadoVazio } from '@/components/estado'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogRodape } from '@/components/ui/dialog'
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
import { Campo, Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError, mensagemDeErro } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePode } from '../auth/sessao'
import { formatarNumero } from '../leads/filtros'
import {
  useAutomacoes,
  useAutomacoesTempoReal,
  useCriarGrupo,
  useDuplicarAutomacao,
  useExcluirAutomacao,
  useExcluirGrupo,
  useExportarAutomacoes,
  useGruposAutomacao,
  useMoverParaGrupo,
  usePausarAtivar,
  useReferencias,
  useRenomearGrupo,
} from './hooks'
import { contarNoGrupo, textoExcluirGrupo, FILTROS_STATUS, lerRecolhidos, montarSecoes, salvarRecolhidos, type FiltroStatus, type SecaoLista } from './lista'
import { ImportarDialog } from './ImportarDialog'
import { NovaAutomacaoDialog } from './NovaAutomacaoDialog'
import { BadgeNaoPublicadas, BadgeRevisao, BadgeStatus, TextoTruncado } from './partes'
import { textoGatilho, type Referencias } from './resumo'
import { dataHoraCurta, instanteDepois, temAlteracoesNaoPublicadas } from './status'
import type { AutomacaoLista, GrupoAutomacao } from './tipos'

type Acoes = {
  grupos: GrupoAutomacao[]
  aoExcluir: (a: AutomacaoLista) => void
  aoNovoGrupoPara: (a: AutomacaoLista) => void
  aoExportar: (lista: AutomacaoLista[]) => void
  selecionadas: ReadonlySet<string>
  aoSelecionar: (id: string, marcada: boolean) => void
}

export function AutomacoesPagina() {
  // `automacoes.ver` (a rota já exige) lê todos os fluxos, rascunhos e versões; `automacoes.editar` libera as ações.
  const completo = usePode('automacoes.ver')
  const editar = usePode('automacoes.editar')
  const lista = useAutomacoes(completo)
  const grupos = useGruposAutomacao()
  const refs = useReferencias()
  useAutomacoesTempoReal()

  const [busca, setBusca] = useState('')
  const [status, setStatus] = useState<FiltroStatus>('todos')
  const [recolhidos, setRecolhidos] = useState<Set<string>>(() => lerRecolhidos())
  const [criando, setCriando] = useState(false)
  const [importando, setImportando] = useState(false)
  const [selecionadas, setSelecionadas] = useState<Set<string>>(() => new Set())
  const exportar = useExportarAutomacoes()
  const [excluindo, setExcluindo] = useState<AutomacaoLista | null>(null)
  const [renomeando, setRenomeando] = useState<GrupoAutomacao | null>(null)
  const [excluindoGrupo, setExcluindoGrupo] = useState<GrupoAutomacao | null>(null)
  const [novoGrupoPara, setNovoGrupoPara] = useState<AutomacaoLista | null>(null)
  const excluir = useExcluirAutomacao()
  const excluirGrupo = useExcluirGrupo()

  const todas = useMemo(() => lista.data ?? [], [lista.data])
  const listaGrupos = useMemo(() => grupos.data ?? [], [grupos.data])
  const filtrando = Boolean(busca.trim()) || status !== 'todos'
  const secoes = useMemo(
    () => montarSecoes({ automacoes: todas, grupos: listaGrupos, busca, status, completo }),
    [todas, listaGrupos, busca, status, completo],
  )
  const visiveis = secoes.reduce((s, x) => s + x.itens.length, 0)
  const total = completo ? todas.length : todas.filter((a) => a.status === 'ativa').length

  const alternar = useCallback((chave: string) => {
    setRecolhidos((atual) => {
      const novo = new Set(atual)
      if (novo.has(chave)) novo.delete(chave)
      else novo.add(chave)
      salvarRecolhidos(novo)
      return novo
    })
  }, [])

  const limpar = () => {
    setBusca('')
    setStatus('todos')
  }

  // Seleção para exportar: só das automações que ainda existem na lista.
  const marcadas = todas.filter((a) => selecionadas.has(a.id))
  const aoSelecionar = useCallback((id: string, marcada: boolean) => {
    setSelecionadas((atual) => {
      const nova = new Set(atual)
      if (marcada) nova.add(id)
      else nova.delete(id)
      return nova
    })
  }, [])
  const aoExportar = useCallback(
    (lista: AutomacaoLista[]) =>
      exportar.mutate(
        { ids: lista.map((a) => a.id), nomes: lista.map((a) => a.nome) },
        { onSuccess: () => toast.success(lista.length === 1 ? 'Automação exportada' : `${lista.length} automações exportadas`) },
      ),
    [exportar],
  )
  const acoes: Acoes = {
    grupos: listaGrupos,
    aoExcluir: setExcluindo,
    aoNovoGrupoPara: setNovoGrupoPara,
    aoExportar,
    selecionadas,
    aoSelecionar,
  }
  const carregando = lista.isPending || grupos.isPending
  const erro = lista.isError || grupos.isError
  // Sem `automacoes.ver` só se enxergam as ativas, então "vazio" é não ter nenhuma ativa.
  const vazio =
    !carregando && !erro && (completo ? todas.length === 0 && listaGrupos.length === 0 : !todas.some((a) => a.status === 'ativa'))

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Cabecalho
        titulo="Automações"
        descricao={
          lista.data ? (
            <span className="tabular-nums">
              {formatarNumero(total)} {total === 1 ? 'automação' : 'automações'}
              {completo ? '' : ' ativas'}
            </span>
          ) : undefined
        }
      >
        {editar ? (
          <>
            <Button tamanho="sm" variant="secundaria" onClick={() => setImportando(true)}>
              <Upload /> Importar
            </Button>
            <Button tamanho="sm" onClick={() => setCriando(true)}>
              <Plus /> Nova automação
            </Button>
          </>
        ) : null}
      </Cabecalho>

      {!vazio && !erro ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-borda bg-superficie px-3 py-2.5 lg:px-5">
          <div className="relative w-[260px] max-w-full">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-texto-3" />
            <Input
              type="search"
              aria-label="Buscar automação pelo nome"
              placeholder="Buscar pelo nome"
              value={busca}
              maxLength={60}
              onChange={(e) => setBusca(e.target.value)}
              className="h-8 pl-9 text-[13px]"
            />
          </div>
          {completo ? (
            <Select value={status} onValueChange={(v) => setStatus(v as FiltroStatus)}>
              <SelectTrigger
                aria-label="Status"
                className={cn(
                  'h-8 w-auto min-w-0 gap-1.5 px-2.5 text-[13px]',
                  status !== 'todos' && 'border-primaria/40 bg-primaria-suave text-primaria-texto',
                )}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FILTROS_STATUS.map((f) => (
                  <SelectItem key={f.valor} value={f.valor}>
                    {f.rotulo}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          {marcadas.length > 0 ? (
            <div className="ml-auto flex items-center gap-2" role="group" aria-label="Automações selecionadas">
              <span className="text-xs tabular-nums text-texto-2" aria-live="polite">
                {marcadas.length} {marcadas.length === 1 ? 'selecionada' : 'selecionadas'}
              </span>
              <Button tamanho="sm" variant="secundaria" carregando={exportar.isPending} onClick={() => aoExportar(marcadas)}>
                <Download /> Exportar
              </Button>
              <Button tamanho="sm" variant="fantasma" onClick={() => setSelecionadas(new Set())}>
                Limpar seleção
              </Button>
            </div>
          ) : null}
          {filtrando ? (
            <p className={cn('flex items-center gap-1.5 text-xs text-texto-2', marcadas.length === 0 && 'ml-auto')} aria-live="polite">
              <span className="tabular-nums">
                {formatarNumero(visiveis)} de {formatarNumero(total)}
              </span>
              <span aria-hidden>·</span>
              <button
                type="button"
                onClick={limpar}
                className="rounded-[4px] font-medium text-primaria-texto hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
              >
                Limpar
              </button>
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto bg-fundo">
        <div className="flex w-full flex-col gap-3 px-3 py-4 lg:px-5">
          {carregando ? (
            <ListaEsqueleto />
          ) : erro ? (
            <EstadoErro
              texto="Não foi possível carregar as automações."
              aoTentar={() => {
                void lista.refetch()
                void grupos.refetch()
              }}
            />
          ) : vazio ? (
            completo ? (
              <EstadoVazio
                icone={<Workflow />}
                titulo="Nenhuma automação ainda"
                texto="Fluxos que enviam mensagens, movem leads e distribuem conversas sozinhos."
                acao={
                  editar ? (
                    <div className="flex gap-2">
                      <Button variant="secundaria" onClick={() => setImportando(true)}>
                        <Upload /> Importar
                      </Button>
                      <Button onClick={() => setCriando(true)}>
                        <Plus /> Nova automação
                      </Button>
                    </div>
                  ) : undefined
                }
              />
            ) : (
              <EstadoVazio icone={<Workflow />} titulo="Nenhuma automação ativa" texto="Quando o admin ativar um fluxo, ele aparece aqui." />
            )
          ) : secoes.length === 0 ? (
            <EstadoVazio
              icone={<Search />}
              titulo="Nenhuma automação encontrada"
              acao={
                <Button variant="secundaria" onClick={limpar}>
                  Limpar filtros
                </Button>
              }
            />
          ) : (
            secoes.map((s) => (
              <SecaoGrupo
                key={s.chave}
                secao={s}
                recolhida={recolhidos.has(s.chave) && !filtrando}
                aoAlternar={() => alternar(s.chave)}
                completo={completo}
                editar={editar}
                refs={refs}
                acoes={acoes}
                aoRenomear={setRenomeando}
                aoExcluirGrupo={setExcluindoGrupo}
              />
            ))
          )}
        </div>
      </div>

      {editar ? (
        <>
          <NovaAutomacaoDialog aberto={criando} aoMudar={setCriando} grupos={listaGrupos} />
          <ImportarDialog aberto={importando} aoMudar={setImportando} />
          <ConfirmarDialog
            aberto={Boolean(excluindo)}
            aoMudar={(v) => !v && setExcluindo(null)}
            titulo={`Excluir ${excluindo?.nome ?? ''}?`}
            descricao={
              excluindo?.status === 'pausada'
                ? 'As execuções em andamento serão canceladas. Essa ação não pode ser desfeita.'
                : 'Essa ação não pode ser desfeita.'
            }
            rotuloConfirmar="Excluir"
            destrutivo
            carregando={excluir.isPending}
            aoConfirmar={() =>
              excluindo &&
              excluir.mutate(excluindo.id, {
                onSuccess: () => toast.success('Automação excluída'),
                onSettled: () => setExcluindo(null),
              })
            }
          />
          <ConfirmarDialog
            aberto={Boolean(excluindoGrupo)}
            aoMudar={(v) => !v && setExcluindoGrupo(null)}
            titulo={`Excluir o grupo ${excluindoGrupo?.nome ?? ''}?`}
            descricao={textoExcluirGrupo(excluindoGrupo ? contarNoGrupo(todas, excluindoGrupo.id) : 0)}
            rotuloConfirmar="Excluir grupo"
            destrutivo
            carregando={excluirGrupo.isPending}
            aoConfirmar={() =>
              excluindoGrupo &&
              excluirGrupo.mutate(excluindoGrupo.id, {
                onSuccess: () => toast.success('Grupo excluído'),
                onSettled: () => setExcluindoGrupo(null),
              })
            }
          />
          <GrupoDialog
            aberto={Boolean(renomeando)}
            aoMudar={(v) => !v && setRenomeando(null)}
            grupo={renomeando}
            grupos={listaGrupos}
          />
          <GrupoDialog
            aberto={Boolean(novoGrupoPara)}
            aoMudar={(v) => !v && setNovoGrupoPara(null)}
            grupo={null}
            grupos={listaGrupos}
            moverAutomacao={novoGrupoPara}
          />
        </>
      ) : null}
    </div>
  )
}

function SecaoGrupo({
  secao,
  recolhida,
  aoAlternar,
  completo,
  editar,
  refs,
  acoes,
  aoRenomear,
  aoExcluirGrupo,
}: {
  secao: SecaoLista
  recolhida: boolean
  aoAlternar: () => void
  completo: boolean
  editar: boolean
  refs: Referencias
  acoes: Acoes
  aoRenomear: (g: GrupoAutomacao) => void
  aoExcluirGrupo: (g: GrupoAutomacao) => void
}) {
  const idCorpo = `grupo-${secao.chave}`
  const grupo = secao.grupo
  return (
    <section
      aria-label={secao.nome}
      className="overflow-hidden rounded-cartao border border-borda bg-superficie shadow-ui"
    >
      <div className={cn('flex h-11 items-center gap-1 pr-4', !recolhida && 'border-b border-borda')}>
        <button
          type="button"
          onClick={aoAlternar}
          aria-expanded={!recolhida}
          aria-controls={idCorpo}
          className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-t-cartao pl-3 pr-2 text-left hover:bg-superficie-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco"
        >
          <ChevronDown
            aria-hidden
            className={cn('size-4 shrink-0 text-texto-3 transition-transform', recolhida && '-rotate-90')}
          />
          <Folder aria-hidden className={cn('size-4 shrink-0', grupo ? 'text-texto-2' : 'text-texto-3')} />
          <TextoTruncado texto={secao.nome} className={cn('text-[13px] font-semibold', !grupo && 'text-texto-2')} />
          <span className="shrink-0 rounded-full bg-hover px-1.5 text-xs font-medium tabular-nums leading-5 text-texto-2">
            {secao.itens.length}
          </span>
        </button>
        {editar && grupo ? (
          <Menu>
            <MenuTrigger asChild>
              <Button variant="fantasma" tamanho="icone-sm" aria-label={`Ações do grupo ${grupo.nome}`}>
                <Ellipsis />
              </Button>
            </MenuTrigger>
            <MenuContent>
              <MenuItem onSelect={() => aoRenomear(grupo)}>
                <Pencil /> Renomear
              </MenuItem>
              <MenuItem destrutivo onSelect={() => aoExcluirGrupo(grupo)}>
                <Trash2 /> Excluir grupo
              </MenuItem>
            </MenuContent>
          </Menu>
        ) : null}
      </div>
      {recolhida ? null : (
        <div id={idCorpo}>
          {secao.itens.length === 0 ? (
            <p className="px-4 py-4 text-[13px] text-texto-3">Nenhuma automação neste grupo</p>
          ) : (
            <ul className="divide-y divide-borda">
              {secao.itens.map((a) => (
                <LinhaAutomacao key={a.id} automacao={a} completo={completo} editar={editar} refs={refs} acoes={acoes} />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

function editadaEm(a: AutomacaoLista): string {
  const r = a.rascunho?.atualizado_em
  return r && instanteDepois(r, a.atualizado_em) ? r : a.atualizado_em
}

function LinhaAutomacao({
  automacao: a,
  completo,
  editar,
  refs,
  acoes,
}: {
  automacao: AutomacaoLista
  completo: boolean
  editar: boolean
  refs: Referencias
  acoes: Acoes
}) {
  const gatilho = useMemo(() => {
    if (!a.rascunho) return null
    const nos = (a.rascunho.grafo as { nos?: { tipo?: string; config?: Record<string, unknown> }[] } | null)?.nos
    const config = nos?.find((n) => n.tipo === 'gatilho')?.config ?? { tipo: a.rascunho.gatilho_tipo }
    return textoGatilho(config, refs)
  }, [a.rascunho, refs])
  const naoPublicadas = temAlteracoesNaoPublicadas(a.versao_publicada_id, a.rascunho?.atualizado_em, a.versao?.publicado_em)

  return (
    <li className="relative flex min-h-14 items-center gap-3 px-4 py-2 hover:bg-superficie-2 max-sm:flex-wrap">
      {editar && completo ? (
        <Checkbox
          checked={acoes.selecionadas.has(a.id)}
          onCheckedChange={(v) => acoes.aoSelecionar(a.id, v === true)}
          aria-label={`Selecionar ${a.nome}`}
          className="relative z-10"
        />
      ) : null}
      <div className="min-w-0 flex-1">
        {editar ? (
          <Link
            to={`/automacoes/${a.id}`}
            className="block min-w-0 rounded-[4px] text-[13.5px] font-medium leading-5 text-texto after:absolute after:inset-0 after:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
          >
            <TextoTruncado texto={a.nome} className="relative z-[1] w-fit max-w-full" />
          </Link>
        ) : (
          <TextoTruncado texto={a.nome} className="text-[13.5px] font-medium leading-5" />
        )}
        {gatilho ? <TextoTruncado texto={gatilho} className="relative z-[1] w-fit max-w-full text-xs leading-4 text-texto-3" /> : null}
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
        {a.precisa_revisao && completo ? <BadgeRevisao /> : null}
        {naoPublicadas ? <BadgeNaoPublicadas /> : null}
        <BadgeStatus status={a.status} />
      </div>
      {completo ? (
        <>
          <span className="hidden w-[128px] shrink-0 whitespace-nowrap text-right text-xs tabular-nums text-texto-3 md:block">
            editada {dataHoraCurta(editadaEm(a))}
          </span>
          {editar ? <MenuAutomacao automacao={a} acoes={acoes} /> : null}
        </>
      ) : null}
    </li>
  )
}

function MenuAutomacao({ automacao: a, acoes }: { automacao: AutomacaoLista; acoes: Acoes }) {
  const navigate = useNavigate()
  const duplicar = useDuplicarAutomacao()
  const mover = useMoverParaGrupo()
  const pausarAtivar = usePausarAtivar()
  const publicada = Boolean(a.versao_publicada_id)

  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="fantasma" tamanho="icone-sm" aria-label={`Ações de ${a.nome}`} className="relative z-10">
          <Ellipsis />
        </Button>
      </MenuTrigger>
      <MenuContent className="w-56">
        <MenuItem
          onSelect={() =>
            duplicar.mutate(a.id, {
              onSuccess: ({ id }) =>
                toast.success('Cópia criada', { action: { label: 'Abrir', onClick: () => navigate(`/automacoes/${id}`) } }),
            })
          }
        >
          <Copy /> Duplicar
        </MenuItem>
        <MenuItem onSelect={() => acoes.aoExportar([a])}>
          <Download /> Exportar
        </MenuItem>
        <MenuSub>
          <MenuSubTrigger>
            <FolderInput /> Mover para grupo
          </MenuSubTrigger>
          <MenuSubContent className="w-56">
            {[{ id: null as string | null, nome: 'Sem grupo' }, ...acoes.grupos].map((g) => {
              const atual = (a.grupo_id ?? null) === g.id
              return (
                <MenuItem
                  key={g.id ?? 'sem'}
                  disabled={atual}
                  onSelect={() =>
                    mover.mutate(
                      { id: a.id, grupoId: g.id },
                      { onSuccess: () => toast.success(g.id ? `Movida para ${g.nome}` : 'Movida para Sem grupo') },
                    )
                  }
                >
                  <span className="min-w-0 flex-1 truncate">{g.nome}</span>
                  {atual ? <Check className="text-primaria-traco" aria-label="grupo atual" /> : null}
                </MenuItem>
              )
            })}
            <MenuSeparator />
            <MenuItem onSelect={() => acoes.aoNovoGrupoPara(a)}>
              <FolderPlus /> Novo grupo…
            </MenuItem>
          </MenuSubContent>
        </MenuSub>
        {a.status === 'ativa' ? (
          <MenuItem
            onSelect={() =>
              pausarAtivar.mutate({ id: a.id, acao: 'pausar' }, { onSuccess: () => toast.success('Automação pausada') })
            }
          >
            <Pause /> Pausar
          </MenuItem>
        ) : (
          <MenuItem
            disabled={!publicada}
            onSelect={() =>
              pausarAtivar.mutate({ id: a.id, acao: 'ativar' }, { onSuccess: () => toast.success('Automação ativada') })
            }
          >
            <Play />
            <span className="flex flex-col">
              Ativar
              {!publicada ? <span className="text-xs text-texto-3">Publique no editor antes</span> : null}
            </span>
          </MenuItem>
        )}
        <MenuSeparator />
        <MenuItem destrutivo disabled={a.status === 'ativa'} onSelect={() => acoes.aoExcluir(a)} className="h-auto min-h-8 py-1">
          <Trash2 />
          <span className="flex flex-col">
            Excluir
            {a.status === 'ativa' ? <span className="text-xs text-texto-3">Pause antes de excluir</span> : null}
          </span>
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

/** Renomear um grupo, ou criar um e mover a automação para ele ("Novo grupo…" do menu). */
function GrupoDialog({
  aberto,
  aoMudar,
  grupo,
  grupos,
  moverAutomacao,
}: {
  aberto: boolean
  aoMudar: (v: boolean) => void
  grupo: GrupoAutomacao | null
  grupos: GrupoAutomacao[]
  moverAutomacao?: AutomacaoLista | null
}) {
  return (
    <Dialog open={aberto} onOpenChange={aoMudar}>
      {aberto ? (
        <DialogContent titulo={grupo ? 'Renomear grupo' : 'Novo grupo'} largura="sm">
          <FormGrupo grupo={grupo} grupos={grupos} moverAutomacao={moverAutomacao ?? null} aoFechar={() => aoMudar(false)} />
        </DialogContent>
      ) : null}
    </Dialog>
  )
}

function FormGrupo({
  grupo,
  grupos,
  moverAutomacao,
  aoFechar,
}: {
  grupo: GrupoAutomacao | null
  grupos: GrupoAutomacao[]
  moverAutomacao: AutomacaoLista | null
  aoFechar: () => void
}) {
  const [nome, setNome] = useState(grupo?.nome ?? '')
  const [erro, setErro] = useState<string | null>(null)
  const renomear = useRenomearGrupo()
  const criar = useCriarGrupo()
  const mover = useMoverParaGrupo()
  const ocupado = renomear.isPending || criar.isPending || mover.isPending

  const aoErro = (e: unknown) =>
    setErro(e instanceof ApiError && e.codigo === 'grupo_duplicado' ? 'Já existe um grupo com esse nome' : mensagemDeErro(e))

  function enviar(e: FormEvent) {
    e.preventDefault()
    const limpo = nome.trim()
    if (!limpo) return setErro('Dê um nome ao grupo')
    const repetido = grupos.some(
      (g) => g.id !== grupo?.id && g.nome.trim().toLocaleLowerCase('pt-BR') === limpo.toLocaleLowerCase('pt-BR'),
    )
    if (repetido) return setErro('Já existe um grupo com esse nome')
    if (grupo) {
      if (limpo === grupo.nome) return aoFechar()
      renomear.mutate(
        { id: grupo.id, nome: limpo },
        {
          onSuccess: () => {
            toast.success('Grupo renomeado')
            aoFechar()
          },
          onError: aoErro,
        },
      )
      return
    }
    criar.mutate(limpo, {
      onSuccess: (g) => {
        if (!moverAutomacao) return aoFechar()
        mover.mutate(
          { id: moverAutomacao.id, grupoId: g.id },
          { onSuccess: () => toast.success(`Movida para ${g.nome}`), onSettled: aoFechar },
        )
      },
      onError: aoErro,
    })
  }

  return (
    <form onSubmit={enviar} noValidate>
      <Campo rotulo="Nome do grupo" htmlFor="grupo-nome" erro={erro}>
        <Input
          id="grupo-nome"
          autoFocus
          maxLength={60}
          value={nome}
          aria-invalid={Boolean(erro) || undefined}
          aria-describedby={erro ? 'grupo-nome-erro' : undefined}
          onChange={(e) => {
            setNome(e.target.value)
            setErro(null)
          }}
        />
      </Campo>
      <DialogRodape>
        <Button variant="secundaria" onClick={aoFechar} disabled={ocupado}>
          Cancelar
        </Button>
        <Button type="submit" carregando={ocupado}>
          {grupo ? 'Salvar' : moverAutomacao ? 'Criar e mover' : 'Criar'}
        </Button>
      </DialogRodape>
    </form>
  )
}

function ListaEsqueleto() {
  return (
    <div aria-busy="true" aria-label="Carregando automações" className="flex flex-col gap-3">
      {[0, 1].map((s) => (
        <div key={s} className="overflow-hidden rounded-cartao border border-borda bg-superficie shadow-ui">
          <div className="flex h-11 items-center gap-2 border-b border-borda px-3">
            <Skeleton className="size-4 rounded-[4px]" />
            <Skeleton className="h-4 w-36" />
          </div>
          <ul className="divide-y divide-borda">
            {[0, 1, 2, 3].map((i) => (
              <li key={i} className="flex min-h-14 items-center gap-3 px-4 py-2">
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <Skeleton className="h-4 w-[min(320px,60%)]" />
                  <Skeleton className="h-3 w-[min(220px,40%)]" />
                </div>
                <Skeleton className="h-5 w-16 rounded-full" />
                <Skeleton className="hidden h-3 w-24 md:block" />
                <Skeleton className="size-8" />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}
