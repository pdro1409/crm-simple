import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import {
  AlertTriangle,
  ArrowLeft,
  MessageSquarePlus,
  PanelRight,
  PanelRightClose,
  UserRoundCheck,
  WifiOff,
} from 'lucide-react'
import { EstadoErro } from '@/components/estado'
import { AvatarMembro } from '@/components/avatar-membro'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Dica } from '@/components/ui/tooltip'
import { formatarTelefone, nomeOuTelefone, rotuloDia } from '@/lib/formato'
import { useFotoLead } from '@/lib/fotos-leads'
import { useRede } from '@/lib/online'
import type { Conexao } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { pode, useEu, useEuObrigatorio } from '../auth/sessao'
import { CAMINHO_CONEXOES } from '../config/secoes'
import { useMapaMembros } from '../config/hooks'
import { useConexoes, useMapaConexoes } from '../conexoes/hooks'
import { useMapaPermissoes } from '../permissoes/hooks'
import { FaixaAgendadas } from '../agendadas/FaixaAgendadas'
import { useCriarAgendada } from '../agendadas/hooks'
import { ChipEtapa } from '../funil/ChipEtapa'
import { useEtapasVisuais } from '../funil/etapas-visuais'
import { useAssinar } from '../perfil/hooks'
import { Bolha } from './Bolha'
import type { AutorAudio } from './PlayerAudio'
import { rotuloNaoLidas, separadorNaoLidas, ultimaDoGrupo } from './agrupamento'
import { BolhaNota } from '../notas/BolhaNota'
import {
  useAoMarcarMencoesLidas,
  useConversasComMencao,
  useEnviarNota,
  useMencionaveis,
  useNotas,
  useNotasTempoReal,
} from '../notas/hooks'
import { montarLinhaDoTempo } from '../notas/linha-tempo'
import { avatarAutor, rotuloAutor, type ContextoAutoria } from './autoria'
import { AvatarAutorBolha } from './AvatarAutorBolha'
import { useAssumidaPorOutro } from './hooks-assumida'
import { useReacoes, useReagir } from './hooks-reacoes'
import { CaixaEnvio } from './CaixaEnvio'
import { useIaCaixa } from '../ia/hooks-ia'
import {
  montarRespondendo,
  ProvedorCitacao,
  resumoMensagem,
  type AutoriaCitacao,
  type ContextoCitacao,
} from './citacao'
import { avisarErro } from '@/lib/api'
import { useMarcarLida, type ConversaDetalhe } from './hooks-conversas'
import { ehTemporaria } from './reconciliar-mensagens'
import { useAbrirConversaContato, useConversasDoLead, useIniciarConversa } from './hooks-iniciar'
import { caminhoFavoritaDe, useAlternarFavorita, useFavoritasFigurinhas } from './hooks-figurinhas'
import { SeletorNumero } from './SeletorNumero'
import { montarOpcoesNumero, type OpcaoNumero } from './seletor-numero'
import { SeloAniversario } from '../ficha/SeloAniversario'
import { useSalvarNoNegocio } from '../negocios/SalvarNoNegocio'
import { TagsCabecalho } from './TagsCabecalho'
import {
  achatarMensagens,
  useEnviarMensagem,
  useMensagens,
  useMensagensTempoReal,
  useReenviar,
  type MensagemVista,
} from './hooks-mensagens'

export function Chat({
  conversa,
  naoLidas,
  painelVisivel,
  aoAlternarPainel,
}: {
  conversa: ConversaDetalhe
  /** `nao_lidas` atual (ver `naoLidasAtuais`); `undefined` enquanto a conversa recarrega ao abrir. */
  naoLidas: number | undefined
  /** Painel do lead à mostra (coluna expandida, ou gaveta aberta). */
  painelVisivel: boolean
  aoAlternarPainel: () => void
}) {
  const eu = useEuObrigatorio()
  const admin = eu.cargo.acessoTotal
  const navegar = useNavigate()
  const { data: conexoes = [] } = useConexoes()
  const mapaConexoes = useMapaConexoes()
  const permissoes = useMapaPermissoes()
  const conversasLead = useConversasDoLead(conversa.lead_id)
  // Número escolhido no seletor que ainda não tem conversa: mostra o chat vazio de "nova conversa".
  const [novaPor, setNovaPor] = useState<string | null>(null)
  const conexao = mapaConexoes.get(novaPor ?? conversa.conexao_id)
  const nome = nomeOuTelefone(conversa.lead.nome, conversa.lead.telefone)
  const foto = useFotoLead(conversa.lead.foto_path)
  const etapa = useEtapasVisuais().get(conversa.lead.etapa_id ?? '')
  const responsavel = useMapaMembros().get(conversa.responsavel_id ?? '')
  const desconectada = conexao && conexao.status !== 'conectado'
  // Bloqueia só quando o usuário deixa de enxergar a conversa (sem acesso total, sem ver_todas no número
  // e não é o responsável). Transferência feita por ele mesmo não conta como "assumida por outra pessoa".
  const { nome: assumidaPor, bloqueada } = useAssumidaPorOutro(conversa, { usuarioId: eu.usuarioId, admin }, permissoes)

  const opcoes = useMemo(() => {
    const doLead = conversasLead.data ?? []
    const comAtual = doLead.some((c) => c.id === conversa.id)
      ? doLead
      : [...doLead, { id: conversa.id, conexao_id: conversa.conexao_id }]
    return montarOpcoesNumero({ conexoes, conversasDoLead: comAtual, permissoes, admin })
  }, [conexoes, conversasLead.data, conversa.id, conversa.conexao_id, permissoes, admin])

  function aoEscolherNumero(o: OpcaoNumero) {
    if (o.acao === 'iniciar') {
      setNovaPor(o.conexaoId)
    } else if (o.acao === 'abrir' && o.conversaId) {
      setNovaPor(null)
      if (o.conversaId !== conversa.id) void navegar(`/mensagens/${o.conversaId}`)
    }
  }

  useMarcarComoLida(conversa.id, naoLidas)
  const favoritas = useFavoritasFigurinhas(pode(eu, 'mensagens.ver'))
  const { mutate: alternarFavorita } = useAlternarFavorita()
  const abrirContato = useAbrirConversaContato(conversa.conexao_id)
  // Volta para a lista com os filtros da URL.
  const { search: busca } = useLocation()
  const caminhosFavoritos = useMemo(() => new Set((favoritas.data ?? []).map((f) => f.midia_path)), [favoritas.data])
  const figurinhas = useMemo<FigurinhasHistorico>(
    () => ({
      favoritas: caminhosFavoritos,
      alternar: (m) => {
        const caminho = caminhoFavoritaDe(m)
        alternarFavorita({ mensagemId: m.id, remover: caminho && caminhosFavoritos.has(caminho) ? caminho : null })
      },
    }),
    [caminhosFavoritos, alternarFavorita],
  )

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex min-h-16 shrink-0 items-center gap-3 border-b border-borda bg-superficie px-2 py-2 md:px-4">
        <Button asChild variant="fantasma" tamanho="icone" className="md:hidden">
          <Link to={{ pathname: '/mensagens', search: busca }} aria-label="Voltar para a lista">
            <ArrowLeft />
          </Link>
        </Button>
        <button type="button" tabIndex={-1} aria-hidden onClick={aoAlternarPainel} className="shrink-0 rounded-full">
          <Avatar nome={nome} semente={conversa.lead_id} src={foto} className="size-12 text-sm" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="@container flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={aoAlternarPainel}
              className="min-w-0 truncate rounded-ui text-left text-base font-semibold pointer-coarse:-my-[11px] pointer-coarse:min-h-11"
              aria-label={`Dados de ${nome}`}
            >
              {nome}
            </button>
            <SeloAniversario dia={conversa.lead.aniversario_dia} mes={conversa.lead.aniversario_mes} />
            {opcoes.some((o) => o.conexaoId === conexao?.id) ? (
              <SeletorNumero opcoes={opcoes} atual={conexao!.id} aoEscolher={aoEscolherNumero} />
            ) : conexao ? (
              <span className="min-w-0 shrink-[10] truncate text-xs text-texto-3">{conexao.nome}</span>
            ) : null}
          </div>
          <div className="mt-0.5 flex min-w-0 items-center gap-2">
            <span className="shrink-0 text-xs tabular-nums text-texto-3">{formatarTelefone(conversa.lead.telefone)}</span>
            {etapa ? <ChipEtapa etapa={etapa} className="shrink-0 max-md:hidden" /> : null}
            {responsavel ? (
              <span className="flex min-w-0 shrink-0 items-center gap-1 text-xs text-texto-2" data-testid="responsavel-cabecalho">
                <AvatarMembro membro={responsavel} className="size-5 text-[9px]" titulo={`Responsável: ${responsavel.nome}`} />
                <span className="max-w-28 truncate max-lg:hidden">{responsavel.usuario_id === eu.usuarioId ? 'Você' : responsavel.nome}</span>
              </span>
            ) : null}
            <TagsCabecalho leadId={conversa.lead_id} />
          </div>
        </div>
        <Dica texto={painelVisivel ? 'Recolher painel' : 'Expandir painel'} lado="bottom">
          <Button
            variant="fantasma"
            tamanho="icone"
            aria-label={painelVisivel ? 'Recolher painel' : 'Expandir painel'}
            aria-expanded={painelVisivel}
            onClick={aoAlternarPainel}
            className={cn(painelVisivel && 'bg-hover text-texto')}
          >
            {painelVisivel ? <PanelRightClose /> : <PanelRight />}
          </Button>
        </Dica>
      </header>
      {desconectada ? (
        <div role="status" className="flex items-center gap-2 border-b border-aviso-borda bg-aviso-suave px-4 py-2 text-[13px] text-aviso-texto">
          <WifiOff className="size-4 shrink-0" aria-hidden />
          <span className="flex-1">
            O número <strong className="font-semibold">{conexao.nome}</strong> está desconectado. As mensagens não serão entregues.
          </span>
          {pode(eu, 'conexoes.gerenciar') ? (
            <Button asChild variant="secundaria" tamanho="sm">
              <Link to={CAMINHO_CONEXOES}>Reconectar</Link>
            </Button>
          ) : null}
        </div>
      ) : null}
      {novaPor ? (
        <NovaConversa key={novaPor} leadId={conversa.lead_id} conexaoId={novaPor} conexao={conexao} />
      ) : (
        <>
          {assumidaPor ? (
            <div role="status" className="flex items-center gap-2 border-b border-borda bg-primaria-suave px-4 py-2 text-[13px] text-primaria-texto">
              <UserRoundCheck className="size-4 shrink-0" aria-hidden />
              Esta conversa foi assumida por {assumidaPor}.
            </div>
          ) : null}
          <FaixaAgendadas key={`ag-${conversa.id}`} conversaId={conversa.id} />
          <Historico
            key={conversa.id}
            conversaId={conversa.id}
            bloqueada={bloqueada}
            podeEnviar={pode(eu, 'mensagens.enviar')}
            podeSalvarNoNegocio={pode(eu, 'negocios.editar')}
            leadId={conversa.lead_id}
            nomeLead={nome}
            euId={eu.usuarioId}
            autor={{ nome, semente: conversa.lead_id, foto }}
            naoLidas={naoLidas}
            figurinhas={figurinhas}
            aoAbrirContato={pode(eu, 'conversas.iniciar') ? (numero) => abrirContato.mutate({ numero }) : undefined}
          />
        </>
      )}
    </div>
  )
}

/** Chat vazio de um número sem conversa com o lead: a primeira mensagem cria a conversa. */
export function NovaConversa({
  leadId,
  conexaoId,
  conexao,
}: {
  leadId: string
  conexaoId: string
  conexao: Pick<Conexao, 'nome' | 'numero' | 'status'> | undefined
}) {
  const iniciar = useIniciarConversa(leadId)
  const assinatura = useAssinar()
  const { data: eu } = useEu()
  // Sem conversa ainda: só o Melhorar (o copiloto precisa de mensagens).
  const ia = useIaCaixa(eu?.usuarioId)
  const { online } = useRede()
  const rotulo = conexao ? [conexao.nome, conexao.numero ? formatarTelefone(conexao.numero) : null].filter(Boolean).join(' · ') : ''
  const motivo = !online
    ? 'Sem conexão com a internet'
    : conexao?.status !== 'conectado'
      ? 'O número está desconectado'
      : iniciar.isPending
        ? 'Iniciando conversa…'
        : undefined

  return (
    <>
      <div role="status" className="flex items-center gap-2 border-b border-borda bg-primaria-suave px-4 py-2 text-[13px] text-primaria-texto">
        <MessageSquarePlus className="size-4 shrink-0" aria-hidden />
        A primeira mensagem inicia a conversa por este número.
      </div>
      <div className="fundo-chat flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-3 py-2">
        <span className="rounded-ui bg-chat-pilula px-3 py-1.5 text-[13px] font-medium text-texto shadow-bolha">
          Nova conversa por {rotulo}
        </span>
        <span className="flex max-w-sm items-center gap-1.5 rounded-ui bg-chat-pilula px-2.5 py-1 text-[11px] text-texto-2 shadow-bolha">
          <AlertTriangle className="size-3 shrink-0" aria-hidden />
          Mensagens iniciadas pelo CRM aumentam o risco de bloqueio do número.
        </span>
      </div>
      <CaixaEnvio
        desabilitado={Boolean(motivo)}
        motivoDesabilitado={motivo}
        assinatura={assinatura}
        ia={eu && pode(eu, 'mensagens.enviar') ? ia : undefined}
        aoEnviarTexto={(texto) =>
          iniciar.mutateAsync({
            conexaoId,
            envio: { tipo: 'texto', texto, assinatura: nomeAssinado(assinatura) },
          })
        }
        aoEnviarArquivo={(arquivo, tipo, legenda) =>
          iniciar.mutate({
            conexaoId,
            envio: { tipo, arquivo, legenda, assinatura: nomeAssinado(assinatura) },
          })
        }
      />
    </>
  )
}

/** Nome para a bolha otimista: só quando a regra da conta assina (a API decide de verdade). */
function nomeAssinado(a: { ligado: boolean; nome: string | null }): string | null {
  return a.ligado ? a.nome : null
}

/**
 * Marca como lida ao abrir: com não lidas ou com menção não lida ao usuário (a API marca as duas).
 * Espera a contagem atual (`naoLidas` definido): marcar antes zeraria o número que o separador ainda vai ler.
 */
function useMarcarComoLida(conversaId: string, naoLidas: number | undefined) {
  const marcar = useMarcarLida()
  const mencionado = useConversasComMencao().has(conversaId)
  const aoMarcarMencoes = useAoMarcarMencoesLidas()
  const ultimo = useRef<string | null>(null)
  const { mutate } = marcar
  useEffect(() => {
    if (naoLidas === undefined) return
    if (naoLidas <= 0 && !mencionado) {
      ultimo.current = null
      return
    }
    const chave = `${conversaId}:${naoLidas}:${mencionado}`
    if (ultimo.current === chave) return
    ultimo.current = chave
    mutate(conversaId, { onSuccess: () => aoMarcarMencoes(conversaId) })
  }, [conversaId, naoLidas, mencionado, mutate, aoMarcarMencoes])
}

/** Favoritas da empresa e a estrela das bolhas de figurinha (só com `mensagens.enviar`). */
export type FigurinhasHistorico = {
  favoritas: ReadonlySet<string>
  alternar: (m: MensagemVista) => void
}

/** Páginas antigas que "ir para a mensagem citada" carrega, no máximo, procurando a original. */
export const LIMITE_PAGINAS_CITACAO = 10
/** Quanto tempo a original fica destacada depois do clique na citação. */
const DESTAQUE_MS = 1600

export function Historico({
  conversaId,
  bloqueada,
  podeEnviar,
  leadId,
  nomeLead,
  euId,
  autor,
  naoLidas,
  figurinhas,
  aoAbrirContato,
  podeSalvarNoNegocio = false,
}: {
  conversaId: string
  bloqueada: boolean
  /** `mensagens.enviar`: sem ela, nada de responder, reagir nem reenviar (a caixa fica só com a nota interna). */
  podeEnviar: boolean
  leadId: string
  nomeLead: string
  euId: string
  /** Lead da conversa, para o player de áudio recebido. */
  autor?: AutorAudio
  /**
   * Não lidas ao abrir a conversa: o separador "N mensagens não lidas" fica antes da primeira delas.
   * `undefined` = contagem ainda não confirmada pelo servidor; o separador espera.
   */
  naoLidas?: number
  /** Estrela das figurinhas (favoritas da empresa). */
  figurinhas?: FigurinhasHistorico
  /** "Abrir conversa" no cartão de contato (cargo com `conversas.iniciar`). */
  aoAbrirContato?: (numero: string, nome: string) => void
  /** `negocios.editar`: "Salvar no negócio" nas mensagens com documento ou imagem. */
  podeSalvarNoNegocio?: boolean
}) {
  const consulta = useMensagens(conversaId)
  // Telefone vazio: o título do negócio sem título cai no nome (já formatado) do lead.
  const salvarNoNegocio = useSalvarNoNegocio({ id: leadId, nome: nomeLead, telefone: '' })
  useMensagensTempoReal(conversaId)
  const { enviar } = useEnviarMensagem(conversaId)
  const reenviar = useReenviar(conversaId)
  const assinatura = useAssinar()
  const criarAgendada = useCriarAgendada(conversaId)
  const reacoes = useReacoes(conversaId)
  const reagir = useReagir(conversaId)
  const membros = useMapaMembros()
  const { online } = useRede()
  const notas = useNotas(conversaId)
  useNotasTempoReal(conversaId)
  const enviarNota = useEnviarNota(conversaId)
  const ia = useIaCaixa(euId, conversaId)
  const [modoNota, setModoNota] = useState(false)
  // Sem `mensagens.enviar` a caixa já abre no modo nota.
  const mencionaveis = useMencionaveis(conversaId, euId, modoNota || !podeEnviar)
  // "Respondendo a": por conversa (o Historico é remontado ao trocar de conversa, e o estado some).
  const [respondendoA, setRespondendoA] = useState<string | null>(null)
  const [destacada, setDestacada] = useState<string | null>(null)
  const [alvoRolagem, setAlvoRolagem] = useState<string | null>(null)

  const mensagens = useMemo(() => achatarMensagens(consulta.data?.pages), [consulta.data])
  const rolagem = useRef<HTMLDivElement>(null)
  const ancora = useRef<{ altura: number; topo: number } | null>(null)
  const pertoDoFim = useRef(true)
  const ultimaId = mensagens[mensagens.length - 1]?.id
  const primeiraId = mensagens[0]?.id

  // Separador de não lidas: guarda o primeiro número atual (a leitura zera `nao_lidas` logo em seguida) e só
  // se fixa quando as mensagens terminam a busca da abertura. Com cache, as mensagens guardadas são de quando
  // se saiu da conversa e o separador cairia no lugar errado. Depois de fixo, não se move com as que chegam.
  const [naoLidasAoAbrir, setNaoLidasAoAbrir] = useState(naoLidas)
  if (naoLidasAoAbrir === undefined && naoLidas !== undefined) setNaoLidasAoAbrir(naoLidas)
  const mensagensAtuais = consulta.isFetchedAfterMount && !consulta.isFetching
  const [naoLidasFixas, setNaoLidasFixas] = useState<{ id: string; quantidade: number } | null | undefined>(undefined)
  if (naoLidasFixas === undefined && naoLidasAoAbrir !== undefined && mensagensAtuais && mensagens.length > 0)
    setNaoLidasFixas(separadorNaoLidas(mensagens, naoLidasAoAbrir))
  const idNaoLidas = naoLidasFixas?.id ?? null
  // Notas internas intercaladas por horário; a nota quebra o bloco do autor (ver `montarLinhaDoTempo`).
  const desde = consulta.hasNextPage ? (mensagens[0]?.criado_em ?? null) : null
  const linha = useMemo(
    () => montarLinhaDoTempo(mensagens, notas.data ?? [], { euId, idNaoLidas, desde }),
    [mensagens, notas.data, euId, idNaoLidas, desde],
  )
  const ultimoItem = linha[linha.length - 1]
  const ultimaChave = ultimoItem ? (ultimoItem.tipo === 'nota' ? `n:${ultimoItem.nota.id}` : ultimoItem.mensagem.id) : undefined

  // Mantém a posição ao carregar mensagens antigas; desce quando chega mensagem nova.
  useLayoutEffect(() => {
    const el = rolagem.current
    if (!el) return
    if (ancora.current) {
      el.scrollTop = el.scrollHeight - ancora.current.altura + ancora.current.topo
      ancora.current = null
      return
    }
    if (pertoDoFim.current) el.scrollTop = el.scrollHeight
  }, [primeiraId, ultimaId, ultimaChave, mensagens.length])

  // Na primeira carga com não lidas, rola até o separador em vez do fim.
  useLayoutEffect(() => {
    if (!idNaoLidas) return
    const sep = rolagem.current?.querySelector<HTMLElement>('[data-separador-nao-lidas]')
    if (!sep?.scrollIntoView) return
    sep.scrollIntoView({ block: 'start' })
    const el = rolagem.current!
    pertoDoFim.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120
  }, [idNaoLidas])

  const { hasNextPage, isFetchingNextPage, fetchNextPage } = consulta
  const porId = useMemo(() => new Map(mensagens.map((m) => [m.id, m])), [mensagens])
  const buscando = useRef(false)

  const irPara = useCallback(
    async (id: string) => {
      if (buscando.current) return
      const naPagina = (paginas: { itens: { id: string }[] }[] | undefined) =>
        Boolean(paginas?.some((p) => p.itens.some((m) => m.id === id)))
      let achou = naPagina(consulta.data?.pages)
      let temMais = hasNextPage
      buscando.current = true
      try {
        // Carrega páginas antigas até achar a original, com limite.
        for (let i = 0; !achou && temMais && i < LIMITE_PAGINAS_CITACAO; i++) {
          pertoDoFim.current = false
          const r = await fetchNextPage()
          achou = naPagina(r.data?.pages)
          temMais = Boolean(r.hasNextPage)
        }
      } finally {
        buscando.current = false
      }
      if (!achou) {
        toast.error('Mensagem original não está mais disponível')
        return
      }
      setAlvoRolagem(id)
    },
    [consulta.data, hasNextPage, fetchNextPage],
  )

  // Rola depois do render que traz a original e a destaca por um instante.
  useEffect(() => {
    if (!alvoRolagem) return
    const el = rolagem.current?.querySelector<HTMLElement>(`[data-mensagem-id="${CSS.escape(alvoRolagem)}"]`)
    if (!el) return
    pertoDoFim.current = false
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    setDestacada(alvoRolagem)
    setAlvoRolagem(null)
  }, [alvoRolagem, mensagens])
  useEffect(() => {
    if (!destacada) return
    const t = setTimeout(() => setDestacada(null), DESTAQUE_MS)
    return () => clearTimeout(t)
  }, [destacada])

  const autoria = useMemo<AutoriaCitacao>(
    () => ({ leadId, nomeLead, euId, nomeMembro: (usuarioId) => membros.get(usuarioId)?.nome ?? null }),
    [leadId, nomeLead, euId, membros],
  )
  // Membros vêm do cache de `useMembros` (uma consulta por conta, não por bolha). Mapa vazio = ainda
  // carregando: a conta tem ao menos um membro, e ninguém deve piscar como "Ex-atendente".
  const contextoAutoria = useMemo<ContextoAutoria>(
    () => ({ euId, nomeMembro: autoria.nomeMembro, membrosCarregados: membros.size > 0 }),
    [euId, autoria, membros],
  )
  const contextoCitacao = useMemo<ContextoCitacao>(
    () => ({ ...autoria, porId, irPara: (id) => void irPara(id), destacada }),
    [autoria, porId, irPara, destacada],
  )
  const citada = respondendoA ? porId.get(respondendoA) : undefined
  const respondendo = citada ? montarRespondendo(citada, autoria) : null
  /** Campos de citação do envio (e da bolha otimista); limpa a faixa. */
  function citarNoEnvio() {
    if (!citada) return {}
    setRespondendoA(null)
    return { respondeA: citada.id, citada: { externoId: citada.externo_id, previa: resumoMensagem(citada) } }
  }

  function aoRolar() {
    const el = rolagem.current
    if (!el) return
    pertoDoFim.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120
    if (el.scrollTop < 80 && hasNextPage && !isFetchingNextPage) {
      ancora.current = { altura: el.scrollHeight, topo: el.scrollTop }
      void fetchNextPage()
    }
  }

  function aoReenviar(m: MensagemVista) {
    if (m.local?.reenviar) m.local.reenviar()
    else reenviar.mutate(m.id)
  }

  function enviarEDescer(f: () => void) {
    pertoDoFim.current = true
    f()
  }

  const motivoBloqueio = bloqueada ? 'Conversa assumida por outra pessoa' : !online ? 'Sem conexão com a internet' : undefined

  return (
    <ProvedorCitacao value={contextoCitacao}>
      <div
        ref={rolagem}
        onScroll={aoRolar}
        className="fundo-chat min-h-0 flex-1 overflow-y-auto px-3 py-2 md:px-[6%]"
        aria-busy={consulta.isPending || undefined}
      >
        {consulta.isPending ? (
          <div className="flex flex-col gap-2 pt-4" aria-label="Carregando mensagens">
            <Skeleton className="h-9 w-2/5 rounded-ui bg-bolha-entrada/70" />
            <Skeleton className="ml-auto h-9 w-1/3 rounded-ui bg-bolha-saida/80" />
            <Skeleton className="h-16 w-1/2 rounded-ui bg-bolha-entrada/70" />
            <Skeleton className="ml-auto h-9 w-1/4 rounded-ui bg-bolha-saida/80" />
          </div>
        ) : consulta.isError ? (
          <div className="flex h-full items-center justify-center">
            <div className="rounded-cartao bg-superficie px-2 shadow-cartao">
              <EstadoErro texto="Não foi possível carregar as mensagens." aoTentar={() => void consulta.refetch()} className="py-6" />
            </div>
          </div>
        ) : linha.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <span className="rounded-ui bg-chat-pilula px-3 py-1.5 text-xs text-texto-2 shadow-bolha">Sem mensagens nesta conversa.</span>
          </div>
        ) : (
          <div className="mx-auto flex max-w-5xl flex-col pb-2">
            <div className="flex h-8 items-center justify-center">
              {isFetchingNextPage ? (
                <Spinner rotulo="Carregando mensagens anteriores" />
              ) : !hasNextPage ? (
                <span className="rounded-ui bg-chat-pilula px-2.5 py-1 text-[11px] text-texto-2 shadow-bolha">Início da conversa</span>
              ) : null}
            </div>
            {linha.map((item) => {
              if (item.tipo === 'nota') {
                return (
                  <Fragment key={`nota-${item.nota.id}`}>
                    {item.novoDia ? <SeparadorDia data={item.nota.criado_em} /> : null}
                    <BolhaNota nota={item.nota} membros={membros} />
                  </Fragment>
                )
              }
              const { mensagem: m, novoDia, posicao } = item
              const ultima = ultimaDoGrupo(posicao)
              const saida = m.direcao === 'saida'
              const avatar = saida && ultima ? avatarAutor(m, contextoAutoria) : null
              return (
                <Fragment key={m.id}>
                  {novoDia ? <SeparadorDia data={m.criado_em} /> : null}
                  {naoLidasFixas && m.id === naoLidasFixas.id ? (
                    <div
                      className="-mx-3 my-3 flex justify-center bg-chat-pilula/60 py-1 md:-mx-[6%]"
                      role="separator"
                      aria-label={rotuloNaoLidas(naoLidasFixas.quantidade)}
                      data-separador-nao-lidas
                    >
                      <span className="rounded-full bg-superficie px-3 py-1 text-xs font-semibold text-primaria-texto shadow-bolha">
                        {rotuloNaoLidas(naoLidasFixas.quantidade)}
                      </span>
                    </div>
                  ) : null}
                  <Bolha
                    mensagem={m}
                    aoReenviar={podeEnviar ? aoReenviar : undefined}
                    posicao={posicao}
                    avatar={saida ? (avatar ? <AvatarAutorBolha autor={avatar} membros={membros} /> : null) : undefined}
                    autor={autor}
                    autoria={saida && ultima ? rotuloAutor(m, contextoAutoria) : null}
                    reacoes={reacoes.get(m.id)}
                    aoReagir={bloqueada || !podeEnviar ? undefined : (emoji) => reagir.mutate({ mensagemId: m.id, emoji })}
                    aoResponder={bloqueada || !podeEnviar || ehTemporaria(m.id) ? undefined : () => setRespondendoA(m.id)}
                    favorita={m.tipo === 'figurinha' && Boolean(figurinhas?.favoritas.has(caminhoFavoritaDe(m) ?? ''))}
                    aoFavoritar={podeEnviar && figurinhas && m.tipo === 'figurinha' ? () => figurinhas.alternar(m) : undefined}
                    aoAbrirContato={m.tipo === 'contato' ? aoAbrirContato : undefined}
                    aoSalvarNoNegocio={podeSalvarNoNegocio ? () => salvarNoNegocio.iniciar(m.id) : undefined}
                  />
                </Fragment>
              )
            })}
          </div>
        )}
      </div>
      <CaixaEnvio
        desabilitado={Boolean(motivoBloqueio)}
        motivoDesabilitado={motivoBloqueio}
        assinatura={assinatura}
        respondendo={respondendo}
        aoCancelarResposta={() => setRespondendoA(null)}
        ia={podeEnviar ? ia : undefined}
        aoEnviarTexto={(texto) =>
          enviarEDescer(() =>
            enviar({ tipo: 'texto', texto, assinatura: nomeAssinado(assinatura), ...citarNoEnvio() }),
          )
        }
        aoEnviarArquivo={(arquivo, tipo, legenda) =>
          enviarEDescer(() =>
            enviar({
              tipo,
              arquivo,
              legenda,
              assinatura: nomeAssinado(assinatura),
              ...citarNoEnvio(),
            }),
          )
        }
        aoAgendar={podeEnviar ? ({ texto, quando, anexo }) => criarAgendada.mutateAsync({ texto, quando, anexo }) : undefined}
        aoEnviarFigurinha={
          podeEnviar ? (f) => enviarEDescer(() => enviar({ tipo: 'figurinha', ...f, ...citarNoEnvio() })) : undefined
        }
        nota={{
          soNota: !podeEnviar,
          mencionaveis,
          aoMudarModo: setModoNota,
          aoEnviar: (texto, mencoes) => {
            pertoDoFim.current = true
            const envio = enviarNota.mutateAsync({ texto, mencoes })
            envio.then(
              (r) => avisarIgnoradas(r.mencoesIgnoradas, membros),
              (e: unknown) => avisarErro(e),
            )
            return envio
          },
        }}
      />
      {podeSalvarNoNegocio ? salvarNoNegocio.dialogos : null}
    </ProvedorCitacao>
  )
}

function SeparadorDia({ data }: { data: string }) {
  return (
    <div className="sticky top-1 z-10 my-3 flex justify-center" role="separator" aria-label={rotuloDia(data)}>
      <span className="rounded-full bg-chat-pilula px-3.5 py-1.5 text-xs font-semibold text-texto shadow-bolha">{rotuloDia(data)}</span>
    </div>
  )
}

/** Menção de quem não vê a conversa: a API ignora e devolve os ids. */
function avisarIgnoradas(ids: readonly string[], membros: ReadonlyMap<string, { nome: string }>) {
  for (const id of ids) {
    const nome = membros.get(id)?.nome ?? 'Esse membro'
    toast.warning(`${nome} não vê esta conversa e não foi avisado`)
  }
}
