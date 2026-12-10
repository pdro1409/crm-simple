import type { Database } from '@/lib/tipos-db'

type T = Database['public']['Tables']

export type NotaInterna = T['notas_internas']['Row']
export type NotaMencao = T['nota_mencoes']['Row']

/** Menção do usuário com a nota e o lead da conversa (lista do sino). */
export type MencaoRecente = Pick<NotaMencao, 'nota_id' | 'conversa_id' | 'criado_em' | 'lida_em'> & {
  nota: Pick<NotaInterna, 'id' | 'autor_id' | 'texto' | 'mencoes'> | null
  conversa: { id: string; lead: { nome: string | null; telefone: string } | null } | null
}

/** Resposta de `POST /api/conversas/:id/notas`. */
export type RespostaNota = { nota: NotaInterna; mencoesIgnoradas: string[] }
