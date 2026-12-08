import { useState } from 'react'
import { iniciais } from '@/lib/formato'
import { cn } from '@/lib/utils'

/** Fundo suave + texto escuro da paleta das tags (contraste AA), escolhido pelo nome. */
const CORES = [
  'bg-tag-azul-fundo text-tag-azul-texto',
  'bg-tag-verde-fundo text-tag-verde-texto',
  'bg-tag-roxo-fundo text-tag-roxo-texto',
  'bg-tag-laranja-fundo text-tag-laranja-texto',
  'bg-tag-rosa-fundo text-tag-rosa-texto',
  'bg-tag-amarelo-fundo text-tag-amarelo-texto',
  'bg-tag-vermelho-fundo text-tag-vermelho-texto',
] as const

export function corDoAvatar(semente: string): string {
  let h = 0
  for (let i = 0; i < semente.length; i++) h = (h * 31 + semente.charCodeAt(i)) | 0
  return CORES[Math.abs(h) % CORES.length]!
}

export function Avatar({
  nome,
  semente,
  neutro,
  className,
  titulo,
  src,
}: {
  nome: string | null | undefined
  /** Foto (URL). Se faltar ou falhar ao carregar, mostra as iniciais. */
  src?: string | null
  /** Define a cor (ex.: id do lead). Padrão: o próprio nome. */
  semente?: string
  /** Avatar cinza, sem cor. */
  neutro?: boolean
  className?: string
  /** Quando informado, o avatar é anunciado com esse rótulo. */
  titulo?: string
}) {
  const [falhou, setFalhou] = useState<string | null>(null)
  const comFoto = Boolean(src) && falhou !== src
  return (
    <span
      aria-hidden={titulo ? undefined : true}
      role={titulo ? 'img' : undefined}
      aria-label={titulo}
      title={titulo}
      className={cn(
        'inline-flex size-9 shrink-0 select-none items-center justify-center overflow-hidden rounded-full text-xs font-semibold',
        neutro ? 'bg-selecionado text-texto-2' : corDoAvatar(semente ?? nome ?? ''),
        className,
      )}
    >
      {comFoto ? (
        <img
          src={src!}
          alt=""
          className="size-full rounded-[inherit] object-cover"
          loading="lazy"
          onError={() => setFalhou(src ?? null)}
        />
      ) : (
        iniciais(nome)
      )}
    </span>
  )
}
