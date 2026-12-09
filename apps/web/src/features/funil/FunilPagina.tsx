import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import {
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
import { KanbanSquare, Plus, RefreshCw, Settings2 } from 'lucide-react'
import { Cabecalho, EstadoErro, EstadoVazio } from '@/components/estado'
import { Button } from '@/components/ui/button'
import type { Etapa } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { usePode } from '../auth/sessao'
import { useMapaMembros, useMembros } from '../config/hooks'
import { useConexoes } from '../conexoes/hooks'
import { ExcluirLeadDialog } from '../leads/ExcluirLeadDialog'
import { formatarNumero } from '../leads/filtros'
import { useMapaTags, useTags } from '../tags/hooks'
import { AbasFunil } from './AbasFunil'
import { BarraFiltros } from './BarraFiltros'
import { CardFlutuante, type AcoesCard, type DadosArrasto } from './CardFunil'
import { corDaEtapa } from './cores-etapa'
import { etapaDoTipo, resolverDestino } from './destinos'
import { EditarFunilDialog, NovoFunilDialog } from './EditarFunil'
import { chipsAtivos, filtrosDaUrl, SEM_FILTROS, urlComFiltros, type FiltrosQuadro } from './filtros-funil'
import { useFunis, type FunilComEtapas } from './hooks-funis'
import {
  estadoDoQuadro,
  PREFIXO_COLUNAS,
  PREFIXO_CONTAGENS,
  useContagensFunis,
  useMoverCard,
  useQuadroTempoReal,
  type CardLead,
  type OrdemColuna,
} from './hooks-quadro'
import { Quadro, QuadroEsqueleto, type ContextoCards, type EtapaComCor } from './Quadro'

/** Quanto tempo o card recém-movido fica realçado. */
const REALCE_MS = 3000

/** Ponteiro primeiro (abas e zonas são alvos pequenos); sem ponteiro dentro de nada, a área do card. */
const colisao: CollisionDetection = (args) => {
  const sob = pointerWithin(args)
  // As zonas ficam por cima das colunas: se o ponteiro está numa zona ou aba, ela ganha.
  const prioritarias = sob.filter((c) => /^(acao|funil):/.test(String(c.id)))
  if (prioritarias.length > 0) return prioritarias
  return sob.length > 0 ? sob : rectIntersection(args)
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
  const funis = useFunis()
  const gerenciaFunis = usePode('funis.gerenciar')
  const podeMover = usePode('funil.mover')
  const podeAbrir = usePode('mensagens.ver')
  const podeExcluir = usePode('leads.excluir')
  const [excluindo, setExcluindo] = useState<{ id: string; nome: string } | null>(null)
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const [editando, setEditando] = useState(false)
  const [criando, setCriando] = useState(false)
  useQuadroTempoReal(podeAbrir)

  const lista = useMemo(() => funis.data ?? [], [funis.data])
  const funilId = params.get('funil')
  const funil = lista.find((f) => f.id === funilId) ?? lista[0] ?? null
  const ids = useMemo(() => lista.map((f) => f.id), [lista])
  const contagens = useContagensFunis(ids)
  const totalFunil = funil ? (contagens.data?.[funil.id] ?? null) : null

  const etapas = useMemo<EtapaComCor[]>(
    () => funil?.etapas.map((e, i) => ({ ...e, cor: corDaEtapa(e.tipo, i) })) ?? [],
    [funil],
  )

  // Filtros vêm da URL. A etapa só vale se for do funil aberto.
  const daUrl = useMemo(() => filtrosDaUrl(params), [params])
  const etapaValida = daUrl.etapaId && etapas.some((e) => e.id === daUrl.etapaId) ? daUrl.etapaId : null
  const filtros = useMemo<FiltrosQuadro>(() => ({ ...daUrl, etapaId: etapaValida }), [daUrl, etapaValida])
  const visiveis = useMemo(() => (etapaValida ? etapas.filter((e) => e.id === etapaValida) : etapas), [etapas, etapaValida])

  const mudarFiltros = useCallback(
    (parcial: Partial<FiltrosQuadro>) =>
      setParams((atual) => urlComFiltros(atual, { ...filtrosDaUrl(atual), ...parcial }), { replace: true }),
    [setParams],
  )
  const limparFiltros = useCallback(() => setParams((atual) => urlComFiltros(atual, SEM_FILTROS), { replace: true }), [setParams])

  function escolherFunil(id: string | null) {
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
  const estado = estadoDoQuadro(totaisVisiveis, filtros)
  const somaVisiveis = totaisVisiveis.every((t) => typeof t === 'number')
    ? totaisVisiveis.reduce<number>((s, t) => s + (t ?? 0), 0)
    : null

  const [ordens, setOrdens] = useState<Record<string, OrdemColuna>>({})
  const aoOrdem = useCallback((etapaId: string, ordem: OrdemColuna) => setOrdens((o) => ({ ...o, [etapaId]: ordem })), [])

  // Nomes e listas para filtros, chips e cards.
  const { data: membros = [] } = useMembros()
  const mapaMembros = useMapaMembros()
  const { data: tags = [] } = useTags()
  const mapaTags = useMapaTags()
  const { data: conexoes = [] } = useConexoes()
  const mapaConexoes = useMemo(() => new Map(conexoes.map((c) => [c.id, c.nome])), [conexoes])
  const nomeConexao = useCallback((id: string | null) => (id ? mapaConexoes.get(id) : undefined), [mapaConexoes])
  const chips = chipsAtivos(filtros, {
    membro: (id) => mapaMembros.get(id)?.nome,
    etapa: (id) => etapas.find((e) => e.id === id)?.nome,
    tag: (id) => mapaTags.get(id)?.nome,
    conexao: (id) => mapaConexoes.get(id),
  })

  // Mover: arrasto, abas, zonas e menu do card usam o mesmo caminho.
  const mover = useMoverCard()
  const [arrastando, setArrastando] = useState<CardLead | null>(null)
  const [fotoArrastada, setFotoArrastada] = useState<string | null>(null)
  const [recente, setRecente] = useState<string | null>(null)
  const timerRecente = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timerRecente.current), [])

  const moverPara = useCallback(
    (card: CardLead, etapa: Etapa, destinoFunil: FunilComEtapas) => {
      if (card.etapa_id === etapa.id) return
      mover.mutate(
        {
          leadId: card.id,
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
      aoExcluir: podeExcluir ? (card, nome) => setExcluindo({ id: card.id, nome }) : undefined,
    }),
    [etapas, ganho, perdido, funil, moverPara, podeMover, podeAbrir, podeExcluir],
  )
  const agora = useAgora()
  const contexto = useMemo<ContextoCards>(
    () => ({ membros: mapaMembros, tags: mapaTags, nomeConexao, agora, acoes }),
    [mapaMembros, mapaTags, nomeConexao, agora, acoes],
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

  const buscando = useIsFetching({ queryKey: [PREFIXO_COLUNAS] }) + useIsFetching({ queryKey: [PREFIXO_CONTAGENS] }) > 0
  function atualizar() {
    void funis.refetch()
    void qc.invalidateQueries({ queryKey: [PREFIXO_COLUNAS] })
    void qc.invalidateQueries({ queryKey: [PREFIXO_CONTAGENS] })
  }

  const corDoArrastado = arrastando ? etapas.find((e) => e.id === arrastando.etapa_id)?.cor : undefined

  return (
    <DndContext
      sensors={sensores}
      collisionDetection={colisao}
      onDragStart={aoComecar}
      onDragEnd={aoSoltar}
      onDragCancel={() => setArrastando(null)}
      accessibility={{
        screenReaderInstructions: {
          draggable: 'Arraste com o mouse ou o dedo. Pelo teclado, use o menu de ações do card para mover o lead.',
        },
      }}
    >
      <div className="flex h-full min-h-0 flex-col">
        <Cabecalho
          titulo="Funil"
          className="border-b-0"
          descricao={
            funil ? (
              <span className="block truncate text-xs text-texto-3">
                <span className="tabular-nums">{totalFunil === null ? '…' : formatarNumero(totalFunil)}</span>{' '}
                {totalFunil === 1 ? 'lead' : 'leads'} · {funil.nome}
              </span>
            ) : undefined
          }
        >
          {gerenciaFunis ? (
            <>
              <Button variant="secundaria" tamanho="sm" onClick={() => setEditando(true)} disabled={!funil}>
                <Settings2 /> Editar funil
              </Button>
              <Button variant="secundaria" tamanho="sm" onClick={() => setCriando(true)}>
                <Plus /> Novo funil
              </Button>
            </>
          ) : null}
          <Button variant="fantasma" tamanho="icone-sm" aria-label="Atualizar" title="Atualizar" onClick={atualizar}>
            <RefreshCw className={cn(buscando && 'animate-spin')} />
          </Button>
        </Cabecalho>

        {lista.length > 0 ? (
          <AbasFunil
            funis={lista}
            ativoId={funil?.id ?? null}
            contagens={contagens.data}
            arrastando={arrastando}
            aoEscolher={escolherFunil}
          />
        ) : null}

        {funil ? (
          <BarraFiltros
            filtros={filtros}
            opcoes={{ membros, etapas, tags, conexoes }}
            chips={chips}
            visiveis={somaVisiveis}
            total={totalFunil}
            aoMudar={mudarFiltros}
            aoLimpar={limparFiltros}
          />
        ) : null}

        <div className="min-h-0 flex-1 bg-fundo">
          {funis.isPending ? (
            <QuadroEsqueleto />
          ) : funis.isError ? (
            <EstadoErro texto="Não foi possível carregar o funil." aoTentar={() => void funis.refetch()} />
          ) : !funil ? (
            <EstadoVazio
              icone={<KanbanSquare />}
              titulo="Nenhum funil"
              texto={gerenciaFunis ? undefined : 'Peça ao administrador para criar um funil.'}
              acao={
                gerenciaFunis ? (
                  <Button onClick={() => setCriando(true)}>
                    <Plus /> Novo funil
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <Quadro
              key={funil.id}
              etapas={visiveis}
              filtros={filtros}
              estado={estado}
              arrastando={arrastando}
              recente={recente}
              ordens={ordens}
              aoOrdem={aoOrdem}
              aoTotal={aoTotal}
              aoLimparFiltros={limparFiltros}
              contexto={contexto}
              zonas={{ ganho, perdido }}
            />
          )}
        </div>
      </div>

      <DragOverlay dropAnimation={null}>
        {arrastando ? (
          <CardFlutuante
            card={arrastando}
            cor={corDoArrastado ?? 'var(--color-borda-forte)'}
            membros={mapaMembros}
            tags={mapaTags}
            nomeConexao={nomeConexao}
            fotoUrl={fotoArrastada}
            agora={agora}
          />
        ) : null}
      </DragOverlay>

      {gerenciaFunis ? (
        <>
          <EditarFunilDialog funil={funil} aberto={editando} aoMudar={setEditando} aoExcluido={() => escolherFunil(null)} />
          <NovoFunilDialog aberto={criando} aoMudar={setCriando} aoCriado={(id) => id && escolherFunil(id)} />
        </>
      ) : null}
      <ExcluirLeadDialog lead={excluindo} aoFechar={() => setExcluindo(null)} />
    </DndContext>
  )
}
