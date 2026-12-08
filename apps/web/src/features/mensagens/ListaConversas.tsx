import { useEffect, useMemo, useRef, useState } from 'react'
import { Inbox } from 'lucide-react'
import { EstadoErro, EstadoVazio } from '@/components/estado'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import type { Tag } from '@/lib/tipos'
import { deduplicarPorId } from '@/lib/utils'
import { useConexoes } from '../conexoes/hooks'
import { useMapaTags, useTags } from '../tags/hooks'
import { filtrosAtivos, FILTROS_INICIAIS, type FiltrosInbox as Filtros } from './filtros'
import { FiltrosInbox } from './FiltrosInbox'
import { useConversas, useConversasTempoReal } from './hooks-conversas'
import { ItemConversa } from './ItemConversa'

function useAgora(intervalo = 60_000) {
  const [agora, setAgora] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setAgora(new Date()), intervalo)
    return () => clearInterval(t)
  }, [intervalo])
  return agora
}

function useDebounce<T>(valor: T, ms: number): T {
  const [v, setV] = useState(valor)
  useEffect(() => {
    const t = setTimeout(() => setV(valor), ms)
    return () => clearTimeout(t)
  }, [valor, ms])
  return v
}

export function ListaConversas({
  usuarioId,
  conversaSelecionada,
  filtros,
  aoMudarFiltros,
}: {
  usuarioId: string
  conversaSelecionada?: string
  filtros: Filtros
  aoMudarFiltros: (f: Filtros) => void
}) {
  const busca = useDebounce(filtros.busca, 300)
  const filtrosConsulta = useMemo(() => ({ ...filtros, busca }), [filtros, busca])
  const consulta = useConversas(filtrosConsulta, usuarioId)
  useConversasTempoReal()

  const { data: conexoes = [] } = useConexoes()
  const { data: tags = [] } = useTags()
  const mapaTags = useMapaTags()
  const agora = useAgora()

  const conversas = useMemo(() => deduplicarPorId(consulta.data?.pages.flat() ?? []), [consulta.data])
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
      <FiltrosInbox filtros={filtros} aoMudar={aoMudarFiltros} conexoes={conexoes} tags={tags} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        {consulta.isPending ? (
          <ul aria-label="Carregando conversas">
            {Array.from({ length: 8 }, (_, i) => (
              <li key={i} className="flex gap-3 border-b border-borda px-3 py-3">
                <Skeleton className="size-9 rounded-full" />
                <div className="flex flex-1 flex-col gap-2">
                  <Skeleton className="h-3.5 w-2/3" />
                  <Skeleton className="h-3 w-full" />
                </div>
              </li>
            ))}
          </ul>
        ) : consulta.isError ? (
          <EstadoErro texto="Não foi possível carregar as conversas." aoTentar={() => void consulta.refetch()} />
        ) : conversas.length === 0 ? (
          filtrosAtivos(filtros) ? (
            <EstadoVazio
              titulo="Nada encontrado"
              texto="Nenhuma conversa com esses filtros."
              acao={
                <Button variant="secundaria" tamanho="sm" onClick={() => aoMudarFiltros(FILTROS_INICIAIS)}>
                  Limpar filtros
                </Button>
              }
            />
          ) : (
            <EstadoVazio
              icone={<Inbox />}
              titulo="Nenhuma conversa ainda"
              texto="Assim que alguém mandar mensagem para uma conexão, ela aparece aqui."
            />
          )
        ) : (
          <>
            <ul>
              {conversas.map((c) => (
                <ItemConversa
                  key={c.id}
                  conversa={c}
                  selecionada={c.id === conversaSelecionada}
                  agora={agora}
                  tags={c.lead.lead_tags.map((lt) => mapaTags.get(lt.tag_id)).filter((t): t is Tag => Boolean(t))}
                />
              ))}
            </ul>
            <div ref={sentinela} className="flex justify-center py-3">
              {isFetchingNextPage ? (
                <Spinner />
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
