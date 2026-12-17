import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { Link, useBlocker } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  Panel,
  ReactFlow,
  useReactFlow,
  type Connection,
  type EdgeChangeset,
  type NodeChangeset,
} from '@xyflow/react'
import { toast } from 'sonner'
import { ChevronLeft, MousePointerClick } from 'lucide-react'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { ApiError, mensagemDeErro } from '@/lib/api'
import { useRede } from '@/lib/online'
import { Button } from '@/components/ui/button'
import { EstadoVazio } from '@/components/estado'
import { CATALOGO } from '../catalogo'
import {
  arestasSemSaida,
  conferirLigacao,
  MENSAGEM_LIGACAO,
  normalizarGrafo,
  novoIdAresta,
  novoIdNo,
  paraFlow,
  paraGrafo,
  type ArestaFlow,
  type NoFlow,
} from '../grafo-flow'
import { Historico } from '../historico'
import {
  CHAVE_LISTA,
  chaveAutomacao,
  errosDoGrafo,
  publicarAutomacao,
  salvarRascunho,
  useGruposAutomacao,
  useMoverParaGrupo,
  usePausarAtivar,
  useReferencias,
} from '../hooks'
import { ehMensagemDeCampo, pendenciasNo } from '../resumo'
import { Salvador, nomeDoConflito, type Documento, type EstadoSalvamento } from '../salvador'
import { instanteDepois } from '../status'
import { saidasDoNo, type AutomacaoEditor, type ErroGrafo, type Grafo, type OpcoesSaida, type Saida, type TipoNo } from '../tipos'
import { ArestaFluxo } from './ArestaFluxo'
import { BarraTopo, FaixaConflito, FaixaPausada, ListaProblemas, type Problema } from './BarraTopo'
import { CanvasCtx, type ContextoCanvas } from './contexto'
import { LARGURA_NO, NoFluxo } from './NoFluxo'
import { OpcoesSheet } from './Opcoes'
import { PainelLateral } from './PainelLateral'
import { Paleta, TIPO_ARRASTO } from './Paleta'

const tiposNo = { fluxo: NoFluxo }
const tiposAresta = { fluxo: ArestaFluxo }
const opcoesAresta = { type: 'fluxo', markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16 } }

type Props = {
  automacao: AutomacaoEditor
  /** Relê a automação do servidor (Recarregar, depois de um conflito). */
  recarregar: () => Promise<AutomacaoEditor | null>
}

function documentoDe(a: AutomacaoEditor) {
  const { nodes, edges } = paraFlow(a.rascunho?.grafo)
  const doc: Documento = {
    nome: a.nome,
    grafo: paraGrafo(nodes, edges),
    reentrada: a.rascunho?.reentrada ?? 'apos_terminar',
    saida: (a.rascunho?.saida ?? {}) as OpcoesSaida,
  }
  return { nodes, edges, doc, base: a.rascunho?.atualizado_em ?? a.atualizado_em }
}

const SUJOS: EstadoSalvamento['tipo'][] = ['pendente', 'salvando', 'offline', 'erro', 'conflito']

export function Editor({ automacao, recarregar }: Props) {
  const id = automacao.id
  const qc = useQueryClient()
  const rf = useReactFlow<NoFlow, ArestaFlow>()
  const refs = useReferencias()
  const grupos = useGruposAutomacao()
  const mover = useMoverParaGrupo()
  const pausarAtivar = usePausarAtivar()
  const { online } = useRede()

  const [inicial] = useState(() => documentoDe(automacao))
  const [nodes, setNodes] = useState<NoFlow[]>(inicial.nodes)
  const [edges, setEdges] = useState<ArestaFlow[]>(inicial.edges)
  const [nome, setNome] = useState(inicial.doc.nome)
  const [reentrada, setReentrada] = useState(inicial.doc.reentrada)
  const [saida, setSaida] = useState<OpcoesSaida>(inicial.doc.saida)
  const [opcoesAbertas, setOpcoesAbertas] = useState(false)
  const [errosPub, setErrosPub] = useState<ErroGrafo[] | null>(null)
  const [publicando, setPublicando] = useState(false)
  const [publicadoLocal, setPublicadoLocal] = useState<string | null>(null)
  const [perguntarSaida, setPerguntarSaida] = useState(false)
  const [recarregando, setRecarregando] = useState(false)

  const [estado, setEstado] = useState<EstadoSalvamento>({ tipo: 'ocioso' })
  const [base, setBase] = useState(inicial.base)
  const [salvador] = useState(() => {
    const s: Salvador = new Salvador({
      base: inicial.base,
      salvo: inicial.doc,
      enviar: (corpo) => salvarRascunho(id, corpo),
      aoMudar: (e) => {
        setEstado(e)
        setBase(s.base)
      },
    })
    return s
  })
  const [historico] = useState(() => new Historico<Grafo>())

  const grafo = useMemo(() => paraGrafo(nodes, edges), [nodes, edges])
  const documento = useMemo<Documento>(() => ({ nome, grafo, reentrada, saida }), [nome, grafo, reentrada, saida])

  // Outra pessoa renomeou (a releitura trouxe outro nome): mostra o novo se não há edição local do nome.
  const [nomeServidor, setNomeServidor] = useState(automacao.nome)
  if (automacao.nome !== nomeServidor) {
    setNomeServidor(automacao.nome)
    if (nome === salvador.documentoSalvo.nome) setNome(automacao.nome)
  }
  // Antes do autosave: o Salvador passa a considerar salvo o nome novo, para não reenviá-lo.
  useEffect(() => {
    salvador.nomeDoServidor(automacao.nome)
  }, [automacao.nome, salvador])

  // Autosave: cada mudança do documento reagenda o salvamento (o Salvador ignora o que não mudou).
  useEffect(() => {
    salvador.atualizar(documento)
  }, [salvador, documento])

  // Ao sair do editor, o que ficou na espera vai num envio final, sem novas tentativas depois.
  // (No StrictMode o efeito roda, desmonta e roda de novo: `reabrir` religa o autosave.)
  useEffect(() => {
    salvador.reabrir()
    return () => salvador.encerrar()
  }, [salvador])

  useEffect(() => {
    if (online) salvador.voltouOnline()
  }, [online, salvador])

  // Desfazer: guarda o grafo de antes de cada mudança (rajadas viram um passo).
  const anterior = useRef<{ grafo: Grafo; serial: string } | null>(null)
  const desfazendo = useRef(false)
  useEffect(() => {
    const serial = JSON.stringify(grafo)
    const ant = anterior.current
    if (ant && ant.serial !== serial && !desfazendo.current) historico.registrar(ant.grafo)
    desfazendo.current = false
    anterior.current = { grafo, serial }
  }, [grafo, historico])

  const desfazer = useCallback(() => {
    const g = historico.desfazer()
    if (!g) return
    desfazendo.current = true
    const f = paraFlow(g)
    setNodes(f.nodes)
    setEdges(f.edges)
  }, [historico])

  useEffect(() => {
    function aoTeclar(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return
      const alvo = e.target as HTMLElement | null
      if (alvo && (alvo.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(alvo.tagName))) return
      if (document.querySelector('[role="dialog"]')) return
      e.preventDefault()
      desfazer()
    }
    window.addEventListener('keydown', aoTeclar)
    return () => window.removeEventListener('keydown', aoTeclar)
  }, [desfazer])

  // Sair com alteração não salva: tenta salvar; se não der, pergunta.
  const naoEncontrada = estado.tipo === 'nao_encontrada'
  const sujo = SUJOS.includes(estado.tipo)
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => sujo && !naoEncontrada && currentLocation.pathname !== nextLocation.pathname,
  )
  // Publicação em andamento (o blocker espera ela terminar antes de salvar: com o autosave pausado, um salvamento
  // no meio iria com a base de antes da publicação).
  const publicacao = useRef<Promise<void> | null>(null)
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    let vivo = true
    void (async () => {
      if (publicacao.current) await publicacao.current
      return salvador.descarregar()
    })().then((ok) => {
      if (!vivo) return
      if (ok) blocker.proceed()
      else setPerguntarSaida(true)
    })
    return () => {
      vivo = false
    }
  }, [blocker, salvador])

  useEffect(() => {
    if (!sujo || naoEncontrada) return
    const aviso = (e: BeforeUnloadEvent) => {
      e.preventDefault()
    }
    window.addEventListener('beforeunload', aviso)
    return () => window.removeEventListener('beforeunload', aviso)
  }, [sujo, naoEncontrada])

  // ---------------------------------------------------------------------------
  // Canvas
  // ---------------------------------------------------------------------------
  const aoMudarNos = useCallback((changes: NodeChangeset<NoFlow>) => setNodes((nds) => changes.applyTo(nds)), [])
  const aoMudarArestas = useCallback((changes: EdgeChangeset<ArestaFlow>) => setEdges((eds) => changes.applyTo(eds)), [])

  const aoLigar = useCallback(
    (c: Connection) => {
      const r = conferirLigacao(grafo, { origem: c.source, saida: c.sourceHandle, destino: c.target })
      if (r !== 'ok') {
        toast.error(MENSAGEM_LIGACAO[r])
        return
      }
      const saidaLig = (c.sourceHandle ?? 'padrao') as Saida
      setEdges((eds) => [
        ...eds,
        {
          id: novoIdAresta(c.source, saidaLig, c.target),
          type: 'fluxo',
          source: c.source,
          sourceHandle: saidaLig,
          target: c.target,
          data: { saida: saidaLig },
        },
      ])
    },
    [grafo],
  )

  const removerAresta = useCallback((arestaId: string) => setEdges((eds) => eds.filter((e) => e.id !== arestaId)), [])

  const areaCanvas = useRef<HTMLDivElement>(null)

  const adicionar = useCallback(
    (tipo: TipoNo, posicao?: { x: number; y: number }) => {
      const novoId = novoIdNo(tipo, nodes.map((n) => n.id))
      const sel = nodes.filter((n) => n.selected)
      const origem = !posicao && sel.length === 1 ? sel[0]! : null
      let pos = posicao
      let ligacao: { saida: Saida } | null = null
      if (!pos && origem) {
        const saidas = saidasDoNo(origem.data.tipo, origem.data.config)
        const livre = saidas.findIndex((s) => !edges.some((e) => e.source === origem.id && (e.sourceHandle ?? 'padrao') === s))
        const desloc = saidas.length > 1 ? (livre === 1 ? 150 : -150) : 0
        pos = { x: origem.position.x + desloc, y: origem.position.y + (origem.measured?.height ?? 90) + 70 }
        if (livre >= 0) ligacao = { saida: saidas[livre]! }
      }
      if (!pos) {
        const r = areaCanvas.current?.getBoundingClientRect()
        const centro = r ? rf.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 }) : { x: 0, y: 0 }
        pos = { x: centro.x - LARGURA_NO / 2, y: centro.y - 40 }
      }
      const novo: NoFlow = {
        id: novoId,
        type: 'fluxo',
        position: pos,
        data: { tipo, config: CATALOGO[tipo].padrao() },
        selected: true,
      }
      setNodes((nds) => [...nds.map((n) => (n.selected ? { ...n, selected: false } : n)), novo])
      if (origem && ligacao?.saida) {
        const s = ligacao.saida
        setEdges((eds) => [
          ...eds.map((e) => (e.selected ? { ...e, selected: false } : e)),
          { id: novoIdAresta(origem.id, s, novoId), type: 'fluxo', source: origem.id, sourceHandle: s, target: novoId, data: { saida: s } },
        ])
      }
      if (!posicao) {
        void rf.setCenter(pos.x + LARGURA_NO / 2, pos.y + 45, { zoom: Math.max(rf.getZoom(), 0.8), duration: 250 })
      }
    },
    [nodes, edges, rf],
  )

  const aoSoltar = useCallback(
    (e: DragEvent) => {
      const tipo = e.dataTransfer.getData(TIPO_ARRASTO) as TipoNo
      if (!tipo || !CATALOGO[tipo] || tipo === 'gatilho') return
      e.preventDefault()
      const p = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY })
      adicionar(tipo, { x: p.x - LARGURA_NO / 2, y: p.y - 30 })
    },
    [rf, adicionar],
  )

  const atualizarConfig = useCallback(
    (noId: string, config: Record<string, unknown>) => {
      setNodes((nds) => nds.map((n) => (n.id === noId ? { ...n, data: { ...n.data, config } } : n)))
      // Opção do menu removida: a ligação dela sai junto (o tipo do nó nunca muda).
      if (nodes.find((n) => n.id === noId)?.data.tipo !== 'menu') return
      setEdges((eds) => {
        const orfas = new Set(arestasSemSaida(eds, noId, 'menu', config).map((e) => e.id))
        return orfas.size ? eds.filter((e) => !orfas.has(e.id)) : eds
      })
    },
    [nodes],
  )

  const removerNo = useCallback(
    (noId: string) => {
      void rf.deleteElements({ nodes: [{ id: noId }] })
    },
    [rf],
  )

  const centralizar = useCallback(
    (noId: string) => {
      const n = rf.getNode(noId)
      if (!n) return
      setNodes((nds) => nds.map((x) => ({ ...x, selected: x.id === noId })))
      void rf.setCenter(n.position.x + LARGURA_NO / 2, n.position.y + (n.measured?.height ?? 90) / 2, {
        zoom: Math.max(rf.getZoom(), 0.9),
        duration: 300,
      })
    },
    [rf],
  )

  // ---------------------------------------------------------------------------
  // Erros da publicação
  // ---------------------------------------------------------------------------
  const problemas = useMemo<Problema[] | null>(() => {
    if (!errosPub) return null
    const porNo = new Map<string, string[]>()
    const soltos: string[] = []
    for (const e of errosPub) {
      if (!e.noId || !grafo.nos.some((n) => n.id === e.noId)) {
        if (!e.noId) soltos.push(e.mensagem)
        continue
      }
      const l = porNo.get(e.noId) ?? []
      l.push(e.mensagem)
      porNo.set(e.noId, l)
    }
    const r: Problema[] = []
    for (const n of grafo.nos) {
      const msgs = porNo.get(n.id)
      if (!msgs) continue
      const amigaveis = pendenciasNo(n)
      const finais = [
        ...new Set(msgs.flatMap((m) => (ehMensagemDeCampo(m) ? (amigaveis.length ? amigaveis : ['Configuração incompleta']) : [m]))),
      ]
      for (const m of finais) r.push({ noId: n.id, titulo: n.tipo === 'gatilho' ? 'Gatilho' : CATALOGO[n.tipo].rotulo, mensagem: m })
    }
    for (const m of new Set(soltos)) r.push({ mensagem: m })
    return r
  }, [errosPub, grafo])

  const errosPorNo = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const p of problemas ?? []) {
      if (!p.noId) continue
      m.set(p.noId, [...(m.get(p.noId) ?? []), p.mensagem])
    }
    return m
  }, [problemas])

  const ocupadas = useMemo(() => new Set(edges.map((e) => `${e.source}:${e.sourceHandle ?? 'padrao'}`)), [edges])
  const ctx = useMemo<ContextoCanvas>(
    () => ({ refs, erros: errosPorNo, ocupadas, removerAresta }),
    [refs, errosPorNo, ocupadas, removerAresta],
  )

  // ---------------------------------------------------------------------------
  // Publicar, pausar, conflito
  // ---------------------------------------------------------------------------
  const publicadoEm = maisRecente(automacao.versao?.publicado_em ?? null, publicadoLocal)
  const publicada = Boolean(automacao.versao_publicada_id || publicadoLocal)
  const naoPublicadas = publicada && (sujo || instanteDepois(base, publicadoEm))

  function publicar() {
    if (publicacao.current) return publicacao.current
    const p = executarPublicacao().finally(() => {
      if (publicacao.current === p) publicacao.current = null
    })
    publicacao.current = p
    return p
  }

  async function executarPublicacao() {
    setPublicando(true)
    setErrosPub(null)
    // Enquanto publica, o autosave espera: um PATCH no meio levaria a base de antes e daria conflito consigo mesmo.
    // O que for editado nesse tempo fica guardado e é salvo depois, com a base nova.
    salvador.pausar()
    try {
      const ok = await salvador.descarregar()
      if (!ok) {
        if (!salvador.bloqueado) toast.error('Não foi possível salvar as alterações. Tente de novo antes de publicar.')
        return
      }
      const enviado = salvador.documentoSalvo
      const r = await publicarAutomacao(id, salvador.base)
      // A publicação normaliza as configs (padrões aplicados). O servidor passa a ter o documento enviado com essas
      // configs; no editor, só troca a config dos nós que não foram mexidos durante a publicação.
      const normalizado = new Map(normalizarGrafo(r.rascunho.grafo).nos.map((n) => [n.id, n.config]))
      const enviadoPorNo = new Map(enviado.grafo.nos.map((n) => [n.id, JSON.stringify(n.config)]))
      const normalizar = (g: Grafo, soIntocados: boolean): Grafo => ({
        ...g,
        nos: g.nos.map((n) => {
          const cfg = normalizado.get(n.id)
          if (!cfg || (soIntocados && enviadoPorNo.get(n.id) !== JSON.stringify(n.config))) return n
          return { ...n, config: cfg }
        }),
      })
      const publicado: Documento = { ...enviado, grafo: normalizar(enviado.grafo, false) }
      // O documento local com a mesma normalização (o que o setNodes abaixo vai produzir): sem edição no meio,
      // fica igual ao publicado e o indicador termina em "Salvo".
      const local = salvador.documentoAtual
      salvador.confirmarBase(r.atualizadoEm, publicado, { ...local, grafo: normalizar(local.grafo, true) })
      setNodes((nds) => {
        let mudou = false
        const novos = nds.map((n) => {
          const cfg = normalizado.get(n.id)
          if (!cfg || enviadoPorNo.get(n.id) !== JSON.stringify(n.data.config)) return n
          if (JSON.stringify(cfg) === JSON.stringify(n.data.config)) return n
          mudou = true
          return { ...n, data: { ...n.data, config: cfg } }
        })
        // A normalização do servidor não é um passo da pessoa: fora do desfazer (como o Recarregar).
        if (mudou) desfazendo.current = true
        return mudou ? novos : nds
      })
      setBase(r.atualizadoEm)
      setPublicadoLocal(r.atualizadoEm)
      const numero = (automacao.versao?.numero ?? 0) + 1
      toast.success(`Versão ${numero} publicada`)
      void qc.invalidateQueries({ queryKey: chaveAutomacao(id) })
      void qc.invalidateQueries({ queryKey: CHAVE_LISTA })
    } catch (e) {
      if (e instanceof ApiError && e.status === 422 && e.codigo === 'grafo_invalido') {
        const erros = errosDoGrafo(e.dados)
        setErrosPub(erros.length ? erros : [{ mensagem: e.message }])
      } else if (e instanceof ApiError && e.status === 409 && e.codigo === 'rascunho_alterado') {
        salvador.marcarConflito(nomeDoConflito(e))
      } else if (e instanceof ApiError && e.status === 404) {
        salvador.marcarNaoEncontrada()
      } else {
        toast.error(mensagemDeErro(e))
      }
    } finally {
      salvador.retomar()
      setPublicando(false)
    }
  }

  async function aplicarRecarga() {
    setRecarregando(true)
    try {
      const a = await recarregar()
      if (!a) {
        salvador.marcarNaoEncontrada()
        return
      }
      const d = documentoDe(a)
      salvador.redefinir(d.base, d.doc)
      historico.limpar()
      anterior.current = null
      setNodes(d.nodes)
      setEdges(d.edges)
      setNome(d.doc.nome)
      setReentrada(d.doc.reentrada)
      setSaida(d.doc.saida)
      setBase(d.base)
      setErrosPub(null)
    } catch (e) {
      toast.error(mensagemDeErro(e))
    } finally {
      setRecarregando(false)
    }
  }

  if (naoEncontrada) return <AutomacaoNaoEncontrada />

  const selecionados = nodes.filter((n) => n.selected)
  const selecionado = selecionados.length === 1 ? selecionados[0]! : null
  const gatilho = nodes.find((n) => n.data.tipo === 'gatilho') ?? null
  const soGatilho = nodes.length <= 1

  return (
    <div className="flex h-full min-h-0 flex-col">
      <BarraTopo
        automacao={automacao}
        nome={nome}
        aoNome={setNome}
        grupos={grupos.data ?? []}
        aoGrupo={(grupoId) =>
          mover.mutate({ id, grupoId }, { onSuccess: () => toast.success(grupoId ? 'Grupo alterado' : 'Movida para Sem grupo') })
        }
        estado={estado}
        aoTentarSalvar={() => void salvador.tentarDeNovo()}
        naoPublicadas={naoPublicadas}
        publicada={publicada}
        online={online}
        publicando={publicando}
        aoPublicar={() => void publicar()}
        aoOpcoes={() => setOpcoesAbertas(true)}
        pausando={pausarAtivar.isPending}
        aoPausarAtivar={(acao) =>
          pausarAtivar.mutate(
            { id, acao },
            { onSuccess: () => toast.success(acao === 'pausar' ? 'Automação pausada' : 'Automação ativada') },
          )
        }
      />
      {estado.tipo === 'conflito' ? (
        <FaixaConflito
          nome={estado.nome}
          recarregando={recarregando}
          aoRecarregar={() => void aplicarRecarga()}
          aoManter={() => void salvador.salvar(true)}
        />
      ) : null}
      {automacao.status === 'pausada' ? (
        <FaixaPausada
          ativando={pausarAtivar.isPending}
          aoAtivar={() =>
            pausarAtivar.mutate({ id, acao: 'ativar' }, { onSuccess: () => toast.success('Automação ativada') })
          }
        />
      ) : null}
      {problemas && problemas.length > 0 ? (
        <ListaProblemas problemas={problemas} aoIr={centralizar} aoFechar={() => setErrosPub(null)} />
      ) : null}

      <div className="flex min-h-0 flex-1">
        <Paleta aoAdicionar={(t) => adicionar(t)} />
        <div
          ref={areaCanvas}
          className="relative min-w-0 flex-1"
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes(TIPO_ARRASTO)) {
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
            }
          }}
          onDrop={aoSoltar}
        >
          <CanvasCtx.Provider value={ctx}>
            <ReactFlow<NoFlow, ArestaFlow>
              className="fluxo-atendy"
              nodes={nodes}
              edges={edges}
              nodeTypes={tiposNo}
              edgeTypes={tiposAresta}
              defaultEdgeOptions={opcoesAresta}
              onNodesChange={aoMudarNos}
              onEdgesChange={aoMudarArestas}
              onConnect={aoLigar}
              deleteKeyCode={['Delete', 'Backspace']}
              fitView
              fitViewOptions={{ maxZoom: 1, padding: 0.25 }}
              minZoom={0.2}
              maxZoom={1.75}
              snapToGrid
              snapGrid={[8, 8]}
              attributionPosition="bottom-left"
              ariaLabelConfig={{
                'node.a11yDescription.default': 'Pressione Enter ou Espaço para selecionar. Delete remove o passo; setas movem.',
                'controls.zoomIn.ariaLabel': 'Aproximar',
                'controls.zoomOut.ariaLabel': 'Afastar',
                'controls.fitView.ariaLabel': 'Ajustar à tela',
              }}
            >
              <Background variant={BackgroundVariant.Dots} gap={16} size={1.25} />
              <Controls showInteractive={false} position="top-left" />
              <MiniMap position="bottom-right" style={{ width: 168, height: 112 }} pannable zoomable ariaLabel="Minimapa do fluxo" nodeBorderRadius={6} />
              {soGatilho ? (
                <Panel position="top-center" className="!mt-4">
                  <div className="flex items-center gap-2 rounded-full border border-borda bg-superficie px-3.5 py-1.5 whitespace-nowrap text-[13px] text-texto-2 shadow-cartao">
                    <MousePointerClick className="size-4 text-primaria-traco" aria-hidden />
                    Arraste uma ação da esquerda para começar
                  </div>
                </Panel>
              ) : null}
            </ReactFlow>
          </CanvasCtx.Provider>
        </div>
        <PainelLateral
          selecionado={selecionado}
          gatilho={gatilho}
          reentrada={reentrada}
          saida={saida}
          refs={refs}
          errosPorNo={errosPorNo}
          aoConfig={atualizarConfig}
          aoRemover={removerNo}
          aoOpcoes={() => setOpcoesAbertas(true)}
        />
      </div>

      <OpcoesSheet
        aberto={opcoesAbertas}
        aoMudarAberto={setOpcoesAbertas}
        reentrada={reentrada}
        aoReentrada={setReentrada}
        saida={saida}
        aoSaida={setSaida}
        gatilhoEtapa={gatilho?.data.config.tipo === 'lead_entrou_etapa'}
      />

      <ConfirmarDialog
        aberto={perguntarSaida}
        aoMudar={(v) => {
          if (v) return
          setPerguntarSaida(false)
          if (blocker.state === 'blocked') blocker.reset()
        }}
        titulo="Sair sem salvar?"
        descricao="As últimas alterações não foram salvas e serão perdidas."
        rotuloConfirmar="Sair sem salvar"
        destrutivo
        aoConfirmar={() => {
          setPerguntarSaida(false)
          // A pessoa escolheu perder o que não salvou: nada mais é enviado (nem a nova tentativa automática).
          salvador.descartar()
          if (blocker.state === 'blocked') blocker.proceed()
        }}
      />
    </div>
  )
}

function maisRecente(a: string | null, b: string | null): string | null {
  if (!a) return b
  if (!b) return a
  return instanteDepois(b, a) ? b : a
}

export function AutomacaoNaoEncontrada() {
  return (
    <EstadoVazio
      className="h-full"
      titulo="Automação não encontrada"
      texto="Ela pode ter sido excluída por outra pessoa."
      acao={
        <Button asChild variant="secundaria">
          <Link to="/automacoes">
            <ChevronLeft /> Voltar
          </Link>
        </Button>
      }
    />
  )
}
