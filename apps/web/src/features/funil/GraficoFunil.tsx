import { useEffect, useMemo } from 'react'
import { ArrowDown, ChartBar, SearchX } from 'lucide-react'
import { EstadoErro, EstadoVazio } from '@/components/estado'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Dica } from '@/components/ui/tooltip'
import { formatarNumero } from '../leads/filtros'
import { formatarBRL } from '../negocios/formato'
import { temFiltro, type FiltrosQuadro } from './filtros-funil'
import { useContagensEtapas, useSomaColuna } from './hooks-quadro'
import { formatarTaxa, linhasGrafico } from './grafico'
import type { EtapaComCor } from './Quadro'

const negocios = (n: number) => `${formatarNumero(n)} ${n === 1 ? 'negócio' : 'negócios'}`

/**
 * Visão Gráfico: negócios por etapa em barras horizontais (cor da etapa), contagem e soma em R$ na ponta e,
 * entre uma etapa e a seguinte, a taxa de passagem. Respeita busca, filtros e intervalo. Sem biblioteca: CSS puro.
 */
export function GraficoFunil({
  etapas,
  filtros,
  aoTotal,
  aoLimparFiltros,
}: {
  etapas: EtapaComCor[]
  filtros: FiltrosQuadro
  /** Soma das etapas (para o "N de M negócios"); `null` enquanto carrega. */
  aoTotal: (total: number | null) => void
  aoLimparFiltros: () => void
}) {
  const ids = useMemo(() => etapas.map((e) => e.id), [etapas])
  const consulta = useContagensEtapas(ids, filtros)
  const linhas = useMemo(() => (consulta.data ? linhasGrafico(etapas, consulta.data) : null), [etapas, consulta.data])
  const soma = linhas ? linhas.reduce((s, l) => s + l.total, 0) : null
  const confirmada = consulta.isPlaceholderData ? null : soma

  useEffect(() => {
    aoTotal(confirmada)
  }, [aoTotal, confirmada])

  if (consulta.isError && !consulta.data) {
    return <EstadoErro texto="Não foi possível carregar o gráfico." aoTentar={() => void consulta.refetch()} />
  }
  if (!linhas) return <GraficoEsqueleto linhas={Math.max(etapas.length, 3)} />
  if (soma === 0) {
    return temFiltro(filtros) ? (
      <EstadoVazio
        icone={<SearchX />}
        titulo="Nenhum negócio encontrado"
        acao={
          <Button variant="secundaria" tamanho="sm" onClick={aoLimparFiltros}>
            Limpar filtros
          </Button>
        }
      />
    ) : (
      <EstadoVazio icone={<ChartBar />} titulo="Nenhum negócio neste funil" />
    )
  }

  const maximo = Math.max(...linhas.map((l) => l.total), 1)
  return (
    <div className="h-full overflow-y-auto">
      <section
        aria-label="Negócios por etapa"
        className="mx-4 my-4 max-w-4xl rounded-ui border border-borda bg-superficie p-5 lg:mx-6"
        aria-busy={consulta.isFetching || undefined}
      >
        <header className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-sm font-semibold uppercase tracking-wide">Negócios por etapa</h2>
          <p className="text-xs text-texto-3">Passagem = próxima etapa ÷ esta etapa</p>
        </header>
        <ol className="flex flex-col">
          {linhas.map((l, i) => {
            const proxima = linhas[i + 1]
            const largura = l.total > 0 ? `max(${(l.total / maximo) * 100}%, 4px)` : '0px'
            const parte = soma ? l.total / soma : 0
            return (
              <li key={l.etapa.id} className="flex flex-col">
                <div className="grid grid-cols-[minmax(96px,200px)_1fr] items-center gap-3 max-sm:grid-cols-1 max-sm:gap-1.5">
                  <span className="flex min-w-0 items-center gap-2 text-[13px] font-medium">
                    <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: l.etapa.corCss }} />
                    <span className="truncate" title={l.etapa.nome}>
                      {l.etapa.nome}
                    </span>
                  </span>
                  <div className="flex min-w-0 items-center gap-2">
                    <div className="flex h-8 min-w-0 flex-1 items-center">
                      <Dica texto={`${l.etapa.nome}: ${negocios(l.total)} (${formatarTaxa(parte)} do total)`} lado="top">
                        <div
                          role="img"
                          tabIndex={0}
                          aria-label={`${l.etapa.nome}: ${negocios(l.total)}`}
                          // Barra fina (24 px), ponta arredondada e base reta; alvo de hover com a altura da linha.
                          className="flex h-8 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
                          style={{ width: largura }}
                        >
                          <span className="block h-6 w-full rounded-r-[4px]" style={{ backgroundColor: l.etapa.corCss }} />
                        </div>
                      </Dica>
                      <span className="ml-2 shrink-0 text-[13px] font-semibold tabular-nums text-texto">
                        {formatarNumero(l.total)}
                      </span>
                      <SomaEtapa etapaId={l.etapa.id} filtros={filtros} />
                    </div>
                  </div>
                </div>
                {proxima ? (
                  <p className="flex items-center gap-1 py-1 pl-0.5 text-xs text-texto-2" data-passagem={l.etapa.id}>
                    <ArrowDown className="size-3.5 text-texto-3" aria-hidden />
                    <span className="sr-only">
                      Passagem de {l.etapa.nome} para {proxima.etapa.nome}:{' '}
                    </span>
                    <span className="tabular-nums">{formatarTaxa(l.taxa)}</span>
                  </p>
                ) : null}
              </li>
            )
          })}
        </ol>
      </section>
    </div>
  )
}

function GraficoEsqueleto({ linhas }: { linhas: number }) {
  return (
    <div className="mx-4 my-4 max-w-4xl rounded-ui border border-borda bg-superficie p-5 lg:mx-6" role="status" aria-label="Carregando gráfico">
      <Skeleton className="mb-5 h-4 w-32" />
      <div className="flex flex-col gap-4">
        {Array.from({ length: linhas }, (_, i) => (
          <div key={i} className="grid grid-cols-[minmax(96px,200px)_1fr] items-center gap-3">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-6 rounded-l-none rounded-r-[4px]" style={{ width: `${90 - i * 12}%` }} />
          </div>
        ))}
      </div>
    </div>
  )
}

/** Soma em R$ dos negócios da etapa (a mesma consulta e cache da soma da coluna do quadro). */
function SomaEtapa({ etapaId, filtros }: { etapaId: string; filtros: FiltrosQuadro }) {
  const soma = useSomaColuna(etapaId, filtros)
  if (soma.isError) return null
  return (
    <span className="ml-1 shrink-0 text-xs tabular-nums text-texto-2" data-soma-etapa={etapaId}>
      · {soma.data === undefined ? '…' : formatarBRL(soma.data)}
    </span>
  )
}
