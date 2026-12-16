import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { CalendarClock } from 'lucide-react'
import { EstadoErro } from '@/components/estado'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import { Dica } from '@/components/ui/tooltip'
import { nomeOuTelefone, previaMensagem } from '@/lib/formato'
import { useAgendadasPendentes } from './hooks'
import { rotuloQuando } from './horario'

/** Botão `CalendarClock` do topo da lista: as mensagens agendadas pendentes; clicar abre a conversa. */
export function PopoverAgendadas() {
  const [aberto, setAberto] = useState(false)
  const consulta = useAgendadasPendentes(aberto)
  const { search } = useLocation()
  const agora = new Date()
  const lista = consulta.data ?? []

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <Dica texto="Mensagens agendadas" lado="bottom">
        <PopoverTrigger asChild>
          <Button variant="fantasma" tamanho="icone" aria-label="Mensagens agendadas">
            <CalendarClock />
          </Button>
        </PopoverTrigger>
      </Dica>
      <PopoverContent align="end" aria-label="Mensagens agendadas" className="flex max-h-[min(480px,var(--radix-popover-content-available-height))] w-80 flex-col p-0">
        <p className="border-b border-borda px-3 py-2.5 text-sm font-semibold">Mensagens agendadas</p>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {consulta.isPending ? (
            <div className="flex flex-col gap-2 p-3" aria-busy="true">
              <Skeleton className="h-10" />
              <Skeleton className="h-10" />
            </div>
          ) : consulta.isError ? (
            <EstadoErro texto="Não foi possível carregar." aoTentar={() => void consulta.refetch()} className="py-6" />
          ) : lista.length === 0 ? (
            <p className="px-3 py-6 text-center text-[13px] text-texto-3">Nenhuma mensagem agendada.</p>
          ) : (
            <ul className="flex flex-col p-1">
              {lista.map((a) => (
                <li key={a.id}>
                  <Link
                    to={{ pathname: `/mensagens/${a.conversa_id}`, search }}
                    onClick={() => setAberto(false)}
                    className="flex min-h-11 flex-col gap-0.5 rounded-[6px] px-2 py-1.5 hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco"
                  >
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[13px] font-medium text-texto">
                        {nomeOuTelefone(a.conversa.lead.nome, a.conversa.lead.telefone)}
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-texto-3">{rotuloQuando(a.agendada_para, agora)}</span>
                    </span>
                    <span className="truncate text-xs text-texto-2">
                      {a.texto?.trim() || previaMensagem(a.tipo, null)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
