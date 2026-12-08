import { CORES_TAG, type CorTag } from '@/lib/tipos'

export const ROTULO_COR: Record<CorTag, string> = {
  cinza: 'Cinza',
  vermelho: 'Vermelho',
  laranja: 'Laranja',
  amarelo: 'Amarelo',
  verde: 'Verde',
  azul: 'Azul',
  roxo: 'Roxo',
  rosa: 'Rosa',
}

/** Classes fixas (o Tailwind precisa vê-las literais). */
export const CLASSE_COR: Record<CorTag, string> = {
  cinza: 'bg-tag-cinza-fundo text-tag-cinza-texto',
  vermelho: 'bg-tag-vermelho-fundo text-tag-vermelho-texto',
  laranja: 'bg-tag-laranja-fundo text-tag-laranja-texto',
  amarelo: 'bg-tag-amarelo-fundo text-tag-amarelo-texto',
  verde: 'bg-tag-verde-fundo text-tag-verde-texto',
  azul: 'bg-tag-azul-fundo text-tag-azul-texto',
  roxo: 'bg-tag-roxo-fundo text-tag-roxo-texto',
  rosa: 'bg-tag-rosa-fundo text-tag-rosa-texto',
}

export function corValida(cor: string): CorTag {
  return (CORES_TAG as readonly string[]).includes(cor) ? (cor as CorTag) : 'cinza'
}
