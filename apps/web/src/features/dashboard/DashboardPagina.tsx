import { useMemo, useState } from 'react'
import { BarChart3, CalendarX, Lock, RefreshCw } from 'lucide-react'
import { Cabecalho, EstadoErro, EstadoVazio } from '@/components/estado'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError } from '@/lib/api'
import { cn } from '@/lib/utils'
import { FunilAgora, Numeros, PrimeiraResposta, RankingAtendentes, Bloco } from './Blocos'
import { semDados, useDashboard, useFunisDashboard } from './dados'
import { GraficoDias } from './GraficoDias'
import { calcularPeriodo, diaEmSP, PRESETS, textoDia, type Periodo, type Preset } from './periodo'

const TODOS = 'todos'
const dois = (n: number) => String(n).padStart(2, '0')

/** "01/12/2026 – 09/12/2026" (o fim é exclusivo: mostra o último dia incluído). */
function rotuloPeriodo(p: Periodo): string {
  const fmt = (d: { ano: number; mes: number; dia: number }) => `${dois(d.dia)}/${dois(d.mes)}/${d.ano}`
  const de = fmt(diaEmSP(p.inicio))
  const ate = fmt(diaEmSP(new Date(p.fim.getTime() - 1)))
  return de === ate ? de : `${de} – ${ate}`
}

export function DashboardPagina() {
  const [agora, setAgora] = useState(() => new Date())
  const [preset, setPreset] = useState<Preset>('mes')
  const [datas, setDatas] = useState({ de: '', ate: '' })
  const [funilId, setFunilId] = useState<string>(TODOS)

  const resultado = useMemo(() => calcularPeriodo(preset, agora, datas), [preset, agora, datas])
  const periodo = resultado.ok ? resultado.periodo : null
  const funis = useFunisDashboard()
  // O funil escolhido saiu da lista (fora do alcance ou apagado): o filtro volta para todos.
  const funilEscolhido =
    funilId !== TODOS && funis.data && !funis.data.some((f) => f.id === funilId) ? TODOS : funilId
  if (funilEscolhido !== funilId) setFunilId(funilEscolhido)
  const funilFiltro = funilEscolhido === TODOS ? null : funilEscolhido
  const consulta = useDashboard(periodo, funilFiltro)
  const dados = consulta.data
  const proibido = consulta.error instanceof ApiError && consulta.error.status === 403

  function trocarPreset(v: Preset) {
    if (v === 'personalizado' && periodo) {
      // Começa com as datas do período atual, já válido.
      setDatas({ de: textoDia(diaEmSP(periodo.inicio)), ate: textoDia(diaEmSP(new Date(periodo.fim.getTime() - 1))) })
    }
    setPreset(v)
  }

  function atualizar() {
    const novo = new Date()
    const r = calcularPeriodo(preset, novo, datas)
    const mudou = r.ok && periodo && r.periodo.fim.getTime() !== periodo.fim.getTime()
    if (mudou) setAgora(novo)
    else void consulta.refetch()
    void funis.refetch()
  }

  const nomeFunilAgora = dados?.funilAgora ? (funis.data?.find((f) => f.id === dados.funilAgora!.funilId)?.nome ?? null) : null
  const hoje = textoDia(diaEmSP(agora))
  const recarregando = consulta.isFetching && consulta.isPlaceholderData

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Cabecalho titulo="Dashboard" descricao={periodo ? <span className="tabular-nums">{rotuloPeriodo(periodo)}</span> : undefined}>
        <Button
          variant="secundaria"
          tamanho="sm"
          onClick={atualizar}
          disabled={!periodo || proibido}
          aria-busy={consulta.isFetching || undefined}
        >
          <RefreshCw className={cn(consulta.isFetching && 'animate-spin')} aria-hidden /> Atualizar
        </Button>
      </Cabecalho>

      {!proibido ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-borda bg-superficie px-3 py-2.5 lg:px-5">
          <Select value={preset} onValueChange={(v) => trocarPreset(v as Preset)}>
            <SelectTrigger aria-label="Período" className="h-8 w-auto min-w-0 gap-1.5 px-2.5 text-[13px] pointer-coarse:text-base">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PRESETS.map((p) => (
                <SelectItem key={p.valor} value={p.valor}>
                  {p.rotulo}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {preset === 'personalizado' ? (
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="date"
                aria-label="De"
                value={datas.de}
                max={hoje}
                onChange={(e) => setDatas((d) => ({ ...d, de: e.target.value }))}
                aria-invalid={!resultado.ok || undefined}
                className="h-8 w-auto text-[13px] pointer-coarse:text-base"
              />
              <span aria-hidden className="text-texto-3">
                –
              </span>
              <Input
                type="date"
                aria-label="Até"
                value={datas.ate}
                max={hoje}
                onChange={(e) => setDatas((d) => ({ ...d, ate: e.target.value }))}
                aria-invalid={!resultado.ok || undefined}
                className="h-8 w-auto text-[13px] pointer-coarse:text-base"
              />
              {!resultado.ok ? (
                <p role="alert" className="text-xs text-perigo-texto">
                  {resultado.erro}
                </p>
              ) : null}
            </div>
          ) : null}
          <Select value={funilEscolhido} onValueChange={setFunilId}>
            <SelectTrigger
              aria-label="Funil"
              className={cn(
                'h-8 w-auto min-w-0 max-w-56 gap-1.5 px-2.5 text-[13px] pointer-coarse:text-base',
                funilEscolhido !== TODOS && 'border-primaria/40 bg-primaria-suave text-primaria-texto',
              )}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODOS}>Todos os funis</SelectItem>
              {(funis.data ?? []).map((f) => (
                <SelectItem key={f.id} value={f.id}>
                  {f.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="text-xs text-texto-3">Funil vale só para negócios</p>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto bg-fundo">
        <div className="flex w-full flex-col gap-3 px-3 py-4 lg:px-5">
          {proibido ? (
            <EstadoVazio icone={<Lock />} titulo="Seu cargo não dá acesso ao Dashboard." texto="Fale com o administrador." />
          ) : !periodo ? (
            <EstadoVazio icone={<CalendarX />} titulo="Período inválido" />
          ) : consulta.isPending ? (
            <Esqueleto />
          ) : consulta.isError && !dados ? (
            <EstadoErro texto="Não foi possível carregar o Dashboard." aoTentar={() => void consulta.refetch()} />
          ) : dados ? (
            <div
              aria-busy={recarregando || undefined}
              className={cn('flex flex-col gap-3 transition-opacity', recarregando && 'opacity-60')}
            >
              {consulta.isError ? (
                <EstadoErro texto="Não foi possível atualizar." aoTentar={() => void consulta.refetch()} className="py-4" />
              ) : null}
              {semDados(dados) ? (
                <EstadoVazio icone={<BarChart3 />} titulo="Sem dados no período" texto="Nenhuma mensagem, lead ou negócio." />
              ) : (
                <>
                  <Numeros numeros={dados.numeros} />
                  <div className="grid gap-3 lg:grid-cols-3">
                    <Bloco titulo="Por dia" className="lg:col-span-2">
                      <GraficoDias dados={dados.porDia} />
                    </Bloco>
                    <div className="flex min-w-0 flex-col gap-3">
                      <PrimeiraResposta dados={dados.primeiraResposta} />
                      <FunilAgora funil={dados.funilAgora} nomeFunil={nomeFunilAgora} />
                    </div>
                  </div>
                  <RankingAtendentes atendentes={dados.atendentes} />
                </>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function Esqueleto() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-[84px] rounded-cartao" />
        ))}
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        <Skeleton className="h-[420px] rounded-cartao lg:col-span-2" />
        <div className="flex flex-col gap-3">
          <Skeleton className="h-[140px] rounded-cartao" />
          <Skeleton className="h-[264px] rounded-cartao" />
        </div>
      </div>
      <Skeleton className="h-56 rounded-cartao" />
    </div>
  )
}
