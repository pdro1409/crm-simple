import { useId, useState, type FormEvent } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Campo, Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { avisarErro, mensagemDeErro } from '@/lib/api'
import { cn } from '@/lib/utils'
import { atrasada, ordenarAtividades, padraoNovaAtividade, rotuloVencimento, venceEmDe } from './formato-card'
import { useApagarAtividade, useAtividadesNegocio, useCriarAtividade, useEditarAtividade, type AtividadeNegocio } from './hooks-card'

/** Lista de atividades (pendentes primeiro), marcar feita, apagar e "Nova atividade". Card e painel. */
export function AtividadesNegocio({
  negocioId,
  podeEditar,
  agora = new Date(),
}: {
  negocioId: string
  podeEditar: boolean
  agora?: Date
}) {
  const atividades = useAtividadesNegocio(negocioId)
  const [criando, setCriando] = useState(false)

  if (atividades.isPending) {
    return (
      <div aria-busy="true" aria-label="Carregando atividades" className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (atividades.isError) {
    return (
      <p className="text-[13px] text-texto-3">
        Não foi possível carregar as atividades.{' '}
        <button type="button" onClick={() => void atividades.refetch()} className="text-primaria-texto underline underline-offset-2">
          Tentar de novo
        </button>
      </p>
    )
  }
  const lista = ordenarAtividades(atividades.data ?? [])

  return (
    <div className="flex flex-col gap-2">
      {lista.length === 0 ? (
        <p className="text-[13px] text-texto-3">Sem atividades</p>
      ) : (
        <ul aria-label="Atividades do negócio" className="flex flex-col">
          {lista.map((a) => (
            <LinhaAtividade key={a.id} atividade={a} podeEditar={podeEditar} agora={agora} />
          ))}
        </ul>
      )}
      {podeEditar ? (
        criando ? (
          <NovaAtividadeForm negocioId={negocioId} agora={agora} aoConcluir={() => setCriando(false)} aoCancelar={() => setCriando(false)} />
        ) : (
          <Button variant="secundaria" tamanho="sm" className="self-start" onClick={() => setCriando(true)}>
            <Plus /> Nova atividade
          </Button>
        )
      ) : null}
    </div>
  )
}

function LinhaAtividade({ atividade: a, podeEditar, agora }: { atividade: AtividadeNegocio; podeEditar: boolean; agora: Date }) {
  const editar = useEditarAtividade()
  const apagar = useApagarAtividade()
  const feita = Boolean(a.feita_em)
  const vencida = !feita && atrasada(a.vence_em, agora)
  return (
    <li className="flex min-w-0 items-start gap-2 border-b border-borda py-1.5 last:border-b-0">
      <span className="inline-flex size-5 shrink-0 items-center justify-center pointer-coarse:size-11">
        <Checkbox
          checked={feita}
          disabled={!podeEditar}
          aria-label={feita ? `Desmarcar "${a.titulo}"` : `Marcar "${a.titulo}" como feita`}
          onCheckedChange={(v) =>
            editar.mutate({ id: a.id, negocioId: a.negocio_id, feita: v === true }, { onError: avisarErro })
          }
        />
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn('break-words text-[13px] leading-5', feita && 'text-texto-3 line-through')}>{a.titulo}</p>
        <p
          className={cn('text-xs tabular-nums', vencida ? 'font-medium text-perigo-traco' : 'text-texto-3')}
          data-atrasada={vencida || undefined}
        >
          {vencida ? 'Atrasada · ' : ''}
          {rotuloVencimento(a.vence_em, agora)}
        </p>
      </div>
      {podeEditar ? (
        <Button
          variant="fantasma"
          tamanho="icone-sm"
          aria-label={`Apagar atividade "${a.titulo}"`}
          disabled={apagar.isPending}
          className="-mr-1 size-7"
          onClick={() =>
            apagar.mutate(
              { id: a.id, negocioId: a.negocio_id },
              { onSuccess: () => toast.success('Atividade apagada'), onError: avisarErro },
            )
          }
        >
          <Trash2 />
        </Button>
      ) : null}
    </li>
  )
}

/** Título, data e hora. Responsável: quem cria (padrão da API). */
export function NovaAtividadeForm({
  negocioId,
  agora = new Date(),
  aoConcluir,
  aoCancelar,
}: {
  negocioId: string
  agora?: Date
  aoConcluir: () => void
  aoCancelar: () => void
}) {
  const id = useId()
  const criar = useCriarAtividade()
  const padrao = padraoNovaAtividade(agora)
  const [titulo, setTitulo] = useState('')
  const [data, setData] = useState(padrao.data)
  const [hora, setHora] = useState(padrao.hora)
  const [erro, setErro] = useState<string | null>(null)

  function enviar(e: FormEvent) {
    e.preventDefault()
    e.stopPropagation()
    const t = titulo.trim()
    if (!t) return setErro('Informe o título.')
    const venceEm = venceEmDe(data, hora)
    if (!venceEm) return setErro('Informe data e hora.')
    setErro(null)
    criar.mutate(
      { negocioId, titulo: t, venceEm },
      {
        onSuccess: () => {
          toast.success('Atividade criada')
          aoConcluir()
        },
        onError: (er) => setErro(mensagemDeErro(er)),
      },
    )
  }

  return (
    <form onSubmit={enviar} aria-label="Nova atividade" className="flex flex-col gap-2.5">
      <Campo rotulo="Título" htmlFor={`${id}-titulo`} erro={erro}>
        <Input
          id={`${id}-titulo`}
          autoFocus
          value={titulo}
          maxLength={200}
          placeholder="Ex.: Ligar para o cliente"
          aria-invalid={erro === 'Informe o título.' || undefined}
          onChange={(e) => setTitulo(e.target.value)}
        />
      </Campo>
      <div className="grid grid-cols-[1fr_96px] gap-2">
        <Campo rotulo="Data" htmlFor={`${id}-data`}>
          <Input id={`${id}-data`} type="date" required value={data} onChange={(e) => setData(e.target.value)} />
        </Campo>
        <Campo rotulo="Hora" htmlFor={`${id}-hora`}>
          <Input id={`${id}-hora`} type="time" required value={hora} onChange={(e) => setHora(e.target.value)} />
        </Campo>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="fantasma" tamanho="sm" onClick={aoCancelar}>
          Cancelar
        </Button>
        <Button type="submit" tamanho="sm" carregando={criar.isPending}>
          Criar atividade
        </Button>
      </div>
    </form>
  )
}
