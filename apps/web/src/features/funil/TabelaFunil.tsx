import { useEffect, useMemo, useRef } from 'react'
import { SearchX, Users } from 'lucide-react'
import { EstadoErro, EstadoVazio } from '@/components/estado'
import { Button } from '@/components/ui/button'
import { useFotosLeads } from '@/lib/fotos-leads'
import { useMidiaQuery } from '@/lib/midia-query'
import { deduplicarPorId } from '@/lib/utils'
import { useMapaMembros } from '../config/hooks'
import { useMapaConexoes } from '../conexoes/hooks'
import { CartoesLeads } from '../leads/CartoesLeads'
import { formatarNumero } from '../leads/filtros'
import { TabelaLeads, type AcoesLinha, type MapasLeads } from '../leads/TabelaLeads'
import { useMapaTags } from '../tags/hooks'
import { temFiltro, type FiltrosQuadro, type OrdemQuadro } from './filtros-funil'
import { useMapaEtapas } from './hooks-funis'
import { useLeadsTabela } from './hooks-quadro'

/**
 * Visão Tabela: a tabela da tela Leads (cartões no celular) com os leads do funil aberto, a mesma
 * busca, filtros, intervalo e ordem do quadro, e a coluna Etapa em pílula. Paginação infinita:
 * a próxima página carrega quando o fim da lista aparece (ou pelo botão).
 */
export function TabelaFunil({
  funilId,
  filtros,
  ordem,
  acoes,
  aoAbrir,
  aoTotal,
  aoLimparFiltros,
}: {
  funilId: string
  filtros: FiltrosQuadro
  ordem: OrdemQuadro
  acoes: AcoesLinha
  /** Abre a ficha do lead. */
  aoAbrir: (leadId: string) => void
  /** Total com os filtros (para o "N de M leads"); `null` enquanto carrega. */
  aoTotal: (total: number | null) => void
  aoLimparFiltros: () => void
}) {
  const consulta = useLeadsTabela(funilId, filtros, ordem)
  const celular = useMidiaQuery('(max-width: 767px)')
  const itens = useMemo(() => deduplicarPorId(consulta.data?.pages.flatMap((p) => p.itens) ?? []), [consulta.data])
  const fotos = useFotosLeads(itens.map((l) => l.foto_path))
  const mapas: MapasLeads = {
    etapas: useMapaEtapas(),
    tags: useMapaTags(),
    membros: useMapaMembros(),
    conexoes: useMapaConexoes(),
    fotos,
  }
  const total = consulta.data?.pages[0]?.total ?? null
  const confirmado = consulta.isPlaceholderData || consulta.isError ? null : total

  useEffect(() => {
    aoTotal(confirmado)
  }, [aoTotal, confirmado])

  // Fim da lista visível → próxima página.
  const fim = useRef<HTMLDivElement>(null)
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = consulta
  useEffect(() => {
    const el = fim.current
    if (!el || !hasNextPage || typeof IntersectionObserver === 'undefined') return
    const obs = new IntersectionObserver(
      (entradas) => {
        if (entradas.some((e) => e.isIntersecting) && !isFetchingNextPage) void fetchNextPage()
      },
      { rootMargin: '200px' },
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])

  if (consulta.isError && !consulta.data) {
    return <EstadoErro texto="Não foi possível carregar os leads." aoTentar={() => void consulta.refetch()} />
  }
  if (consulta.data && total === 0) {
    return temFiltro(filtros) ? (
      <EstadoVazio
        icone={<SearchX />}
        titulo="Nenhum lead encontrado"
        acao={
          <Button variant="secundaria" tamanho="sm" onClick={aoLimparFiltros}>
            Limpar filtros
          </Button>
        }
      />
    ) : (
      <EstadoVazio
        icone={<Users />}
        titulo="Nenhum lead neste funil ainda"
        texto="Leads entram aqui quando mandam mensagem para uma conexão ligada a este funil."
      />
    )
  }

  const trocando = consulta.isPlaceholderData && consulta.isFetching
  const restantes = total !== null ? Math.max(0, total - itens.length) : null
  const props = {
    itens,
    mapas,
    carregando: consulta.isPending,
    modo: 'funil' as const,
    className: trocando ? 'opacity-60 transition-opacity' : undefined,
    aoAbrir,
  }

  return (
    <div
      aria-busy={consulta.isPending || trocando}
      className="h-full overflow-auto bg-superficie [&>[data-slot=table-container]]:overflow-visible"
    >
      {celular ? <CartoesLeads {...props} /> : <TabelaLeads {...props} acoes={acoes} />}
      <div ref={fim} className="flex justify-center px-4 py-3">
        {hasNextPage ? (
          <Button variant="secundaria" tamanho="sm" carregando={isFetchingNextPage} onClick={() => void fetchNextPage()}>
            {restantes ? `Carregar mais (${formatarNumero(restantes)} restantes)` : 'Carregar mais'}
          </Button>
        ) : null}
      </div>
    </div>
  )
}
