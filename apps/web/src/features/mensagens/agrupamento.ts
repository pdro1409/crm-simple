import { chaveDia } from '@/lib/formato'
import type { Mensagem } from '@/lib/tipos'
import { chaveAutor } from './autoria'

/** Lugar da bolha num bloco seguido do mesmo autor (mesmo dia e mesmo lado), como nos grupos do WhatsApp. */
export type PosicaoGrupo = 'unica' | 'primeira' | 'meio' | 'ultima'

export type ItemHistorico = { novoDia: boolean; posicao: PosicaoGrupo }

type MensagemGrupo = Pick<Mensagem, 'id' | 'direcao' | 'origem' | 'enviado_por' | 'assinatura' | 'criado_em'>

/**
 * Posição de cada mensagem (em ordem cronológica) no seu bloco. Quebra o bloco: troca de dia, de lado, de autor
 * (atendente, automação, fora do horário, celular), o separador de não lidas e a nota interna (`quebra`: id ou
 * ids das mensagens que começam bloco novo).
 */
export function agruparMensagens(
  mensagens: readonly MensagemGrupo[],
  euId: string,
  quebra?: string | null | ReadonlySet<string>,
): ItemHistorico[] {
  const quebraAntes = (id: string) => (typeof quebra === 'string' ? id === quebra : Boolean(quebra?.has(id)))
  const juntas = (a: MensagemGrupo | undefined, b: MensagemGrupo | undefined) =>
    Boolean(a && b) &&
    !quebraAntes(b!.id) &&
    chaveDia(a!.criado_em) === chaveDia(b!.criado_em) &&
    a!.direcao === b!.direcao &&
    chaveAutor(a!, euId) === chaveAutor(b!, euId)
  return mensagens.map((m, i) => {
    const anterior = mensagens[i - 1]
    const comAnterior = juntas(anterior, m)
    const comProxima = juntas(m, mensagens[i + 1])
    const posicao: PosicaoGrupo = comAnterior ? (comProxima ? 'meio' : 'ultima') : comProxima ? 'primeira' : 'unica'
    return { novoDia: !anterior || chaveDia(anterior.criado_em) !== chaveDia(m.criado_em), posicao }
  })
}

export const primeiraDoGrupo = (p: PosicaoGrupo) => p === 'unica' || p === 'primeira'
export const ultimaDoGrupo = (p: PosicaoGrupo) => p === 'unica' || p === 'ultima'

/**
 * Onde entra o separador "N mensagens não lidas": antes da N-ésima mensagem recebida contando do fim. Se há menos
 * recebidas carregadas que `naoLidas`, fica antes da mais antiga carregada (e a contagem é a que se vê).
 */
export function separadorNaoLidas(
  mensagens: readonly Pick<Mensagem, 'id' | 'direcao'>[],
  naoLidas: number,
): { id: string; quantidade: number } | null {
  if (naoLidas <= 0) return null
  let vistas = 0
  let id: string | null = null
  for (let i = mensagens.length - 1; i >= 0 && vistas < naoLidas; i--) {
    if (mensagens[i]!.direcao !== 'entrada') continue
    vistas += 1
    id = mensagens[i]!.id
  }
  return id ? { id, quantidade: vistas } : null
}

export function rotuloNaoLidas(n: number): string {
  return n === 1 ? '1 mensagem não lida' : `${n} mensagens não lidas`
}
