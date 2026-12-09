import { useState } from 'react'
import { Link } from 'react-router'
import { Bell } from 'lucide-react'
import { AvatarMembro } from '@/components/avatar-membro'
import { EstadoErro } from '@/components/estado'
import { Contador } from '@/components/ui/badge'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Dica } from '@/components/ui/tooltip'
import { nomeOuTelefone, tempoRelativo } from '@/lib/formato'
import { cn } from '@/lib/utils'
import { useMapaMembros } from '../config/hooks'
import { useMencoesRecentes, useTotalMencoesNaoLidas } from './hooks'
import { rotuloSino } from './mencoes'
import type { MencaoRecente } from './tipos'

/**
 * Sino das menções. `lateral`: botão redondo acima do menu da conta, abre um popover à direita.
 * `inferior`: item da barra inferior do celular ("Menções"), abre uma folha de baixo para cima.
 */
export function SinoMencoes({ variante }: { variante: 'lateral' | 'inferior' }) {
  const [aberto, setAberto] = useState(false)
  const naoLidas = useTotalMencoesNaoLidas()
  const rotulo = rotuloSino(naoLidas)
  const fechar = () => setAberto(false)

  if (variante === 'inferior') {
    return (
      <Sheet open={aberto} onOpenChange={setAberto}>
        <button
          type="button"
          aria-label={rotulo}
          aria-haspopup="dialog"
          onClick={() => setAberto(true)}
          className="relative flex min-h-14 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-texto-2"
        >
          <span className="relative inline-flex h-7 w-12 items-center justify-center rounded-full">
            <Bell className="size-5" aria-hidden />
            <span aria-hidden>
              <Contador valor={naoLidas} className="absolute -right-0.5 -top-1.5 ring-2 ring-superficie" />
            </span>
          </span>
          <span className="max-w-full truncate px-0.5">Menções</span>
        </button>
        <SheetContent side="bottom" className="max-h-[85dvh] gap-0 rounded-t-cartao pb-[env(safe-area-inset-bottom)]">
          <div className="border-b border-borda px-4 py-3 pr-14">
            <SheetTitle className="text-base font-semibold">Menções</SheetTitle>
            <SheetDescription className="sr-only">Notas internas em que você foi mencionado</SheetDescription>
          </div>
          <div className="min-h-0 overflow-y-auto">
            <ListaMencoes aoAbrir={fechar} ativo={aberto} />
          </div>
        </SheetContent>
      </Sheet>
    )
  }

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <Dica texto="Menções" lado="right">
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={rotulo}
            className={cn('relative inline-flex size-11 items-center justify-center rounded-full text-texto-2 hover:bg-hover hover:text-texto', aberto && 'bg-hover text-texto')}
          >
            <Bell className="size-5" aria-hidden />
            <span aria-hidden>
              <Contador valor={naoLidas} className="absolute right-0 top-0.5 ring-2 ring-superficie" />
            </span>
          </button>
        </PopoverTrigger>
      </Dica>
      <PopoverContent side="right" align="end" sideOffset={8} className="flex max-h-[min(32rem,80dvh)] w-80 flex-col p-0">
        <h2 className="border-b border-borda px-3 py-2.5 text-[13px] font-semibold">Menções</h2>
        <div className="min-h-0 overflow-y-auto">
          <ListaMencoes aoAbrir={fechar} ativo={aberto} />
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** Lista das menções recentes do usuário; cada item abre a conversa. */
export function ListaMencoes({ aoAbrir, ativo = true }: { aoAbrir?: () => void; ativo?: boolean }) {
  const consulta = useMencoesRecentes(ativo)
  const membros = useMapaMembros()

  if (consulta.isPending) {
    return (
      <div className="flex flex-col gap-3 p-3" aria-label="Carregando menções">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex gap-2.5">
            <Skeleton className="size-8 shrink-0 rounded-full" />
            <div className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-3.5 w-3/4" />
              <Skeleton className="h-3 w-full" />
            </div>
          </div>
        ))}
      </div>
    )
  }
  if (consulta.isError) {
    return <EstadoErro texto="Não foi possível carregar." aoTentar={() => void consulta.refetch()} className="py-6" />
  }
  const itens = consulta.data ?? []
  if (itens.length === 0) {
    return <p className="px-4 py-8 text-center text-[13px] text-texto-3">Nenhuma menção ainda.</p>
  }
  return (
    <ul className="flex flex-col p-1">
      {itens.map((m) => (
        <li key={m.nota_id}>
          <ItemMencao mencao={m} membros={membros} aoAbrir={aoAbrir} />
        </li>
      ))}
    </ul>
  )
}

function ItemMencao({
  mencao,
  membros,
  aoAbrir,
}: {
  mencao: MencaoRecente
  membros: ReadonlyMap<string, { usuario_id: string; nome: string; foto_path: string | null }>
  aoAbrir?: () => void
}) {
  const autorId = mencao.nota?.autor_id
  const autor = autorId ? membros.get(autorId) : undefined
  const nomeAutor = autor?.nome ?? (membros.size > 0 ? 'Ex-membro' : 'Alguém')
  const lead = mencao.conversa?.lead
  const nomeLead = lead ? nomeOuTelefone(lead.nome, lead.telefone) : 'uma conversa'
  const naoLida = !mencao.lida_em
  return (
    <Link
      to={`/mensagens/${mencao.conversa_id}`}
      onClick={aoAbrir}
      className={cn(
        'flex gap-2.5 rounded-ui px-2.5 py-2 hover:bg-hover pointer-coarse:min-h-11',
        naoLida && 'bg-primaria-suave hover:bg-primaria-suave-2',
      )}
      data-nao-lida={naoLida || undefined}
    >
      <AvatarMembro membro={autor ?? null} className="mt-0.5 size-8 shrink-0 text-[11px]" />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className={cn('min-w-0 flex-1 text-[13px] leading-[18px] text-texto-2', naoLida && 'text-texto')}>
            <strong className="font-semibold text-texto">{nomeAutor}</strong> mencionou você em{' '}
            <strong className="font-semibold text-texto">{nomeLead}</strong>
          </span>
          <time dateTime={mencao.criado_em} className="shrink-0 text-[11px] tabular-nums text-texto-3">
            {tempoRelativo(mencao.criado_em)}
          </time>
        </span>
        {mencao.nota?.texto ? (
          <span className="mt-0.5 line-clamp-2 break-words text-xs text-texto-2">{mencao.nota.texto}</span>
        ) : null}
      </span>
      {naoLida ? (
        <span className="mt-2 size-2 shrink-0 rounded-full bg-primaria" role="img" aria-label="Não lida" />
      ) : null}
    </Link>
  )
}
