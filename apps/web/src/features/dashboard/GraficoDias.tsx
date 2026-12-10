import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { DiaDashboard } from './dados'
import { diaCurto, diaPorExtenso, formatarInteiro } from './formato'
import { escalaY, indicesRotulos } from './escala'

type Serie = { chave: 'recebidas' | 'enviadas' | 'atendimentos'; rotulo: string; cor: string }

const SERIES_MENSAGENS: Serie[] = [
  { chave: 'recebidas', rotulo: 'Recebidas', cor: 'var(--color-serie-1)' },
  { chave: 'enviadas', rotulo: 'Enviadas', cor: 'var(--color-serie-2)' },
]
const SERIE_ATENDIMENTOS: Serie = { chave: 'atendimentos', rotulo: 'Atendimentos', cor: 'var(--color-serie-3)' }

const ALTURA = 168
const MARGEM = { topo: 8, direita: 8, base: 22, esquerda: 36 }
const LARGURA_PADRAO = 640

/** Largura do elemento (ResizeObserver); sem medição (testes), um valor padrão. */
function useLargura() {
  const ref = useRef<HTMLDivElement>(null)
  const [largura, setLargura] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => setLargura(Math.floor(e?.contentRect.width ?? 0)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, largura || LARGURA_PADRAO] as const
}

/** Mensagens recebidas × enviadas (linhas) e atendimentos (colunas), um ponto por dia, com tabela. */
export function GraficoDias({ dados }: { dados: DiaDashboard[] }) {
  const semMensagens = dados.every((d) => d.recebidas === 0 && d.enviadas === 0)
  return (
    <div className="flex flex-col gap-5">
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <h3 className="text-[13px] font-medium text-texto-2">Mensagens</h3>
          <ul className="flex items-center gap-3 text-xs text-texto-2" aria-label="Legenda">
            {SERIES_MENSAGENS.map((s) => (
              <li key={s.chave} className="flex items-center gap-1.5">
                <span aria-hidden className="h-0.5 w-3 rounded-full" style={{ background: s.cor }} />
                {s.rotulo}
              </li>
            ))}
          </ul>
        </div>
        {semMensagens ? (
          <p className="py-6 text-center text-[13px] text-texto-3">Nenhuma mensagem no período</p>
        ) : (
          <Grafico dados={dados} series={SERIES_MENSAGENS} forma="linhas" rotulo="Mensagens recebidas e enviadas por dia" />
        )}
      </div>
      <div>
        <h3 className="mb-2 text-[13px] font-medium text-texto-2">Atendimentos</h3>
        {dados.every((d) => d.atendimentos === 0) ? (
          <p className="py-6 text-center text-[13px] text-texto-3">Nenhum atendimento no período</p>
        ) : (
          <Grafico dados={dados} series={[SERIE_ATENDIMENTOS]} forma="colunas" rotulo="Atendimentos por dia" />
        )}
      </div>
      <details className="group text-[13px]">
        <summary className="w-fit cursor-pointer rounded-[4px] font-medium text-primaria-texto hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco">
          Ver tabela
        </summary>
        <div className="mt-2 max-h-72 overflow-auto rounded-ui border border-borda">
          <table className="w-full text-[13px] tabular-nums">
            <thead className="sticky top-0 bg-superficie-2 text-xs text-texto-2">
              <tr>
                <th scope="col" className="px-3 py-2 text-left font-medium">Dia</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Recebidas</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Enviadas</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Atendimentos</th>
              </tr>
            </thead>
            <tbody>
              {dados.map((d) => (
                <tr key={d.dia} className="border-t border-borda">
                  <th scope="row" className="px-3 py-1.5 text-left font-normal">{diaCurto(d.dia)}</th>
                  <td className="px-3 py-1.5 text-right">{formatarInteiro(d.recebidas)}</td>
                  <td className="px-3 py-1.5 text-right">{formatarInteiro(d.enviadas)}</td>
                  <td className="px-3 py-1.5 text-right">{formatarInteiro(d.atendimentos)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}

/** Caminho de coluna com as pontas de cima arredondadas (4px) e a base reta no eixo. */
function caminhoColuna(x: number, y: number, l: number, a: number): string {
  const r = Math.min(4, l / 2, a)
  return `M${x},${y + a}V${y + r}Q${x},${y} ${x + r},${y}H${x + l - r}Q${x + l},${y} ${x + l},${y + r}V${y + a}Z`
}

function Grafico({
  dados,
  series,
  forma,
  rotulo,
}: {
  dados: DiaDashboard[]
  series: Serie[]
  forma: 'linhas' | 'colunas'
  rotulo: string
}) {
  const [ref, largura] = useLargura()
  const [ativo, setAtivo] = useState<number | null>(null)
  const n = dados.length
  const larguraPlot = Math.max(1, largura - MARGEM.esquerda - MARGEM.direita)
  const alturaPlot = ALTURA - MARGEM.topo - MARGEM.base
  const faixa = larguraPlot / Math.max(1, n)
  const maximo = Math.max(0, ...dados.flatMap((d) => series.map((s) => d[s.chave])))
  const { topo, marcas } = escalaY(maximo)
  const x = (i: number) => MARGEM.esquerda + (i + 0.5) * faixa
  const y = (v: number) => MARGEM.topo + alturaPlot - (v / topo) * alturaPlot
  const base = MARGEM.topo + alturaPlot
  const comMarcadores = forma === 'linhas' && faixa >= 14

  function aoMover(e: PointerEvent<SVGRectElement>) {
    const caixa = e.currentTarget.getBoundingClientRect()
    const escala = caixa.width ? larguraPlot / caixa.width : 1
    const i = Math.floor(((e.clientX - caixa.left) * escala) / faixa)
    setAtivo(Math.min(n - 1, Math.max(0, i)))
  }

  function aoTeclar(e: KeyboardEvent<SVGSVGElement>) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault()
      const passo = e.key === 'ArrowRight' ? 1 : -1
      setAtivo((a) => Math.min(n - 1, Math.max(0, (a ?? (passo > 0 ? -1 : n)) + passo)))
    } else if (e.key === 'Escape') setAtivo(null)
  }

  const diaAtivo = ativo !== null ? dados[ativo] : undefined
  const larguraColuna = Math.max(1, faixa - (faixa > 6 ? 2 : 0))

  return (
    <div ref={ref} className="relative">
      <svg
        width={largura}
        height={ALTURA}
        viewBox={`0 0 ${largura} ${ALTURA}`}
        role="group"
        aria-label={`${rotulo}. Use as setas para ver cada dia.`}
        tabIndex={0}
        onKeyDown={aoTeclar}
        onBlur={() => setAtivo(null)}
        className="block max-w-full overflow-visible rounded-ui focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco"
      >
        {marcas.map((m) => (
          <g key={m}>
            <line x1={MARGEM.esquerda} x2={largura - MARGEM.direita} y1={y(m)} y2={y(m)} className="stroke-borda" strokeWidth={1} />
            <text x={MARGEM.esquerda - 6} y={y(m)} dy="0.32em" textAnchor="end" className="fill-texto-3 text-[11px] tabular-nums">
              {formatarInteiro(m)}
            </text>
          </g>
        ))}
        {indicesRotulos(n, Math.max(2, Math.floor(larguraPlot / 64))).map((i) => (
          <text key={i} x={x(i)} y={ALTURA - 6} textAnchor="middle" className="fill-texto-3 text-[11px] tabular-nums">
            {diaCurto(dados[i]!.dia)}
          </text>
        ))}

        {diaAtivo && forma === 'linhas' ? (
          <line x1={x(ativo!)} x2={x(ativo!)} y1={MARGEM.topo} y2={base} className="stroke-borda-forte" strokeWidth={1} />
        ) : null}

        {forma === 'colunas'
          ? dados.map((d, i) => {
              const v = d[series[0]!.chave]
              if (v <= 0) return null
              const topoColuna = y(v)
              return (
                <path
                  key={d.dia}
                  d={caminhoColuna(x(i) - larguraColuna / 2, topoColuna, larguraColuna, base - topoColuna)}
                  fill={series[0]!.cor}
                  opacity={ativo === null || ativo === i ? 1 : 0.55}
                />
              )
            })
          : series.map((s) => (
              <g key={s.chave}>
                {n > 1 ? (
                  <polyline
                    points={dados.map((d, i) => `${x(i)},${y(d[s.chave])}`).join(' ')}
                    fill="none"
                    stroke={s.cor}
                    strokeWidth={2}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                ) : null}
                {dados.map((d, i) =>
                  comMarcadores || n === 1 || ativo === i ? (
                    <circle
                      key={d.dia}
                      cx={x(i)}
                      cy={y(d[s.chave])}
                      r={ativo === i ? 4.5 : 4}
                      fill={s.cor}
                      className="stroke-superficie"
                      strokeWidth={2}
                    />
                  ) : null,
                )}
              </g>
            ))}

        <line x1={MARGEM.esquerda} x2={largura - MARGEM.direita} y1={base} y2={base} className="stroke-borda-forte" strokeWidth={1} />
        <rect
          x={MARGEM.esquerda}
          y={MARGEM.topo}
          width={larguraPlot}
          height={alturaPlot}
          fill="transparent"
          onPointerMove={aoMover}
          onPointerDown={aoMover}
          onPointerLeave={() => setAtivo(null)}
        />
      </svg>

      {diaAtivo ? (
        <div
          role="status"
          className="pointer-events-none absolute top-0 z-10 min-w-36 rounded-ui border border-borda bg-superficie px-3 py-2 text-xs shadow-card-funil-hover"
          style={{
            left: Math.min(Math.max(0, x(ativo!) + 12), Math.max(0, largura - 160)),
          }}
        >
          <p className="mb-1 font-medium text-texto-2">{diaPorExtenso(diaAtivo.dia)}</p>
          {series.map((s) => (
            <p key={s.chave} className="flex items-center gap-2">
              <span aria-hidden className="h-0.5 w-3 shrink-0 rounded-full" style={{ background: s.cor }} />
              <span className="font-semibold tabular-nums text-texto">{formatarInteiro(diaAtivo[s.chave])}</span>
              <span className="text-texto-2">{s.rotulo}</span>
            </p>
          ))}
        </div>
      ) : null}
    </div>
  )
}
