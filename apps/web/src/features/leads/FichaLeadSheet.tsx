import { Link } from 'react-router'
import { MessageCircle, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { usePode } from '../auth/sessao'
import { FichaLead } from '../ficha/FichaLead'
import { useConversasDoLead } from '../mensagens/hooks-iniciar'

/** Ficha do lead aberta na tela de Leads (a mesma do painel de Mensagens), numa gaveta à direita. */
export function FichaLeadSheet({ leadId, aoFechar }: { leadId: string | null; aoFechar: () => void }) {
  return (
    <Sheet open={Boolean(leadId)} onOpenChange={(aberto) => !aberto && aoFechar()}>
      <SheetContent showCloseButton={false} className="w-full gap-0 p-0 sm:max-w-[420px]">
        <div className="flex h-14 shrink-0 items-center gap-1 border-b border-borda px-2">
          <SheetTitle className="flex-1 px-2 text-[15px] font-semibold">Ficha do lead</SheetTitle>
          <SheetDescription className="sr-only">Dados, anotações e histórico do lead.</SheetDescription>
          <Button variant="fantasma" tamanho="icone-sm" aria-label="Fechar ficha" onClick={aoFechar}>
            <X />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
          {leadId ? <FichaLead leadId={leadId} acoes={<AbrirConversa leadId={leadId} />} /> : null}
        </div>
      </SheetContent>
    </Sheet>
  )
}

/** Só com `mensagens.ver` (a conversa abre na tela de Mensagens). */
function AbrirConversa({ leadId }: { leadId: string }) {
  const podeAbrir = usePode('mensagens.ver')
  const conversas = useConversasDoLead(leadId)
  const primeira = conversas.data?.[0]
  if (!podeAbrir || !primeira) return null
  return (
    <Button asChild variant="secundaria" tamanho="sm">
      <Link to={`/mensagens/${primeira.id}`}>
        <MessageCircle />
        Abrir conversa
      </Link>
    </Button>
  )
}
