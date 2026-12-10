import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Inbox, SearchX, Smartphone } from 'lucide-react'
import { EstadoErro, EstadoVazio } from '@/components/estado'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { useFotosLeads } from '@/lib/fotos-leads'
import type { Tag } from '@/lib/tipos'
import { deduplicarPorId } from '@/lib/utils'
import { CAMINHO_CONEXOES } from '../config/secoes'
import { useConexoes } from '../conexoes/hooks'
import { useMapaTags, useTags } from '../tags/hooks'
import { contarFiltros, limparFiltros, type FiltrosInbox as Filtros } from './filtros'
import { FiltrosInbox, type OpcoesFiltrosInbox } from './FiltrosInbox'
import { useConversas, useConversasTempoReal } from './hooks-conversas'
import { ItemConversa } from './ItemConversa'
import { useConversasComMencao } from '../notas/hooks'
import { useEtapasVisuais } from '../funil/etapas-visuais'
import { useFunis } from '../funil/hooks-funis'
import { useMapaMembros, useMembros } from '../config/hooks'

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
  conversaSelecionada,
  filtros,
  aoMudarFiltros,
}: {
  usuarioId: string
  /** Gerencia Conexões: o vazio leva para lá. */
  podeConectar: boolean
  /** `conversas.ver_todas`: filtro por qualquer atendente. */
  podeVerTodas: boolean
  conversaSelecionada?: string
  filtros: Filtros
  aoMudarFiltros: (f: Filtros) => void
}) {
  // A busca já chega com a espera de 300 ms do campo.
  const consulta = useConversas(filtros, usuarioId)
  useConversasTempoReal()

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
  const mapaTags = useMapaTags()
  const etapas = useEtapasVisuais()
  const membros = useMapaMembros()
  const comMencao = useConversasComMencao()
  const agora = useAgora()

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
      <div className="flex h-14 shrink-0 items-center px-4 pt-1">
        <h1 className="text-lg font-semibold tracking-tight">Mensagens</h1>
      </div>
      <FiltrosInbox filtros={filtros} aoMudar={aoMudarFiltros} opcoes={opcoes} podeVerTodas={podeVerTodas} />
      <div className="min-h-0 flex-1 overflow-y-auto border-t border-borda">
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
          ) : filtros.aba === 'minhas' ? (
            <EstadoVazio
              icone={<Inbox />}
              titulo="Nenhuma conversa com você"
              acao={
                <Button variant="secundaria" tamanho="sm" onClick={() => aoMudarFiltros({ ...filtros, aba: 'todas' })}>
                  Ver todas
                </Button>
              }
            />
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
                  etapa={c.lead.etapa_id ? etapas.get(c.lead.etapa_id) : null}
                  responsavel={c.responsavel_id ? membros.get(c.responsavel_id) : null}
                  principal={c.lead.responsavel_id ? membros.get(c.lead.responsavel_id) : null}
                  mencionado={comMencao.has(c.id)}
                  foto={c.lead.foto_path ? fotos.get(c.lead.foto_path) : null}
                  tags={c.lead.lead_tags.map((lt) => mapaTags.get(lt.tag_id)).filter((t): t is Tag => Boolean(t))}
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
