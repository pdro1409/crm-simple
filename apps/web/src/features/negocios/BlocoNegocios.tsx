import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { usePode } from '../auth/sessao'
import { useFunis } from '../funil/hooks-funis'
import { BlocoRecolhivel } from '../mensagens/BlocoRecolhivel'
import { BolinhaEtapa, PilulaSituacao } from './componentes'
import { useLocalizarEtapa } from './etapas'
import { formatarBRL, tituloDoNegocio } from './formato'
import { useNegocioNaUrl, useNegociosDoLead, useTotaisLead, type TotaisLead } from './hooks'
import { NovoNegocioDialog, type LeadEscolhido } from './NovoNegocioDialog'

/**
 * Bloco "Negócios" da ficha do lead (Leads e Mensagens): Ganho, Em aberto e Perdido, a lista dos negócios
 * (perdidos incluídos) que abre o painel do negócio, e "Novo negócio" com o lead já escolhido.
 * Na ficha, `comNovo={false}`: o "+ Adicionar negócio" fica nas Ações.
 */
export function BlocoNegocios({ lead, comNovo = true }: { lead: LeadEscolhido; comNovo?: boolean }) {
  const negocios = useNegociosDoLead(lead.id)
  const totais = useTotaisLead(lead.id)
  const podeCriar = usePode('negocios.editar') && comNovo
  const { data: funis = [] } = useFunis()
  const etapas = useLocalizarEtapa(funis)
  const [, abrir] = useNegocioNaUrl()
  const [criando, setCriando] = useState(false)
  const lista = negocios.data ?? []

  return (
    <BlocoRecolhivel titulo="Negócios" extra={lista.length > 0 ? lista.length : undefined}>
      <Totais totais={totais.data} carregando={totais.isPending} />
      {negocios.isPending ? (
        <div className="mt-3 flex flex-col gap-2">
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
      ) : negocios.isError ? (
        <p className="mt-3 text-[13px] text-texto-3">Não foi possível carregar os negócios.</p>
      ) : lista.length === 0 ? (
        <p className="mt-3 text-[13px] text-texto-3">Sem negócios</p>
      ) : (
        <ul className="mt-3 flex flex-col" aria-label="Negócios do lead">
          {lista.map((n) => {
            const etapa = etapas.get(n.etapa_id)
            const titulo = tituloDoNegocio(n.titulo, lead)
            return (
              <li key={n.id} className="border-b border-borda last:border-b-0">
                <button
                  type="button"
                  onClick={() => abrir(n.id)}
                  aria-label={`Abrir negócio ${titulo}`}
                  className="-mx-2 flex min-h-12 w-[calc(100%+1rem)] items-center gap-2.5 rounded-ui px-2 py-2 text-left hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-texto">{titulo}</span>
                    <span className="flex min-w-0 items-center gap-1.5 text-xs text-texto-2">
                      {etapa ? <BolinhaEtapa etapa={etapa} /> : null}
                      <span className="truncate">{etapa ? `${etapa.funil.nome} · ${etapa.nome}` : '—'}</span>
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-0.5">
                    <span className="text-[13px] font-medium tabular-nums">{n.valor === null ? '—' : formatarBRL(n.valor)}</span>
                    {etapa ? <PilulaSituacao tipo={etapa.tipo} /> : null}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {podeCriar ? (
        <>
          <Button variant="secundaria" tamanho="sm" className="mt-3" onClick={() => setCriando(true)}>
            <Plus /> Novo negócio
          </Button>
          <NovoNegocioDialog aberto={criando} aoMudar={setCriando} lead={lead} />
        </>
      ) : null}
    </BlocoRecolhivel>
  )
}

const ITENS_TOTAIS: { chave: keyof TotaisLead; rotulo: string; classe: string }[] = [
  { chave: 'ganho', rotulo: 'Ganho', classe: 'text-sucesso-texto' },
  { chave: 'em_aberto', rotulo: 'Em aberto', classe: 'text-texto' },
  { chave: 'perdido', rotulo: 'Perdido', classe: 'text-perigo-texto' },
]

function Totais({ totais, carregando }: { totais: TotaisLead | undefined; carregando: boolean }) {
  return (
    <dl className="grid grid-cols-3 gap-2" aria-label="Totais dos negócios">
      {ITENS_TOTAIS.map((t) => (
        <div key={t.chave} className="min-w-0 rounded-ui border border-borda bg-superficie-2 px-2.5 py-2">
          <dt className="text-[11px] font-medium text-texto-3">{t.rotulo}</dt>
          <dd
            className={cn(
              'truncate text-[13px] font-semibold tabular-nums',
              // Zero fica neutro: vermelho ou verde sem valor parece alerta.
              totais && !carregando && Number(totais[t.chave]) > 0 ? t.classe : 'text-texto',
            )}
            data-testid={`total-${t.chave}`}>
            {carregando || !totais ? '…' : formatarBRL(totais[t.chave])}
          </dd>
        </div>
      ))}
    </dl>
  )
}
