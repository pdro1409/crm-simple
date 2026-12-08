import { useState } from 'react'
import { useParams } from 'react-router'
import { MessagesSquare } from 'lucide-react'
import { EstadoErro, EstadoVazio } from '@/components/estado'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { useEuObrigatorio } from '../auth/sessao'
import { useConexoesTempoReal } from '../conexoes/hooks'
import { Chat } from './Chat'
import { FILTROS_INICIAIS, type FiltrosInbox } from './filtros'
import { useConversa } from './hooks-conversas'
import { ListaConversas } from './ListaConversas'
import { PainelLead } from './PainelLead'

export function MensagensPagina() {
  const { conversaId } = useParams()
  const eu = useEuObrigatorio()
  const [filtros, setFiltros] = useState<FiltrosInbox>(FILTROS_INICIAIS)
  const [painelAberto, setPainelAberto] = useState(false)
  const conversa = useConversa(conversaId)
  useConexoesTempoReal()

  const temConversa = Boolean(conversaId)

  return (
    <div className="flex h-full min-h-0">
      <aside
        className={cn(
          'min-h-0 w-full flex-col border-r border-borda bg-superficie md:flex md:w-80 lg:w-96 md:shrink-0',
          temConversa ? 'hidden' : 'flex',
          painelAberto && 'md:hidden xl:flex',
        )}
      >
        <ListaConversas
          usuarioId={eu.usuarioId}
          conversaSelecionada={conversaId}
          filtros={filtros}
          aoMudarFiltros={setFiltros}
        />
      </aside>

      <section
        className={cn(
          'min-h-0 min-w-0 flex-1 flex-col',
          temConversa ? 'flex' : 'hidden md:flex',
          painelAberto && 'hidden md:flex',
        )}
      >
        {!conversaId ? (
          <EstadoVazio className="h-full" icone={<MessagesSquare />} titulo="Selecione uma conversa" />
        ) : conversa.isPending ? (
          <div className="flex flex-col gap-3 p-4">
            <Skeleton className="h-10 w-1/3" />
            <Skeleton className="h-10 w-1/2" />
          </div>
        ) : conversa.isError ? (
          <EstadoErro className="h-full" aoTentar={() => void conversa.refetch()} />
        ) : !conversa.data ? (
          <EstadoVazio className="h-full" titulo="Conversa indisponível" texto="Ela pode ter sido transferida." />
        ) : (
          <Chat conversa={conversa.data} aoAbrirPainel={() => setPainelAberto(true)} />
        )}
      </section>

      {conversa.data ? (
        <aside
          className={cn(
            'min-h-0 flex-col border-l border-borda xl:flex xl:w-80 xl:shrink-0',
            painelAberto ? 'flex w-full md:w-80 md:shrink-0' : 'hidden',
          )}
        >
          <PainelLead key={conversa.data.lead_id} conversa={conversa.data} aoFechar={() => setPainelAberto(false)} />
        </aside>
      ) : null}
    </div>
  )
}
