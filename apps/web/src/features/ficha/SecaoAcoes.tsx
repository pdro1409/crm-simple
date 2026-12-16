import { useState, type ReactNode } from 'react'
import { Bot, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { avisarErro } from '@/lib/api'
import { usePode } from '../auth/sessao'
import { useAutomacoesManuais, useDispararAutomacao } from '../automacoes/hooks'
import { BlocoRecolhivel } from '../mensagens/BlocoRecolhivel'
import { NovoNegocioDialog, type LeadEscolhido } from '../negocios/NovoNegocioDialog'
import { BotaoPilula } from './partes'

/**
 * Pílula compacta (12 px, 10 px de recuo): "+ Adicionar negócio" e "+ Executar automação" cabem lado a lado na
 * coluna de 360 px do painel de Mensagens (com 13 px somavam 336 px para 320 de conteúdo e quebravam uma por linha).
 */
const PILULA_ACAO = 'px-2.5 text-xs'

/**
 * "Ações" da ficha: "+ Adicionar negócio" (com `negocios.editar`, abre o "Novo negócio" com o lead escolhido),
 * "+ Executar automação" (com `mensagens.enviar`, lista os fluxos publicados de gatilho manual) e as ações extras
 * de quem monta a ficha (ex.: "Abrir conversa" na tela de Leads). Sem nenhuma, a seção não aparece.
 */
export function SecaoAcoes({ lead, conversaId, extra }: { lead: LeadEscolhido; conversaId?: string; extra?: ReactNode }) {
  const podeNegocio = usePode('negocios.editar')
  const podeDisparar = usePode('mensagens.enviar')
  const [criando, setCriando] = useState(false)
  if (!podeNegocio && !podeDisparar && !extra) return null
  return (
    <BlocoRecolhivel titulo="Ações">
      <div className="flex flex-wrap items-center gap-2" data-testid="acoes-ficha">
        {podeNegocio ? (
          <BotaoPilula className={PILULA_ACAO} onClick={() => setCriando(true)}>
            <Plus aria-hidden /> Adicionar negócio
          </BotaoPilula>
        ) : null}
        {podeDisparar ? <ExecutarAutomacao leadId={lead.id} conversaId={conversaId} /> : null}
        {extra}
      </div>
      {podeNegocio ? <NovoNegocioDialog aberto={criando} aoMudar={setCriando} lead={lead} /> : null}
    </BlocoRecolhivel>
  )
}

function ExecutarAutomacao({ leadId, conversaId }: { leadId: string; conversaId?: string }) {
  const [aberto, setAberto] = useState(false)
  const lista = useAutomacoesManuais(aberto)
  const disparar = useDispararAutomacao(leadId)
  const [disparando, setDisparando] = useState<string | null>(null)

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild>
        <BotaoPilula className={PILULA_ACAO}>
          <Plus aria-hidden /> Executar automação
        </BotaoPilula>
      </PopoverTrigger>
      <PopoverContent className="w-72 max-w-[calc(100vw-2rem)] p-1">
        <p className="px-2 pb-1 pt-1.5 text-xs font-semibold text-texto-3">Automações manuais</p>
        {lista.isPending ? (
          <div className="flex flex-col gap-1 p-1">
            <Skeleton className="h-8" />
            <Skeleton className="h-8" />
          </div>
        ) : lista.isError ? (
          <p className="px-2 py-2 text-[13px] text-texto-3">Não foi possível carregar as automações.</p>
        ) : lista.data.length === 0 ? (
          <p className="px-2 py-2 text-[13px] text-texto-3">Nenhuma automação manual publicada.</p>
        ) : (
          <ul className="flex max-h-72 flex-col overflow-y-auto" aria-label="Automações manuais">
            {lista.data.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  disabled={disparar.isPending}
                  title={a.nome}
                  onClick={() => {
                    setDisparando(a.id)
                    disparar.mutate(
                      { automacaoId: a.id, conversaId },
                      {
                        onSuccess: () => {
                          toast.success('Automação iniciada')
                          setAberto(false)
                        },
                        onError: avisarErro,
                        onSettled: () => setDisparando(null),
                      },
                    )
                  }}
                  className="flex min-h-9 w-full min-w-0 items-center gap-2 rounded-ui px-2 text-left text-[13px] hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco disabled:opacity-60 pointer-coarse:min-h-11"
                >
                  <Bot className="size-4 shrink-0 text-texto-3" aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{a.nome}</span>
                  {disparando === a.id ? <Spinner className="size-3.5" /> : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  )
}
