import { useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, type LucideIcon } from 'lucide-react'
import { AvatarMembro } from '@/components/avatar-membro'
import { dataHora } from '@/lib/formato'
import { cn } from '@/lib/utils'

/** Quem fez o evento: o membro (para a foto) e o nome mostrado ("Ana", "Automação", "Ex-atendente"). */
export type AutorTimeline = {
  nome: string
  membro: { usuario_id: string; nome: string; foto_path: string | null } | null
}

/**
 * Item genérico da timeline. Qualquer fonte (movimentos e eventos da ficha, eventos de atendimento…) vira esta
 * forma num mapeador puro e entra na mesma lista.
 */
export type ItemTimeline = {
  id: string
  /** Chave do filtro por tipo (ex.: 'funil', 'dados', 'telefones', 'notas'). */
  tipo: string
  icone: LucideIcon
  /** Texto do evento; nomes e valores em destaque com `<Destaque>`. */
  texto: ReactNode
  /** Conteúdo extra, aberto pelo chevron do cartão. */
  detalhes?: ReactNode
  autor: AutorTimeline
  /** ISO. */
  data: string
}

/** Nome ou valor em destaque no texto de um item. */
export function Destaque({ children }: { children: ReactNode }) {
  return <span className="font-medium text-primaria-texto">{children}</span>
}

/**
 * Timeline vertical: bolinha de 28 px com o ícone do tipo, ligada à próxima por uma linha de 2 px; à direita, o cartão
 * com o texto (chevron para os detalhes, quando há) e o rodapé com o autor e a data `dd/MM/yyyy HH:mm`.
 */
export function Timeline({ itens, rotulo }: { itens: ItemTimeline[]; rotulo: string }) {
  return (
    <ol className="flex flex-col" aria-label={rotulo}>
      {itens.map((item, i) => (
        <ItemDaTimeline key={item.id} item={item} ultimo={i === itens.length - 1} />
      ))}
    </ol>
  )
}

function ItemDaTimeline({ item, ultimo }: { item: ItemTimeline; ultimo: boolean }) {
  const [aberto, setAberto] = useState(false)
  const Icone = item.icone
  return (
    <li className={cn('relative flex min-w-0 gap-2.5', !ultimo && 'pb-3')} data-tipo={item.tipo}>
      {!ultimo ? <span aria-hidden className="absolute bottom-0 left-[13px] top-7 w-0.5 bg-borda" /> : null}
      <span
        aria-hidden
        className="relative z-[1] inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-tag-roxo-fundo text-tag-roxo-texto"
      >
        <Icone className="size-3.5" />
      </span>
      <article className="min-w-0 flex-1 overflow-hidden rounded-ui border border-borda bg-superficie">
        <div className="flex min-w-0 items-start gap-1 px-3 py-2">
          <p className="min-w-0 flex-1 break-words text-[13px] leading-5 text-texto">{item.texto}</p>
          {item.detalhes ? (
            <button
              type="button"
              aria-expanded={aberto}
              aria-label={aberto ? 'Ocultar detalhes' : 'Ver detalhes'}
              onClick={() => setAberto((v) => !v)}
              className="-mr-1.5 -mt-1 inline-flex size-8 shrink-0 items-center justify-center rounded-ui text-texto-3 hover:bg-hover hover:text-texto focus-visible:outline-2 focus-visible:outline-foco pointer-coarse:size-11"
            >
              {aberto ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
            </button>
          ) : null}
        </div>
        {item.detalhes && aberto ? (
          <div className="border-t border-borda px-3 py-2 text-xs leading-5 text-texto-2">{item.detalhes}</div>
        ) : null}
        <footer className="flex min-w-0 items-center justify-between gap-2 border-t border-borda bg-superficie-2 px-3 py-1.5 text-xs">
          <span className="flex min-w-0 items-center gap-1.5">
            <AvatarMembro membro={item.autor.membro} className="size-5 text-[9px]" />
            <span className="truncate text-texto-2" title={item.autor.nome}>
              {item.autor.nome}
            </span>
          </span>
          <time dateTime={item.data} className="shrink-0 tabular-nums text-texto-3">
            {dataHora(item.data)}
          </time>
        </footer>
      </article>
    </li>
  )
}
