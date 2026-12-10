import { Briefcase, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useFunis } from '../funil/hooks-funis'
import { BolinhaEtapa } from './componentes'
import { useLocalizarEtapa } from './etapas'
import { formatarBRL, tituloDoNegocio } from './formato'
import type { NegocioResumo } from './hooks'
import type { LeadEscolhido } from './NovoNegocioDialog'

/** Escolha do negócio aberto em "Salvar no negócio" (ou "Criar negócio" quando não há nenhum). */
export function ListaEscolha({
  lead,
  abertos,
  salvando,
  aoEscolher,
  aoCriar,
}: {
  lead: LeadEscolhido
  abertos: NegocioResumo[]
  salvando?: string
  aoEscolher: (n: NegocioResumo) => void
  aoCriar: () => void
}) {
  const { data: funis = [] } = useFunis()
  const etapas = useLocalizarEtapa(funis)
  if (abertos.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3 pb-1">
        <p className="text-[13px] text-texto-2">Nenhum negócio aberto</p>
        <Button tamanho="sm" onClick={aoCriar}>
          <Plus /> Criar negócio
        </Button>
      </div>
    )
  }
  return (
    <ul aria-label="Negócios abertos" className="-mx-2 flex flex-col pb-1">
      {abertos.map((n) => {
        const etapa = etapas.get(n.etapa_id)
        const titulo = tituloDoNegocio(n.titulo, lead)
        return (
          <li key={n.id}>
            <button
              type="button"
              disabled={Boolean(salvando)}
              aria-busy={salvando === n.id || undefined}
              onClick={() => aoEscolher(n)}
              className="flex min-h-12 w-full items-center gap-2.5 rounded-ui px-2 py-2 text-left hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco disabled:opacity-60"
            >
              <Briefcase aria-hidden className="size-4 shrink-0 text-texto-3" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{titulo}</span>
                {etapa ? (
                  <span className="flex min-w-0 items-center gap-1.5 text-xs text-texto-2">
                    <BolinhaEtapa etapa={etapa} />
                    <span className="truncate">
                      {etapa.funil.nome} · {etapa.nome}
                    </span>
                  </span>
                ) : null}
              </span>
              {n.valor !== null ? <span className="shrink-0 text-[13px] tabular-nums">{formatarBRL(n.valor)}</span> : null}
            </button>
          </li>
        )
      })}
    </ul>
  )
}
