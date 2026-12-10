import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import {
  closestCenter,
  DndContext,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { useIsFetching, useQueryClient } from '@tanstack/react-query'
import { ChevronsRight, KanbanSquare, Plus } from 'lucide-react'
import { EstadoErro, EstadoVazio } from '@/components/estado'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { useMidiaQuery } from '@/lib/midia-query'
import type { Etapa } from '@/lib/tipos'
import { useAlcance, useEu, usePode } from '../auth/sessao'
import { useMapaMembros, useMembros } from '../config/hooks'
import { useConexoes } from '../conexoes/hooks'
import { ExcluirNegocioDialog } from '../negocios/ExcluirNegocioDialog'
import { useNegocioNaUrl } from '../negocios/hooks'
import { NovoNegocioDialog } from '../negocios/NovoNegocioDialog'
import { PainelNegocioDaUrl } from '../negocios/PainelNegocio'
import { acoesResponsavel } from '../permissoes/acoes'
import { useMapaPermissoes } from '../permissoes/hooks'
import { useMapaTags, useTags } from '../tags/hooks'
import { BarraPipelines } from './BarraPipelines'
import { CabecalhoFunil, CabecalhoVazio } from './CabecalhoFunil'
import { CardFlutuante, type AcoesCard, type DadosArrasto } from './CardFunil'
import { corDaEtapa } from './cores-etapa'
import { etapaDoTipo, resolverDestino, TIPO_COLUNA } from './destinos'
import { DuplicarFunilDialog, ExcluirFunilDialog } from './DialogsFunil'
import { EditarFunilDialog, NovoFunilDialog } from './EditarFunil'
import {
  chipsAtivos,
  etapasDaSituacao,
  contarFiltros,
  filtrosDaUrl,
  ordemDaUrl,
  SEM_FILTROS,
  temFiltro,
  urlComFiltros,
  urlComOrdem,
  urlComVisao,
  visaoDaUrl,
  type ChaveFiltro,
  type FiltrosQuadro,
  type OrdemQuadro,
  type VisaoFunil,
} from './filtros-funil'
import { GraficoFunil } from './GraficoFunil'
import { useFunisDoAlcance, useFunisTempoReal, useGruposFunil, type FunilComEtapas } from './hooks-funis'
import {
  estadoDoQuadro,
  PREFIXO_COLUNAS,
  PREFIXO_CONTAGENS,
  PREFIXO_SOMAS,
  useContagensFunis,
  useMoverCard,
  useQuadroTempoReal,
  type CardNegocio,
} from './hooks-quadro'
import { LinhaChips } from './LinhaChips'
import { PainelFiltros } from './PainelFiltros'
import { TIPO_PIPELINE } from './pipelines'
import { Quadro, QuadroEsqueleto, type ContextoCards, type EtapaComCor } from './Quadro'
import { TabelaFunil, type AcoesLinhaNegocio } from './TabelaFunil'
import { useCardNegocioTempoReal } from './tempo-real-card'

/** Quanto tempo o card recém-movido fica realçado. */
const REALCE_MS = 3000

/**
 * Um DndContext para cards, ordem dos pipelines (⠿ da barra) e ordem das colunas (cabeçalho).
 * Pipeline: o mais próximo entre os pipelines da mesma seção. Coluna: a coluna mais próxima.
 * Card: ponteiro primeiro (pipelines e zonas são alvos pequenos); sem ponteiro dentro de nada, a área
 * do card. Itens ordenáveis (pipelines e colunas) nunca são alvo de card: o alvo do card é o
 * `funil:<id>` de dentro do item da barra e o `etapa:<id>` da coluna.
 */
const colisao: CollisionDetection = (args) => {
  const ativo = args.active.data.current as { tipo?: string; secao?: string } | undefined
  if (ativo?.tipo === TIPO_PIPELINE) {
    const secao = ativo.secao
    const mesmos = args.droppableContainers.filter(
      (c) => c.data.current?.tipo === TIPO_PIPELINE && c.data.current?.secao === secao,
    )
    return closestCenter({ ...args, droppableContainers: mesmos })
  }
  if (ativo?.tipo === TIPO_COLUNA) {
    const colunas = args.droppableContainers.filter((c) => c.data.current?.tipo === TIPO_COLUNA)
    return closestCenter({ ...args, droppableContainers: colunas })
  }
  const ordenaveis = new Set<unknown>([TIPO_PIPELINE, TIPO_COLUNA])
  const soAlvos = { ...args, droppableContainers: args.droppableContainers.filter((c) => !ordenaveis.has(c.data.current?.tipo)) }
  const sob = pointerWithin(soAlvos)
  // As zonas ficam por cima das colunas: se o ponteiro está numa zona ou num pipeline, ele ganha.
  const prioritarias = sob.filter((c) => /^(acao|funil):/.test(String(c.id)))
  if (prioritarias.length > 0) return prioritarias
  return sob.length > 0 ? sob : rectIntersection(soAlvos)
}

const CHAVE_RECOLHIDA = 'funil:pipelines-recolhida'

/** Barra de pipelines recolhida: abaixo de 1280 px começa recolhida; acima, vale a última escolha. */
function usePipelinesRecolhida(): [boolean, (v: boolean) => void] {
  const [recolhida, setRecolhida] = useState(() => {
    if (typeof window === 'undefined') return false
    if (window.matchMedia?.('(max-width: 1279px)').matches) return true
    try {
      return localStorage.getItem(CHAVE_RECOLHIDA) === '1'
    } catch {
      return false
    }
  })
  const mudar = useCallback((v: boolean) => {
    setRecolhida(v)
    try {
      localStorage.setItem(CHAVE_RECOLHIDA, v ? '1' : '0')
    } catch {
      // Sem localStorage: só não lembra.
    }
  }, [])
  return [recolhida, mudar]
}

function useAgora(intervaloMs = 60_000): Date {
  const [agora, setAgora] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setAgora(new Date()), intervaloMs)
    return () => clearInterval(t)
  }, [intervaloMs])
  return agora
}

export function FunilPagina() {
  const funis = useFunisDoAlcance()
  const grupos = useGruposFunil()
  const restrito = useAlcance().funilIds !== null
  // Cargo "só os funis em que está" fora de todos: só o aviso, sem criar funil (não o veria).
  const foraDosFunis = restrito && funis.data?.length === 0
  const gerenciaFunis = usePode('funis.gerenciar') && !foraDosFunis
  const podeMover = usePode('funil.mover')
  const podeAbrir = usePode('mensagens.ver')
  const podeExcluir = usePode('negocios.excluir')
  const podeCriar = usePode('negocios.editar')
  const podeEditarTags = usePode('leads.editar')
  const eu = useEu().data ?? null
  const permissoes = useMapaPermissoes()
  const celular = useMidiaQuery('(max-width: 767px)')
  const [excluindo, setExcluindo] = useState<{ id: string; titulo: string } | null>(null)
  // "Novo negócio": aberto com a etapa sugerida ("+" da coluna) ou sem ela (botão do topo).
  const [novo, setNovo] = useState<{ etapaId: string | null } | null>(null)
  const [, abrirNegocio] = useNegocioNaUrl()
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const [editando, setEditando] = useState(false)
  const [criando, setCriando] = useState(false)
  const [duplicando, setDuplicando] = useState(false)
  const [excluindoFunil, setExcluindoFunil] = useState(false)
  const [painelFiltros, setPainelFiltros] = useState(false)
  const [pipelinesAbertos, setPipelinesAbertos] = useState(false)
  const [recolhida, setRecolhida] = usePipelinesRecolhida()
  useQuadroTempoReal(podeAbrir)
  useCardNegocioTempoReal()
  useFunisTempoReal()

  const lista = useMemo(() => funis.data ?? [], [funis.data])
  // Cargo restrito: grupos sem nenhum funil do alcance somem da barra.
  const gruposVisiveis = useMemo(
    () => (grupos.data ?? []).filter((g) => !restrito || lista.some((f) => f.grupo_id === g.id)),
    [grupos.data, restrito, lista],
  )
  const funilId = params.get('funil')
  const funil = lista.find((f) => f.id === funilId) ?? lista[0] ?? null
  const ids = useMemo(() => lista.map((f) => f.id), [lista])
  const contagens = useContagensFunis(ids)
  const totalFunil = funil ? (contagens.data?.[funil.id] ?? null) : null

  const etapas = useMemo<EtapaComCor[]>(
    () => funil?.etapas.map((e) => ({ ...e, corCss: corDaEtapa(e.cor, e.tipo) })) ?? [],
    [funil],
  )

  // Visão, ordem e filtros vêm da URL. A etapa só vale se for do funil aberto.
  const visao = visaoDaUrl(params)
  const ordem = ordemDaUrl(params)
  const daUrl = useMemo(() => filtrosDaUrl(params), [params])
  const etapaValida = daUrl.etapaId && etapas.some((e) => e.id === daUrl.etapaId) ? daUrl.etapaId : null
  const filtros = useMemo<FiltrosQuadro>(() => ({ ...daUrl, etapaId: etapaValida }), [daUrl, etapaValida])
  const visiveis = useMemo(
    () => etapasDaSituacao(etapaValida ? etapas.filter((e) => e.id === etapaValida) : etapas, filtros.situacao),
    [etapas, etapaValida, filtros.situacao],
  )

  const mudarFiltros = useCallback(
    (parcial: Partial<FiltrosQuadro>) =>
      setParams((atual) => urlComFiltros(atual, { ...filtrosDaUrl(atual), ...parcial }), { replace: true }),
    [setParams],
  )
  const limparFiltros = useCallback(() => setParams((atual) => urlComFiltros(atual, SEM_FILTROS), { replace: true }), [setParams])
  const aoBusca = useCallback((busca: string) => mudarFiltros({ busca }), [mudarFiltros])
  const mudarOrdem = useCallback(
    (o: OrdemQuadro) => setParams((atual) => urlComOrdem(atual, o), { replace: true }),
    [setParams],
  )
  const mudarVisao = useCallback(
    (v: VisaoFunil) => setParams((atual) => urlComVisao(atual, v), { replace: true }),
    [setParams],
  )

  function escolherFunil(id: string | null) {
    setPipelinesAbertos(false)
    setParams(
      (atual) => {
        const novo = new URLSearchParams(atual)
        if (id) novo.set('funil', id)
        else novo.delete('funil')
        novo.delete('etapa') // etapa é de um funil só
        return novo
      },
      { replace: true },
    )
  }

  // Totais confirmados de cada coluna (null = carregando/erro).
  const [totais, setTotais] = useState<Record<string, number | null>>({})
  const aoTotal = useCallback((etapaId: string, total: number | null) => {
    setTotais((t) => (t[etapaId] === total ? t : { ...t, [etapaId]: total }))
  }, [])
  const totaisVisiveis = visiveis.map((e) => totais[e.id])
  // Etapa e situação sem coluna em comum (ex.: etapa normal + "Ganhos"): nada a mostrar.
  const estado = visiveis.length === 0 && etapas.length > 0 ? 'nada-encontrado' : estadoDoQuadro(totaisVisiveis, filtros)
  const somaVisiveis = totaisVisiveis.every((t) => typeof t === 'number')
    ? totaisVisiveis.reduce<number>((s, t) => s + (t ?? 0), 0)
    : null
  // Tabela e Gráfico informam o próprio total com filtros.
  const [totalVisao, setTotalVisao] = useState<number | null>(null)
  const negociosVisiveis = visao === 'quadro' ? somaVisiveis : totalVisao

  // Nomes e listas para filtros, chips e cards.
  const { data: membros = [] } = useMembros()
  const mapaMembros = useMapaMembros()
  const { data: tags = [] } = useTags()
  const mapaTags = useMapaTags()
  const { data: conexoes = [] } = useConexoes()
  const mapaConexoes = useMemo(() => new Map(conexoes.map((c) => [c.id, c.nome])), [conexoes])
  const chips = chipsAtivos(filtros, {
    membro: (id) => mapaMembros.get(id)?.nome,
    etapa: (id) => etapas.find((e) => e.id === id)?.nome,
    tag: (id) => mapaTags.get(id)?.nome,
    conexao: (id) => mapaConexoes.get(id),
  })

  // Mover: arrasto, pipelines, zonas e menu do card usam o mesmo caminho.
  const mover = useMoverCard()
  const [arrastando, setArrastando] = useState<CardNegocio | null>(null)
  const [fotoArrastada, setFotoArrastada] = useState<string | null>(null)
  const [recente, setRecente] = useState<string | null>(null)
  const timerRecente = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timerRecente.current), [])
  const moverPara = useCallback(
    (card: CardNegocio, etapa: Etapa, destinoFunil: FunilComEtapas) => {
      if (card.etapa_id === etapa.id) return
      mover.mutate(
        {
          negocioId: card.id,
          leadId: card.lead_id,
          de: card.etapa_id,
          para: etapa.id,
          funilId: destinoFunil.id,
          funilNome: destinoFunil.nome,
          etapaNome: etapa.nome,
        },
        {
          onSuccess: () => {
            clearTimeout(timerRecente.current)
            setRecente(card.id)
            timerRecente.current = setTimeout(() => setRecente(null), REALCE_MS)
          },
        },
      )
    },
    // `mover.mutate` é estável.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mover.mutate],
  )

  const ganho = funil ? etapaDoTipo(funil, 'ganho') : null
  const perdido = funil ? etapaDoTipo(funil, 'perdido') : null
  const acoes = useMemo<AcoesCard>(
    () => ({
      etapas,
      ganho,
      perdido,
      aoMover: (card, etapa) => funil && moverPara(card, etapa, funil),
      podeMover,
      podeAbrir,
      aoAbrirNegocio: (card) => abrirNegocio(card.id),
      aoExcluir: podeExcluir ? (card, titulo) => setExcluindo({ id: card.id, titulo }) : undefined,
      podeTransferir: eu
        ? (conversa) =>
            acoesResponsavel(eu, conversa, conversa.conexao_id ? permissoes.get(conversa.conexao_id) : undefined)
              .podeTransferir
        : undefined,
      podeEditarTags,
      podeEditarNegocio: podeCriar,
    }),
    [etapas, ganho, perdido, funil, moverPara, podeMover, podeAbrir, podeExcluir, abrirNegocio, eu, permissoes, podeEditarTags, podeCriar],
  )
  const agora = useAgora()
  const contexto = useMemo<ContextoCards>(
    () => ({
      membros: mapaMembros,
      tags: mapaTags,
      agora,
      acoes,
      aoNovoNegocio: podeCriar ? (etapaId: string) => setNovo({ etapaId }) : undefined,
    }),
    [mapaMembros, mapaTags, agora, acoes, podeCriar],
  )

  const sensores = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  )

  function aoComecar(e: DragStartEvent) {
    const dados = e.active.data.current as DadosArrasto | undefined
    setArrastando(dados?.card ?? null)
    setFotoArrastada(dados?.fotoUrl ?? null)
  }

  function aoSoltar(e: DragEndEvent) {
    setArrastando(null)
    const card = (e.active.data.current as DadosArrasto | undefined)?.card
    if (!card || !funil) return
    const destino = resolverDestino(e.over ? String(e.over.id) : null, card, lista, funil)
    if (destino) moverPara(card, destino.etapa, destino.funil)
  }

  const acoesLinha = useMemo<AcoesLinhaNegocio>(
    () => ({ aoExcluir: podeExcluir ? (n, titulo) => setExcluindo({ id: n.id, titulo }) : undefined }),
    [podeExcluir],
  )

  const buscando = useIsFetching({ queryKey: [PREFIXO_COLUNAS] }) + useIsFetching({ queryKey: [PREFIXO_CONTAGENS] }) > 0
  function atualizar() {
    void funis.refetch()
    void grupos.refetch()
    void qc.invalidateQueries({ queryKey: [PREFIXO_COLUNAS] })
    void qc.invalidateQueries({ queryKey: [PREFIXO_SOMAS] })
    void qc.invalidateQueries({ queryKey: [PREFIXO_CONTAGENS] })
  }

  const tipoDoArrastado = arrastando ? etapas.find((e) => e.id === arrastando.etapa_id)?.tipo : undefined

  const barra = (aoRecolher?: () => void) => (
    <BarraPipelines
      funis={lista}
      grupos={gruposVisiveis}
      ativoId={funil?.id ?? null}
      contagens={contagens.data}
      arrastando={arrastando}
      gerencia={gerenciaFunis}
      aoEscolher={escolherFunil}
      aoAdicionar={() => setCriando(true)}
      aoRecolher={aoRecolher}
      espacoFechar={!aoRecolher}
      className="h-full"
    />
  )

  // Arrastando um card, a barra recolhida abre só enquanto dura o arrasto (os funis são alvo de soltar, como nas
  // abas antigas) e volta ao soltar; a escolha gravada no localStorage não muda.
  let lateral = null
  if (!celular) {
    lateral = funis.isPending ? (
      <BarraEsqueleto />
    ) : recolhida && !arrastando ? (
      <div className="flex w-12 shrink-0 flex-col items-center border-r border-borda bg-superficie pt-4">
        <Button variant="fantasma" tamanho="icone-sm" aria-label="Mostrar pipelines" title="Pipelines" onClick={() => setRecolhida(false)}>
          <ChevronsRight />
        </Button>
      </div>
    ) : (
      <div className="w-64 shrink-0 border-r border-borda">{barra(() => setRecolhida(true))}</div>
    )
  }

  let conteudo
  if (funis.isPending) conteudo = <QuadroEsqueleto />
  else if (funis.isError) conteudo = <EstadoErro texto="Não foi possível carregar o funil." aoTentar={() => void funis.refetch()} />
  else if (!funil)
    conteudo = (
      <EstadoVazio
        icone={<KanbanSquare />}
        titulo="Nenhum funil"
        texto={
          foraDosFunis
            ? 'Você ainda não está em nenhum funil. Peça ao administrador para incluir você.'
            : gerenciaFunis
              ? undefined
              : 'Peça ao administrador para criar um funil.'
        }
        acao={
          gerenciaFunis ? (
            <Button onClick={() => setCriando(true)}>
              <Plus /> Adicionar pipeline
            </Button>
          ) : undefined
        }
      />
    )
  else if (visao === 'tabela')
    conteudo = (
      <TabelaFunil
        key={funil.id}
        funilId={funil.id}
        etapas={etapas}
        filtros={filtros}
        ordem={ordem}
        acoes={acoesLinha}
        aoAbrir={abrirNegocio}
        aoTotal={setTotalVisao}
        aoLimparFiltros={limparFiltros}
      />
    )
  else if (visao === 'grafico')
    conteudo = (
      <GraficoFunil
        key={funil.id}
        etapas={visiveis}
        filtros={filtros}
        aoTotal={setTotalVisao}
        aoLimparFiltros={limparFiltros}
      />
    )
  else
    conteudo = (
      <Quadro
        key={funil.id}
        funilId={funil.id}
        etapas={visiveis}
        todas={etapas}
        gerencia={gerenciaFunis}
        filtros={filtros}
        estado={estado}
        arrastando={arrastando}
        recente={recente}
        ordem={ordem}
        aoTotal={aoTotal}
        aoLimparFiltros={limparFiltros}
        contexto={contexto}
        zonas={{ ganho, perdido }}
      />
    )

  return (
    <DndContext
      sensors={sensores}
      collisionDetection={colisao}
      onDragStart={aoComecar}
      onDragEnd={aoSoltar}
      onDragCancel={() => setArrastando(null)}
      accessibility={{
        screenReaderInstructions: {
          draggable:
            'Arraste com o mouse ou o dedo. Pelo teclado, use o menu de ações do card para mover o negócio, o menu da coluna para mudar a ordem das etapas, ou o menu do pipeline para mudar a ordem dos funis.',
        },
      }}
    >
      <div className="flex h-full min-h-0">
        {lateral}
        <div className="flex min-w-0 flex-1 flex-col">
          {funil ? (
            <>
              <CabecalhoFunil
                nome={funil.nome}
                descricao={funil.descricao}
                celular={celular}
                aoAbrirPipelines={() => setPipelinesAbertos(true)}
                visao={visao}
                aoVisao={mudarVisao}
                busca={filtros.busca}
                aoBusca={aoBusca}
                filtrosAtivos={contarFiltros(filtros)}
                aoAbrirFiltros={() => setPainelFiltros(true)}
                ordem={ordem}
                aoOrdem={mudarOrdem}
                acoes={{
                  aoEditar: gerenciaFunis ? () => setEditando(true) : undefined,
                  aoDuplicar: gerenciaFunis ? () => setDuplicando(true) : undefined,
                  aoExcluir: gerenciaFunis ? () => setExcluindoFunil(true) : undefined,
                  aoAtualizar: atualizar,
                  atualizando: buscando,
                }}
                aoNovoNegocio={podeCriar ? () => setNovo({ etapaId: null }) : undefined}
              />
              <LinhaChips
                ordem={ordem}
                aoOrdem={mudarOrdem}
                intervalo={filtros.intervalo}
                aoIntervalo={(intervalo) => mudarFiltros({ intervalo })}
                chips={chips}
                aoRemover={(chave: ChaveFiltro) => mudarFiltros({ [chave]: null } as Partial<FiltrosQuadro>)}
                comFiltro={temFiltro(filtros)}
                aoLimpar={limparFiltros}
                visiveis={negociosVisiveis}
                total={totalFunil}
              />
              <PainelFiltros
                aberto={painelFiltros}
                aoMudarAberto={setPainelFiltros}
                filtros={filtros}
                opcoes={{ membros, etapas, tags, conexoes }}
                visiveis={negociosVisiveis}
                aoMudar={mudarFiltros}
                aoLimpar={limparFiltros}
              />
            </>
          ) : (
            <CabecalhoVazio>
              {celular && lista.length > 0 ? (
                <Button variant="secundaria" tamanho="sm" onClick={() => setPipelinesAbertos(true)}>
                  Pipelines
                </Button>
              ) : null}
            </CabecalhoVazio>
          )}
          <div className="min-h-0 flex-1 border-t border-borda bg-fundo">{conteudo}</div>
        </div>
      </div>

      {celular ? (
        <Sheet open={pipelinesAbertos} onOpenChange={setPipelinesAbertos}>
          <SheetContent side="left" className="w-[85%] max-w-sm gap-0 p-0">
            <SheetTitle className="sr-only">Pipelines</SheetTitle>
            <SheetDescription className="sr-only">Escolha o funil.</SheetDescription>
            {barra()}
          </SheetContent>
        </Sheet>
      ) : null}

      <DragOverlay dropAnimation={null}>
        {arrastando ? (
          <CardFlutuante
            card={arrastando}
            tipoEtapa={tipoDoArrastado}
            membros={mapaMembros}
            tags={mapaTags}
            fotoUrl={fotoArrastada}
            agora={agora}
          />
        ) : null}
      </DragOverlay>

      {gerenciaFunis ? (
        <>
          <EditarFunilDialog funil={funil} aberto={editando} aoMudar={setEditando} aoExcluido={() => escolherFunil(null)} />
          <NovoFunilDialog aberto={criando} aoMudar={setCriando} aoCriado={(id) => id && escolherFunil(id)} />
          <DuplicarFunilDialog funil={funil} aberto={duplicando} aoMudar={setDuplicando} aoDuplicado={escolherFunil} />
          <ExcluirFunilDialog
            funil={funil}
            aberto={excluindoFunil}
            aoMudar={setExcluindoFunil}
            aoExcluido={() => escolherFunil(null)}
          />
        </>
      ) : null}
      <ExcluirNegocioDialog negocio={excluindo} aoFechar={() => setExcluindo(null)} />
      {podeCriar ? (
        <NovoNegocioDialog
          aberto={Boolean(novo)}
          aoMudar={(v) => !v && setNovo(null)}
          etapaId={novo?.etapaId}
          funilId={funil?.id}
        />
      ) : null}
      <PainelNegocioDaUrl />
    </DndContext>
  )
}

function BarraEsqueleto() {
  return (
    <div className="flex w-64 shrink-0 flex-col gap-3 border-r border-borda bg-superficie p-4" role="status" aria-label="Carregando pipelines">
      <Skeleton className="h-5 w-24" />
      <Skeleton className="h-8 w-full" />
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-7 w-full" />
      ))}
    </div>
  )
}
