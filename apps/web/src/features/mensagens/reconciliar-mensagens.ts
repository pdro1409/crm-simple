import type { InfiniteData } from '@tanstack/react-query'
import type { Mensagem, MensagemStatus } from '@/lib/tipos'
import { deduplicarPorId } from '@/lib/utils'

/**
 * Reconciliação do cache de mensagens (funções puras).
 * O cache tem páginas da mais nova para a mais antiga; dentro da página, mais nova primeiro.
 * A bolha otimista tem id `tmp-…` e é trocada pela linha real (vinda da API ou do Realtime),
 * sem duplicar, em qualquer ordem de chegada.
 */

/** Mensagem no cache. `local` marca a bolha otimista (ainda sem confirmação da API). */
export type MensagemVista = Mensagem & { local?: { erro?: string; reenviar?: () => void; urlLocal?: string } }

/** Cursor composto da paginação: a última mensagem da página (`criado_em desc, id desc`). */
export type CursorMensagens = { criado_em: string; id: string }

export type PaginaMensagens = { itens: MensagemVista[]; proximo: CursorMensagens | null }

export type CacheMensagens = InfiniteData<PaginaMensagens, CursorMensagens | null>

export const ehTemporaria = (id: string) => id.startsWith('tmp-')

/** Filtro PostgREST do cursor: `criado_em < X ou (criado_em = X e id < Y)`. */
export function filtroCursor(c: CursorMensagens): string {
  const x = `"${c.criado_em}"`
  return `criado_em.lt.${x},and(criado_em.eq.${x},id.lt.${c.id})`
}

/** Ordem cronológica (mais antiga primeiro), sem ids repetidos. */
export function achatarMensagens(paginas: PaginaMensagens[] | undefined): MensagemVista[] {
  if (!paginas) return []
  return deduplicarPorId(paginas.flatMap((p) => p.itens)).reverse()
}

export function existe(d: CacheMensagens | undefined, id: string): boolean {
  return Boolean(d?.pages.some((p) => p.itens.some((m) => m.id === id)))
}

export function substituir(
  d: CacheMensagens,
  id: string,
  f: (m: MensagemVista) => MensagemVista | null,
): CacheMensagens {
  return {
    ...d,
    pages: d.pages.map((p) => ({
      ...p,
      itens: p.itens.flatMap((m) => {
        if (m.id !== id) return [m]
        const r = f(m)
        return r ? [r] : []
      }),
    })),
  }
}

export function inserirNoTopo(d: CacheMensagens | undefined, m: MensagemVista): CacheMensagens | undefined {
  if (!d) return d
  const [primeira = { itens: [], proximo: null }, ...resto] = d.pages
  return { ...d, pages: [{ ...primeira, itens: [m, ...primeira.itens] }, ...resto] }
}

const ORDEM_SAIDA: Partial<Record<MensagemStatus, number>> = { pendente: 0, enviada: 1, entregue: 2, lida: 3 }

/**
 * Funde a linha nova sobre a do cache. O status de saída não regride
 * (um INSERT ou uma resposta atrasada não desfaz um `entregue` que já chegou).
 */
export function mesclar(atual: MensagemVista, nova: Mensagem): MensagemVista {
  const a = ORDEM_SAIDA[atual.status]
  const n = ORDEM_SAIDA[nova.status]
  const status = a !== undefined && n !== undefined && n < a ? atual.status : nova.status
  return { ...atual, ...nova, status, local: undefined }
}

/** Bolha otimista equivalente à linha (a mais antiga, para casar na ordem de envio). */
function temporariaEquivalente(d: CacheMensagens, nova: Mensagem): MensagemVista | undefined {
  if (nova.origem !== 'crm' || nova.direcao !== 'saida') return undefined
  const todas = d.pages.flatMap((p) => p.itens)
  for (let i = todas.length - 1; i >= 0; i--) {
    const m = todas[i]!
    if (
      ehTemporaria(m.id) &&
      !m.local?.erro &&
      m.tipo === nova.tipo &&
      (m.texto ?? '') === (nova.texto ?? '')
    )
      return m
  }
  return undefined
}

/**
 * INSERT do Realtime: troca a bolha otimista equivalente ou põe no topo.
 * Se a linha já está no cache (veio da API ou de um INSERT repetido), o INSERT é a versão
 * mais antiga dela e é ignorado.
 */
export function aplicarInsert(d: CacheMensagens | undefined, nova: Mensagem): CacheMensagens | undefined {
  if (!d) return d
  if (existe(d, nova.id)) return d
  const temp = temporariaEquivalente(d, nova)
  if (temp) return substituir(d, temp.id, () => ({ ...nova, local: undefined }))
  return inserirNoTopo(d, nova)
}

/** UPDATE do Realtime: só mexe no que está no cache. */
export function aplicarUpdate(d: CacheMensagens | undefined, nova: Mensagem): CacheMensagens | undefined {
  if (!d || !existe(d, nova.id)) return d
  return substituir(d, nova.id, (m) => mesclar(m, nova))
}

/** DELETE do Realtime (assinado sem filtro): id desconhecido não muda nada. */
export function aplicarDelete(d: CacheMensagens | undefined, id: string | undefined): CacheMensagens | undefined {
  if (!d || !id || !existe(d, id)) return d
  return substituir(d, id, () => null)
}

/**
 * Resposta da API ao envio: troca a bolha `tempId` pela linha devolvida.
 * Se o INSERT do Realtime chegou antes (a linha já está no cache), a bolha some e a linha é fundida.
 */
export function aplicarRespostaEnvio(
  d: CacheMensagens | undefined,
  tempId: string,
  linha: Mensagem,
): CacheMensagens | undefined {
  if (!d) return d
  if (existe(d, linha.id)) {
    const semTemp = existe(d, tempId) ? substituir(d, tempId, () => null) : d
    return substituir(semTemp, linha.id, (m) => mesclar(m, linha))
  }
  if (existe(d, tempId)) return substituir(d, tempId, () => ({ ...linha, local: undefined }))
  return inserirNoTopo(d, linha)
}

/** Linha de `mensagens` devolvida pela API (`POST …/mensagens` e `…/midia`)? */
export function ehLinhaMensagem(r: unknown): r is Mensagem {
  if (!r || typeof r !== 'object') return false
  const o = r as Partial<Mensagem>
  return typeof o.id === 'string' && typeof o.conversa_id === 'string' && typeof o.status === 'string'
}
