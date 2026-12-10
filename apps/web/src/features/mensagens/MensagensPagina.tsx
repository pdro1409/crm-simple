import { useState } from 'react'
import { useParams } from 'react-router'
import { Lock, MessagesSquare, UserRoundSearch } from 'lucide-react'
import { EstadoErro, EstadoVazio } from '@/components/estado'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { useMidiaQuery } from '@/lib/midia-query'
import { cn } from '@/lib/utils'
import { pode, useEuObrigatorio } from '../auth/sessao'
import { useConexoesTempoReal } from '../conexoes/hooks'
import { Chat } from './Chat'
import { SEM_RESPONSAVEL } from './filtros'
import { useFiltrosInbox } from './filtros-url'
import { naoLidasAtuais, useConversa } from './hooks-conversas'
import { decidirModoLead, LARGURA_GAVETA, useLarguraElemento, usePainelRecolhido } from './layout-lead'
import { ListaConversas } from './ListaConversas'
import { PainelNegocioDaUrl } from '../negocios/PainelNegocio'
import { PainelLead } from './PainelLead'

/** Celular: o painel do lead abre em tela cheia, com voltar. */
const CELULAR = '(max-width: 767px)'

export function MensagensPagina() {
  const { conversaId } = useParams()
  const eu = useEuObrigatorio()
  const podeVerTodas = pode(eu, 'conversas.ver_todas')
  const [filtros, setFiltros] = useFiltrosInbox(podeVerTodas)
  const conversa = useConversa(conversaId)
  useConexoesTempoReal()

  // A coluna do lead depende da largura da área chat + lead, não da janela.
  const [area, setArea] = useState<HTMLDivElement | null>(null)
  const largura = useLarguraElemento(area)
  const celular = useMidiaQuery(CELULAR)
  const layout = decidirModoLead(largura, celular)
  const [recolhido, setRecolhido] = usePainelRecolhido()
  // Gaveta e tela cheia abrem sob demanda e fecham ao trocar de conversa.
  const [gavetaPara, setGavetaPara] = useState<string | null>(null)

  const temConversa = Boolean(conversaId)
  const dados = conversa.data
  const painelVisivel =
    layout.modo === 'coluna' ? !recolhido : Boolean(conversaId) && gavetaPara === conversaId

  function alternarPainel() {
    if (layout.modo === 'coluna') setRecolhido(!recolhido)
    else setGavetaPara(painelVisivel ? null : (conversaId ?? null))
  }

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
          podeVerTodas={podeVerTodas}
          conversaSelecionada={conversaId}
          filtros={filtros}
          aoMudarFiltros={setFiltros}
        />
      </aside>

      <div ref={setArea} className={cn('min-h-0 min-w-0 flex-1', temConversa ? 'flex' : 'hidden md:flex')}>
        <section aria-label="Conversa" className="flex min-h-0 min-w-0 flex-1 flex-col">
          {!conversaId ? (
            <TelaDescanso
              aoVerSemResponsavel={
                filtros.atendentes.length === 1 && filtros.atendentes[0] === SEM_RESPONSAVEL
                  ? undefined
                  : () => setFiltros({ ...filtros, aba: 'todas', atendentes: [SEM_RESPONSAVEL] })
              }
            />
          ) : conversa.isPending ? (
            <ChatCarregando />
          ) : conversa.isError ? (
            <EstadoErro className="h-full" texto="Não foi possível abrir a conversa." aoTentar={() => void conversa.refetch()} />
          ) : !dados ? (
            <EstadoVazio
              className="h-full"
              icone={<Lock />}
              titulo="Conversa indisponível"
              texto="Ela pode ter sido assumida por outra pessoa ou transferida."
            />
          ) : (
            <Chat
              key={dados.id}
              conversa={dados}
              naoLidas={naoLidasAtuais(conversa)}
              painelVisivel={painelVisivel} aoAlternarPainel={alternarPainel} />
          )}
        </section>

        {dados && layout.modo === 'coluna' && !recolhido ? (
          <aside
            aria-label="Dados do lead"
            data-testid="coluna-lead"
            className="flex min-h-0 shrink-0 flex-col border-l border-borda bg-superficie"
            style={{ width: layout.largura }}
          >
            <PainelLead key={dados.lead_id} conversa={dados} variante="coluna" />
          </aside>
        ) : null}
      </div>

      {dados && layout.modo !== 'coluna' ? (
        <Sheet open={painelVisivel} onOpenChange={(v) => setGavetaPara(v ? dados.id : null)}>
          <SheetContent
            side="right"
            showCloseButton={false}
            className={cn(
              'gap-0 bg-superficie p-0',
              layout.modo === 'tela-cheia' ? 'w-full max-w-none border-l-0 sm:max-w-none' : 'max-w-[calc(100vw-48px)] sm:max-w-none',
            )}
            style={layout.modo === 'gaveta' ? { width: LARGURA_GAVETA } : undefined}
          >
            <SheetTitle className="sr-only">Dados do lead</SheetTitle>
            <SheetDescription className="sr-only">Funil, responsável, número, tags e histórico</SheetDescription>
            <PainelLead
              key={dados.lead_id}
              conversa={dados}
              variante={layout.modo}
              aoFechar={() => setGavetaPara(null)}
            />
          </SheetContent>
        </Sheet>
      ) : null}
      <PainelNegocioDaUrl />
    </div>
  )
}

/** Nenhuma conversa selecionada (tablet e computador): o estado vazio padrão, com atalho para o filtro "Sem responsável". */
function TelaDescanso({ aoVerSemResponsavel }: { aoVerSemResponsavel?: () => void }) {
  return (
    <EstadoVazio
      className="h-full bg-superficie-2"
      icone={<MessagesSquare />}
      titulo="Selecione uma conversa"
      texto="Escolha uma conversa na lista para ver o histórico e responder."
      acao={
        aoVerSemResponsavel ? (
          <Button variant="secundaria" tamanho="sm" onClick={aoVerSemResponsavel}>
            <UserRoundSearch /> Ver sem responsável
          </Button>
        ) : undefined
      }
    />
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
