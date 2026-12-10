import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { EtapaTipo } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { corDaEtapa, estilosDaEtapa } from '../funil/cores-etapa'
import type { FunilComEtapas } from '../funil/hooks-funis'
import { ROTULO_SITUACAO, situacaoDaEtapa } from './formato'

/** Bolinha na cor da etapa (mesma regra do quadro do funil). */
export function BolinhaEtapa({ etapa, className }: { etapa: { cor: string | null; tipo: EtapaTipo }; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('size-2 shrink-0 rounded-full', className)}
      style={estilosDaEtapa(corDaEtapa(etapa.cor, etapa.tipo)).bolinha}
    />
  )
}

const TOM_SITUACAO = { aberto: 'primaria', ganho: 'sucesso', perdido: 'perigo' } as const

export function PilulaSituacao({ tipo, className }: { tipo: EtapaTipo; className?: string }) {
  const s = situacaoDaEtapa(tipo)
  return (
    <Badge tom={TOM_SITUACAO[s]} className={className}>
      {ROTULO_SITUACAO[s]}
    </Badge>
  )
}

/** Select de etapa agrupado por funil (mover negócio ou escolher onde criar). */
export function SeletorEtapa({
  funis,
  valor,
  aoMudar,
  desabilitado,
  id,
  rotulo = 'Etapa',
  className,
}: {
  funis: FunilComEtapas[]
  valor: string | null
  aoMudar: (etapaId: string) => void
  desabilitado?: boolean
  id?: string
  rotulo?: string
  className?: string
}) {
  return (
    <Select value={valor ?? undefined} onValueChange={aoMudar} disabled={desabilitado}>
      <SelectTrigger id={id} aria-label={rotulo} className={cn('text-base md:text-sm', className)}>
        <SelectValue placeholder="Escolher etapa" />
      </SelectTrigger>
      <SelectContent>
        {funis.map((f, i) => (
          <SelectGroup key={f.id}>
            {i > 0 ? <SelectSeparator /> : null}
            <SelectLabel>{f.nome}</SelectLabel>
            {f.etapas.map((e) => (
              <SelectItem key={e.id} value={e.id}>
                <span className="flex min-w-0 items-center gap-2">
                  <BolinhaEtapa etapa={e} />
                  <span className="truncate">{e.nome}</span>
                </span>
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  )
}
