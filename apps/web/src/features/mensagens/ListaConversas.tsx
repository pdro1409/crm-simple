import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { CheckCheck, CircleCheck, Inbox, SearchX, Smartphone } from 'lucide-react'
import { EstadoErro, EstadoVazio } from '@/components/estado'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { MenuItem } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { avisarErro } from '@/lib/api'
import { useFotosLeads } from '@/lib/fotos-leads'
import { deduplicarPorId } from '@/lib/utils'
import { CAMINHO_CONEXOES } from '../config/secoes'
import { useConexoes } from '../conexoes/hooks'
import { useTags } from '../tags/hooks'
import { PopoverAgendadas } from '../agendadas/PopoverAgendadas'
import { MAX_FINALIZAR_EM_MASSA, useFinalizarEmMassa } from '../atendimento/hooks'
import { abaFinalizavel, escopoSeAplica, ORDEM_ABAS, ROTULO_ABA, VAZIO_ABA } from './abas-atendimento'
import { BotaoNovaConversa } from './BotaoNovaConversa'
import { contarFiltros, limparFiltros, type FiltrosInbox as Filtros } from './filtros'
import { FiltrosInbox, type OpcoesFiltrosInbox } from './FiltrosInbox'
import {
  idsDaAba,
  useContadoresAbas,
  useConversas,
  useConversasTempoReal,
  useMarcarTodasLidas,
} from './hooks-conversas'
import { ItemConversa } from './ItemConversa'
import { useFunis } from '../funil/hooks-funis'
import { useMembros } from '../config/hooks'

function useAgora(intervalo = 60_000) {
  const [agora, setAgora] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setAgora(new Date()), intervalo)
    return () => clearInterval(t)
  }, [intervalo])
  return agora
}

export function ListaConversas({
  usuarioId,
  podeConectar,
  podeVerTodas,
  admin = false,
  podeIniciar = false,
  conversaSelecionada,
  filtros,
  aoMudarFiltros,
}: {
  usuarioId: string
  /** Gerencia Conexões: o vazio leva para lá. */
  podeConectar: boolean
  /** `conversas.ver_todas`: filtro por qualquer atendente e escopo "Todas". */
  podeVerTodas: boolean
  /** Acesso total: "Finalizar todas desta aba". */
  admin?: boolean
  /** `conversas.iniciar`: botão de nova conversa. */
  podeIniciar?: boolean
  conversaSelecionada?: string
  filtros: Filtros
  aoMudarFiltros: (f: Filtros) => void
}) {
  // A busca já chega com a espera de 300 ms do campo.
  const consulta = useConversas(filtros, usuarioId)
  const contadores = useContadoresAbas(filtros, usuarioId)
  useConversasTempoReal()
  const qc = useQueryClient()
  const marcarLidas = useMarcarTodasLidas(filtros, usuarioId)
  const finalizarEmMassa = useFinalizarEmMassa()
  // "Finalizar todas desta aba": os ids (abertas ou em espera) vêm antes do diálogo, que mostra quantas são.
  const [aFinalizar, setAFinalizar] = useState<{ ids: string[]; mais: boolean } | null>(null)
  const [buscandoIds, setBuscandoIds] = useState(false)

  const { data: conexoes = [] } = useConexoes()
  // Com mais de um número, cada item diz por qual número é a conversa (o mesmo lead pode aparecer duas vezes).
  const nomesConexao = useMemo(
    () => (conexoes.length > 1 ? new Map(conexoes.map((cx) => [cx.id, cx.nome])) : null),
    [conexoes],
  )
  const { data: tags = [] } = useTags()
  const { data: funis = [] } = useFunis()
  const { data: listaMembros = [] } = useMembros()
  const opcoes = useMemo<OpcoesFiltrosInbox>(
    () => ({ membros: listaMembros, funis, conexoes, tags }),
    [listaMembros, funis, conexoes, tags],
  )
  const agora = useAgora()
  const totalAba = contadores.data?.[filtros.aba]
  const quantasFinalizar = aFinalizar?.ids.length ?? 0

  /** Busca as abertas ou em espera da aba (uma a mais que o teto, para saber se sobra) e abre a confirmação. */
  async function prepararFinalizar() {
    setBuscandoIds(true)
    let ids: string[]
    try {
      ids = await idsDaAba(qc, filtros, usuarioId, { limite: MAX_FINALIZAR_EM_MASSA + 1, soFinalizaveis: true })
    } catch (e) {
      avisarErro(e)
      return
    } finally {
      setBuscandoIds(false)
    }
    if (ids.length === 0) {
      toast.info('Nenhuma conversa aberta ou em espera nesta aba.')
      return
    }
    setAFinalizar({ ids: ids.slice(0, MAX_FINALIZAR_EM_MASSA), mais: ids.length > MAX_FINALIZAR_EM_MASSA })
  }

  function finalizarTodas() {
    if (!aFinalizar) return
    finalizarEmMassa.mutate(aFinalizar.ids, { onSuccess: () => setAFinalizar(null) })
  }

  const itensMais = (
    <>
      <MenuItem
        disabled={marcarLidas.isPending}
        onSelect={() =>
          marcarLidas.mutate(undefined, {
            onSuccess: (n) =>
              toast.success(n === 0 ? 'Nenhuma conversa com não lidas' : n === 1 ? '1 conversa marcada como lida' : `${n} conversas marcadas como lidas`),
          })
        }
      >
        <CheckCheck /> Marcar todas como lidas
      </MenuItem>
      {admin && abaFinalizavel(filtros.aba) ? (
        <MenuItem disabled={!totalAba || buscandoIds} onSelect={() => void prepararFinalizar()}>
          <CircleCheck /> Finalizar todas desta aba
        </MenuItem>
      ) : null}
    </>
  )
  // Primeira vez (nenhuma conversa em aba nenhuma, sem filtro): o vazio que leva a Conexões.
  const semNenhuma =
    contadores.data !== undefined && ORDEM_ABAS.every((a) => (contadores.data?.[a] ?? 0) === 0)

  const conversas = useMemo(() => deduplicarPorId(consulta.data?.pages.flat() ?? []), [consulta.data])
  const fotos = useFotosLeads(conversas.map((c) => c.lead.foto_path))
  const sentinela = useRef<HTMLDivElement>(null)
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = consulta

  useEffect(() => {
    const el = sentinela.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const obs = new IntersectionObserver((entradas) => {
      if (entradas[0]?.isIntersecting && hasNextPage && !isFetchingNextPage) void fetchNextPage()
    })
    obs.observe(el)
    return () => obs.disconnect()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])

  return (
    <div className="flex h-full min-h-0 flex-col">
      <h1 className="sr-only">Mensagens</h1>
      <FiltrosInbox
        filtros={filtros}
        aoMudar={aoMudarFiltros}
        opcoes={opcoes}
        podeVerTodas={podeVerTodas}
        contadores={contadores.data}
        acoesBusca={
          <>
            <PopoverAgendadas />
            {podeIniciar ? <BotaoNovaConversa /> : null}
          </>
        }
        itensMais={itensMais}
      />
      <ConfirmarDialog
        aberto={aFinalizar !== null}
        aoMudar={(aberto) => {
          if (!aberto) setAFinalizar(null)
        }}
        titulo={`Finalizar ${quantasFinalizar === 1 ? '1 conversa' : `${quantasFinalizar} conversas`}?`}
        descricao={
          <>
            As conversas abertas ou em espera de {ROTULO_ABA[filtros.aba]}
            {contarFiltros(filtros) || filtros.busca.trim() ? ', com os filtros atuais,' : ''} serão finalizadas.
            {aFinalizar?.mais ? ` Vão as ${MAX_FINALIZAR_EM_MASSA} mais recentes; repita para o resto.` : ''}
          </>
        }
        rotuloConfirmar="Finalizar"
        carregando={finalizarEmMassa.isPending}
        aoConfirmar={finalizarTodas}
      />
      <div className="relative min-h-0 flex-1 overflow-y-auto border-t border-borda" role="tabpanel" aria-label={ROTULO_ABA[filtros.aba]}>
        {consulta.isPending ? (
          <ul aria-label="Carregando conversas" aria-busy="true">
            {Array.from({ length: 8 }, (_, i) => (
              <li key={i} className="flex items-center gap-3 pl-3">
                <Skeleton className="size-12 shrink-0 rounded-full" />
                <div className="flex flex-1 flex-col gap-2 border-b border-borda py-[18px] pr-3">
                  <div className="flex justify-between gap-6">
                    <Skeleton className="h-3.5 w-1/2" />
                    <Skeleton className="h-3 w-9" />
                  </div>
                  <Skeleton className="h-3 w-4/5" />
                </div>
              </li>
            ))}
          </ul>
        ) : consulta.isError ? (
          <EstadoErro texto="Não foi possível carregar as conversas." aoTentar={() => void consulta.refetch()} />
        ) : conversas.length === 0 ? (
          contarFiltros(filtros) > 0 || filtros.busca.trim() ? (
            <EstadoVazio
              icone={<SearchX />}
              titulo="Nenhuma conversa com esses filtros"
              acao={
                <Button variant="secundaria" tamanho="sm" onClick={() => aoMudarFiltros(limparFiltros(filtros))}>
                  Limpar filtros
                </Button>
              }
            />
          ) : filtros.escopo === 'minhas' && escopoSeAplica(filtros.aba) ? (
            <EstadoVazio
              icone={<Inbox />}
              titulo="Nenhuma conversa com você"
              acao={
                podeVerTodas ? (
                  <Button variant="secundaria" tamanho="sm" onClick={() => aoMudarFiltros({ ...filtros, escopo: 'todas' })}>
                    Ver todas
                  </Button>
                ) : undefined
              }
            />
          ) : !semNenhuma ? (
            <EstadoVazio icone={<Inbox />} titulo={VAZIO_ABA[filtros.aba]} />
          ) : podeConectar ? (
            <EstadoVazio
              icone={<Inbox />}
              titulo="Nenhuma conversa ainda."
              texto="Conecte um número em Configurações › Conexões. Quando alguém escrever para ele, a conversa aparece aqui."
              acao={
                <Button asChild tamanho="sm">
                  <Link to={CAMINHO_CONEXOES}>
                    <Smartphone /> Ir para Conexões
                  </Link>
                </Button>
              }
            />
          ) : (
            <EstadoVazio
              icone={<Inbox />}
              titulo="Nenhuma conversa ainda."
              texto="Quando alguém escrever para um número da empresa, a conversa aparece aqui."
            />
          )
        ) : (
          <>
            <ul aria-label="Conversas">
              {conversas.map((c) => (
                <ItemConversa
                  key={c.id}
                  conversa={c}
                  selecionada={c.id === conversaSelecionada}
                  agora={agora}
                  numero={nomesConexao?.get(c.conexao_id) ?? null}
                  foto={c.lead.foto_path ? fotos.get(c.lead.foto_path) : null}
                />
              ))}
            </ul>
            <div ref={sentinela} className="flex h-14 items-center justify-center">
              {isFetchingNextPage ? (
                <Spinner rotulo="Carregando mais conversas" />
              ) : hasNextPage ? (
                <Button variant="fantasma" tamanho="sm" onClick={() => void fetchNextPage()}>
                  Carregar mais
                </Button>
              ) : null}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
