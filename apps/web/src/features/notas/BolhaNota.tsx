import { useMemo } from 'react'
import { Lock } from 'lucide-react'
import { AvatarMembro } from '@/components/avatar-membro'
import { horaCurta } from '@/lib/formato'
import { partesDaNota } from './mencoes'
import type { NotaInterna } from './tipos'

type MembroNota = { usuario_id: string; nome: string; foto_path: string | null }

/**
 * Nota interna no chat: balão amarelo centralizado, cadeado + "Nota interna", foto e nome do autor, hora e o
 * texto (quebras de linha preservadas, sem formatação do WhatsApp) com cada "@Nome" mencionado em destaque.
 */
export function BolhaNota({
  nota,
  membros,
}: {
  nota: Pick<NotaInterna, 'id' | 'autor_id' | 'texto' | 'mencoes' | 'criado_em'>
  /** Mapa de `membros` da conta. Vazio = ainda carregando (ninguém pisca como "Ex-membro"). */
  membros: ReadonlyMap<string, MembroNota>
}) {
  const carregados = membros.size > 0
  const autor = nota.autor_id ? membros.get(nota.autor_id) : undefined
  const nomeAutor = autor?.nome ?? (carregados ? 'Ex-membro' : '')
  const partes = useMemo(
    () =>
      partesDaNota(
        nota.texto,
        nota.mencoes.map((id) => membros.get(id)?.nome ?? ''),
      ),
    [nota.texto, nota.mencoes, membros],
  )

  return (
    <div className="my-2 flex justify-center" data-nota-id={nota.id}>
      <article
        aria-label={nomeAutor ? `Nota interna de ${nomeAutor}` : 'Nota interna'}
        className="w-full max-w-[min(32rem,92%)] rounded-cartao border border-nota-borda bg-nota px-3 py-2 text-texto shadow-bolha"
      >
        <header className="flex min-w-0 items-center gap-1.5 text-xs text-nota-texto">
          <Lock className="size-3.5 shrink-0" aria-hidden />
          <span className="shrink-0 font-semibold">Nota interna</span>
          <span aria-hidden className="shrink-0">
            ·
          </span>
          <AvatarMembro membro={autor ?? null} className="size-5 shrink-0 text-[9px]" />
          <span className="min-w-0 truncate font-medium">{nomeAutor}</span>
          <time dateTime={nota.criado_em} className="ml-auto shrink-0 pl-2 tabular-nums">
            {horaCurta(nota.criado_em)}
          </time>
        </header>
        <p className="mt-1 whitespace-pre-wrap break-words text-[14.2px] leading-[19px]">
          {partes.map((p, i) =>
            p.mencao ? (
              <strong key={i} className="font-semibold text-nota-mencao">
                {p.texto}
              </strong>
            ) : (
              <span key={i}>{p.texto}</span>
            ),
          )}
        </p>
      </article>
    </div>
  )
}
