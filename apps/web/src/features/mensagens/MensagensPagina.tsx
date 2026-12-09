import { useState } from 'react'
import { useParams } from 'react-router'
import { Lock } from 'lucide-react'
import { EstadoErro, EstadoVazio } from '@/components/estado'
import { Monograma } from '@/components/logo'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { casaMidia, useMidiaQuery } from '@/lib/midia-query'
import { cn } from '@/lib/utils'
import { pode, useEuObrigatorio } from '../auth/sessao'
import { useConexoesTempoReal } from '../conexoes/hooks'
import { Chat } from './Chat'
import { FILTROS_INICIAIS, type FiltrosInbox } from './filtros'
import { useConversa } from './hooks-conversas'
import { ListaConversas } from './ListaConversas'
import { PainelLead } from './PainelLead'

/** O painel do lead fica ao lado do chat a partir de 1280 px; abaixo disso abre por cima (Sheet). */
const PAINEL_AO_LADO = '(min-width: 1280px)'
/** Aberto por padrão a partir de 1440 px. */
const PAINEL_ABERTO_PADRAO = '(min-width: 1440px)'

export function MensagensPagina() {
  const { conversaId } = useParams()
  const eu = useEuObrigatorio()
  const [filtros, setFiltros] = useState<FiltrosInbox>(FILTROS_INICIAIS)
  const [painelAberto, setPainelAberto] = useState(() => casaMidia(PAINEL_ABERTO_PADRAO))
  const painelAoLado = useMidiaQuery(PAINEL_AO_LADO)
  const conversa = useConversa(conversaId)
  useConexoesTempoReal()

  const temConversa = Boolean(conversaId)

  return (
    <div className="flex h-full min-h-0">
      <aside
        aria-label="Conversas"
        className={cn(
          'min-h-0 w-full flex-col border-r border-borda bg-superficie md:flex md:w-[340px] md:shrink-0 lg:w-[380px]',
          temConversa ? 'hidden' : 'flex',
        )}
      >
        <ListaConversas
          usuarioId={eu.usuarioId}
          podeConectar={pode(eu, 'conexoes.gerenciar')}
          conversaSelecionada={conversaId}
          filtros={filtros}
          aoMudarFiltros={setFiltros}
        />
      </aside>

      <section
        aria-label="Conversa"
        className={cn('min-h-0 min-w-0 flex-1 flex-col', temConversa ? 'flex' : 'hidden md:flex')}
      >
        {!conversaId ? (
          <TelaDescanso />
        ) : conversa.isPending ? (
          <ChatCarregando />
        ) : conversa.isError ? (
          <EstadoErro className="h-full" texto="Não foi possível abrir a conversa." aoTentar={() => void conversa.refetch()} />
        ) : !conversa.data ? (
          <EstadoVazio
            className="h-full"
            icone={<Lock />}
            titulo="Conversa indisponível"
            texto="Ela pode ter sido assumida por outra pessoa ou transferida."
          />
        ) : (
          <Chat
            key={conversa.data.id}
            conversa={conversa.data}
            painelAberto={painelAberto}
            aoAlternarPainel={() => setPainelAberto((v) => !v)}
          />
        )}
      </section>

      {conversa.data && painelAoLado && painelAberto ? (
        <aside aria-label="Dados do lead" className="flex min-h-0 w-[340px] shrink-0 flex-col border-l border-borda">
          <PainelLead key={conversa.data.lead_id} conversa={conversa.data} aoFechar={() => setPainelAberto(false)} />
        </aside>
      ) : null}

      {conversa.data && !painelAoLado ? (
        <Sheet open={painelAberto} onOpenChange={setPainelAberto}>
          <SheetContent side="right" showCloseButton={false} className="w-full gap-0 p-0 sm:max-w-[360px]">
            <SheetTitle className="sr-only">Dados do lead</SheetTitle>
            <SheetDescription className="sr-only">Etapa, responsável, tags e histórico</SheetDescription>
            <PainelLead key={conversa.data.lead_id} conversa={conversa.data} aoFechar={() => setPainelAberto(false)} />
          </SheetContent>
        </Sheet>
      ) : null}
    </div>
  )
}

function TelaDescanso() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 border-b-4 border-primaria bg-superficie-2 px-6 text-center">
      <Monograma className="size-14" />
      <p className="mt-2 text-xl font-semibold tracking-tight">Selecione uma conversa</p>
      <p className="max-w-sm text-[13px] text-texto-2">Escolha uma conversa na lista para ver o histórico e responder.</p>
    </div>
  )
}

function ChatCarregando() {
  return (
    <div className="flex h-full flex-col" aria-busy="true" aria-label="Carregando conversa">
      <div className="flex h-16 items-center gap-3 border-b border-borda bg-superficie px-4">
        <Skeleton className="size-10 rounded-full" />
        <div className="flex flex-col gap-1.5">
          <Skeleton className="h-3.5 w-40" />
          <Skeleton className="h-3 w-56" />
        </div>
      </div>
      <div className="fundo-chat flex-1" />
      <div className="h-16 border-t border-borda bg-superficie-2" />
    </div>
  )
}
