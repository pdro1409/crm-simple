import { useId, useState, type FormEvent } from 'react'
import { ChevronDown, Plus, TriangleAlert, X } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { EstadoErro } from '@/components/estado'
import { Button } from '@/components/ui/button'
import { AvisoErro, estiloCampo } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { api, mensagemDeErro } from '@/lib/api'
import { horaCurta } from '@/lib/formato'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import {
  DIAS,
  deLinhas,
  iguais,
  linhasDeFaixas,
  MAX_FAIXAS,
  MENSAGEM_ERRO,
  opcoesHora,
  PADRAO,
  paraFaixas,
  proximaFaixa,
  temErro,
  validarDia,
  type DiaHorario,
  type EstadoHorario,
  type Faixa,
  type FaixaApi,
  type LinhaHorario,
} from './horario'
import { Cartao, TituloSecao } from './partes'
import { RespostaForaHorario } from './RespostaForaHorario'

const CHAVE = ['horario-comercial']

function useHorarioComercial() {
  return useQuery({
    queryKey: CHAVE,
    queryFn: async (): Promise<LinhaHorario[]> => {
      const { data, error } = await supabase
        .from('horarios_comerciais')
        .select('dia_semana, inicio, fim')
        .order('dia_semana')
        .order('inicio')
      if (error) throw error
      return data
    },
  })
}

function useSalvarHorario() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (faixas: FaixaApi[]) => api.put<{ faixas: FaixaApi[] }>('/api/horario-comercial', { faixas }),
    onSuccess: (resp) => qc.setQueryData(CHAVE, linhasDeFaixas(resp.faixas)),
  })
}

export function HorarioPagina() {
  const horario = useHorarioComercial()

  return (
    <div className="flex flex-col gap-4">
      <TituloSecao titulo="Horário comercial" descricao="Usado pelas automações e pela resposta automática fora do horário.">
        <span className="text-xs text-texto-3">Horário de Brasília</span>
      </TituloSecao>
      {horario.isPending ? (
        <Cartao>
          <ul aria-busy="true" aria-label="Carregando horário" className="divide-y divide-borda">
            {DIAS.map((d) => (
              <li key={d.diaSemana} className="flex min-h-14 items-center gap-4 px-4 py-3">
                <Skeleton className="h-4 w-16" />
                <Skeleton className="h-5 w-9 rounded-full" />
                <Skeleton className="h-8 w-48" />
              </li>
            ))}
          </ul>
        </Cartao>
      ) : horario.isError ? (
        <Cartao>
          <EstadoErro texto="Não foi possível carregar o horário." aoTentar={() => void horario.refetch()} />
        </Cartao>
      ) : (
        <>
          <Formulario linhas={horario.data} />
          <RespostaForaHorario temFaixas={horario.data.length > 0} />
        </>
      )}
    </div>
  )
}

/** Montado uma vez com os dados do banco; depois de salvar, adota o que a API devolveu. */
function Formulario({ linhas }: { linhas: LinhaHorario[] }) {
  const [vazioNoBanco, setVazioNoBanco] = useState(linhas.length === 0)
  const [base, setBase] = useState<EstadoHorario>(() => (linhas.length ? deLinhas(linhas) : PADRAO))
  const [estado, setEstado] = useState<EstadoHorario>(base)
  const [mostrarErros, setMostrarErros] = useState(false)
  const [salvoEm, setSalvoEm] = useState<Date | null>(null)
  const salvar = useSalvarHorario()

  const comErro = temErro(estado)
  const alterado = !iguais(estado, base)
  const total = paraFaixas(estado).length
  const podeSalvar = alterado || (vazioNoBanco && total > 0)

  function mudarDia(diaSemana: number, mudar: (d: DiaHorario) => DiaHorario) {
    setEstado((atual) => atual.map((d) => (d.diaSemana === diaSemana ? mudar(d) : d)))
    setMostrarErros(true)
    setSalvoEm(null)
    salvar.reset()
  }

  function enviar(e: FormEvent) {
    e.preventDefault()
    if (comErro) {
      setMostrarErros(true)
      return
    }
    salvar.mutate(paraFaixas(estado), {
      onSuccess: (resp) => {
        const novo = resp.faixas.length ? deLinhas(linhasDeFaixas(resp.faixas)) : estado
        setBase(novo)
        setEstado(novo)
        setVazioNoBanco(resp.faixas.length === 0)
        setMostrarErros(false)
        setSalvoEm(new Date())
        toast.success('Horário salvo')
      },
    })
  }

  return (
    <form className="flex flex-col gap-4" aria-label="Horário comercial" onSubmit={enviar} noValidate>
      {vazioNoBanco ? (
        <div role="status" className="flex items-start gap-2 rounded-ui border border-aviso-borda bg-aviso-suave px-3 py-2.5 text-[13px] text-aviso-texto">
          <TriangleAlert className="mt-px size-4 shrink-0" aria-hidden />
          Sem horário definido: as automações consideram sempre aberto
        </div>
      ) : null}
      <Cartao className="@container">
        <ul className="divide-y divide-borda">
          {estado.map((d) => (
            <LinhaDia
              key={d.diaSemana}
              dia={d}
              mostrarErros={mostrarErros}
              podeAdicionar={total < MAX_FAIXAS}
              aoMudar={(mudar) => mudarDia(d.diaSemana, mudar)}
            />
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t border-borda bg-superficie-2 px-4 py-3">
          <div className="mr-auto min-w-0 flex-1 basis-56" aria-live="polite">
            {salvar.isError ? (
              <AvisoErro texto={mensagemDeErro(salvar.error)} />
            ) : mostrarErros && comErro ? (
              <p className="text-[13px] text-perigo-texto">Corrija os horários marcados.</p>
            ) : salvoEm && !alterado ? (
              <p className="text-[13px] text-texto-3">Salvo às {horaCurta(salvoEm)}</p>
            ) : null}
          </div>
          <Button type="submit" carregando={salvar.isPending} disabled={!podeSalvar}>
            Salvar
          </Button>
        </div>
      </Cartao>
    </form>
  )
}

function LinhaDia({
  dia,
  mostrarErros,
  podeAdicionar,
  aoMudar,
}: {
  dia: DiaHorario
  mostrarErros: boolean
  podeAdicionar: boolean
  aoMudar: (mudar: (d: DiaHorario) => DiaHorario) => void
}) {
  const id = useId()
  const nome = DIAS.find((x) => x.diaSemana === dia.diaSemana)?.nome ?? ''
  const erros = validarDia(dia.faixas)

  function alternar(aberto: boolean) {
    aoMudar((d) => ({ ...d, aberto, faixas: aberto && d.faixas.length === 0 ? [proximaFaixa([])] : d.faixas }))
  }

  function mudarFaixa(i: number, faixa: Faixa) {
    aoMudar((d) => ({ ...d, faixas: d.faixas.map((f, j) => (j === i ? faixa : f)) }))
  }

  return (
    <li className="flex flex-col gap-2 px-4 py-3 @lg:flex-row @lg:items-start @lg:gap-4">
      <div className="flex items-center justify-between gap-4 @lg:contents">
        <span id={`${id}-nome`} className="text-sm font-medium @lg:flex @lg:h-9 @lg:w-20 @lg:shrink-0 @lg:items-center">
          {nome}
        </span>
        <div className="flex h-9 items-center gap-2.5 @lg:w-28 @lg:shrink-0">
          <Switch id={`${id}-chave`} aria-labelledby={`${id}-nome`} checked={dia.aberto} onCheckedChange={alternar} />
          <label htmlFor={`${id}-chave`} className={cn('cursor-pointer text-[13px]', dia.aberto ? 'text-texto' : 'text-texto-3')}>
            {dia.aberto ? 'Aberto' : 'Fechado'}
          </label>
        </div>
      </div>
      {dia.aberto ? (
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          {dia.faixas.map((f, i) => {
            const erro = mostrarErros ? erros[i] : null
            const idErro = `${id}-erro-${i}`
            const rotulo = dia.faixas.length > 1 ? `${nome}, faixa ${i + 1}` : nome
            return (
              <div key={i} className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <SeletorHora
                    rotulo={`Início, ${rotulo}`}
                    tipo="inicio"
                    valor={f.inicio}
                    erro={erro === 'sobreposicao'}
                    idErro={erro === 'sobreposicao' ? idErro : undefined}
                    aoMudar={(inicio) => mudarFaixa(i, { ...f, inicio })}
                  />
                  <span aria-hidden className="text-texto-3">
                    –
                  </span>
                  <SeletorHora
                    rotulo={`Fim, ${rotulo}`}
                    tipo="fim"
                    valor={f.fim}
                    erro={Boolean(erro)}
                    idErro={erro ? idErro : undefined}
                    aoMudar={(fim) => mudarFaixa(i, { ...f, fim })}
                  />
                  {dia.faixas.length > 1 ? (
                    <Button
                      variant="fantasma"
                      tamanho="icone-sm"
                      aria-label={`Remover faixa ${i + 1} de ${nome}`}
                      onClick={() => aoMudar((d) => ({ ...d, faixas: d.faixas.filter((_, j) => j !== i) }))}
                    >
                      <X />
                    </Button>
                  ) : null}
                </div>
                {erro ? (
                  <p id={idErro} className="text-xs text-perigo-texto">
                    {MENSAGEM_ERRO[erro]}
                  </p>
                ) : null}
              </div>
            )
          })}
          <div>
            <Button
              variant="fantasma"
              tamanho="sm"
              className="-ml-2.5"
              aria-label={`Adicionar faixa em ${nome}`}
              disabled={!podeAdicionar}
              onClick={() => aoMudar((d) => ({ ...d, faixas: [...d.faixas, proximaFaixa(d.faixas)] }))}
            >
              <Plus />
              Faixa
            </Button>
          </div>
        </div>
      ) : null}
    </li>
  )
}

/** `<select>` nativo: legível, acessível e com roda nativa no celular; passos de 30 min, fim até 24:00. */
function SeletorHora({
  rotulo,
  tipo,
  valor,
  erro,
  idErro,
  aoMudar,
}: {
  rotulo: string
  tipo: 'inicio' | 'fim'
  valor: string
  erro: boolean
  idErro?: string
  aoMudar: (valor: string) => void
}) {
  return (
    <div className="relative w-[6.5rem] shrink-0">
      <select
        aria-label={rotulo}
        aria-invalid={erro || undefined}
        aria-describedby={idErro}
        value={valor}
        onChange={(e) => aoMudar(e.target.value)}
        className={cn(estiloCampo, 'h-9 cursor-pointer appearance-none pr-8 tabular-nums pointer-coarse:h-11')}
      >
        {opcoesHora(tipo, valor).map((h) => (
          <option key={h} value={h}>
            {h}
          </option>
        ))}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-texto-3" />
    </div>
  )
}
