import { normalizarTelefone } from '../telefone.js';

/**
 * Chamada perdida vinda da Evolution v2. Parser puro e isolado porque o formato não é documentado com precisão.
 *
 * Suposições (docs/plano-fundacao.md, "Tipos de mensagem"):
 *  1. Evento `call` (webhook com CALL ligado): a Evolution repassa o `CallEvent` do Baileys, um objeto ou uma lista:
 *     `{ id, from, chatId?, callerPn?, isGroup, isVideo, status, date, offline }`.
 *     Status do Baileys: offer, ringing, accept, reject, timeout, terminate. Sem estado entre eventos, só dá para
 *     afirmar "perdida" em `timeout` (ninguém atendeu) e `reject` (recusada no aparelho ou pela opção rejectCall
 *     da Evolution). `terminate` também chega quando a ligação foi atendida e terminou, então é ignorado.
 *     No código da Evolution (main, 2026-12) o `data` é um objeto (`events.call[0]`), com `date` em ISO.
 *  2. `messages.upsert` com `messageStubType` CALL_MISSED_VOICE (40) / CALL_MISSED_VIDEO (41): o Baileys cria essa
 *     mensagem de registro no timeout, mas a Evolution atual a descarta (não tem `message`). Fica tratado para
 *     versões que a repassem. O banco deduplica pelo id e, só entre as duas origens (`origem`), pela janela de
 *     2 minutos na mesma conversa e do mesmo tipo (o mesmo toque chega com ids diferentes por cada uma).
 */
export interface ChamadaPerdida {
  telefone: string;
  externoId: string;
  video: boolean;
  criadoEm: Date | null;
  /** 'evento': evento `call`. 'registro': messageStubType de chamada perdida no messages.upsert. */
  origem: 'evento' | 'registro';
}

export type ResultadoChamada =
  | { tipo: 'chamada'; chamada: ChamadaPerdida }
  | { tipo: 'ignorado'; motivo: string; alertar?: true };

type Obj = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

const STATUS_PERDIDA = new Set(['timeout', 'reject']);
/** WAMessageStubType do Baileys. */
const STUB_CHAMADA_PERDIDA: Record<string, boolean> = {
  '40': false,
  '41': true,
  CALL_MISSED_VOICE: false,
  CALL_MISSED_VIDEO: true,
};

/** Data em ISO, segundos ou milissegundos. */
export function lerData(v: unknown): Date | null {
  if (typeof v === 'string' && !/^\d+$/.test(v)) {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  if (!Number.isFinite(n) || n <= 0) return null;
  return new Date(n < 1e12 ? n * 1000 : n);
}

function telefoneDoJid(jid: string | null, alternativo: string | null): string | null | 'ignorar' {
  if (!jid) return normalizarTelefone(alternativo);
  if (jid.endsWith('@g.us') || jid.endsWith('@broadcast') || jid.endsWith('@newsletter')) return 'ignorar';
  if (jid.endsWith('@lid')) return normalizarTelefone(alternativo);
  return normalizarTelefone(jid);
}

/** Um item do evento `call`. */
export function interpretarEventoChamada(d: Obj): ResultadoChamada {
  const id = str(d.id);
  const status = (str(d.status) ?? '').toLowerCase();
  if (!id) return { tipo: 'ignorado', motivo: 'chamada sem id' };
  if (d.isGroup === true) return { tipo: 'ignorado', motivo: 'chamada de grupo' };
  if (d.fromMe === true) return { tipo: 'ignorado', motivo: 'chamada feita pelo número da conexão' };
  if (!STATUS_PERDIDA.has(status)) return { tipo: 'ignorado', motivo: `chamada ${status || 'sem status'}` };
  const telefone = telefoneDoJid(str(d.from) ?? str(d.chatId), str(d.callerPn) ?? str(d.fromPn));
  if (telefone === 'ignorar') return { tipo: 'ignorado', motivo: 'chamada de grupo' };
  if (!telefone) return { tipo: 'ignorado', motivo: 'chamada sem telefone identificável', alertar: true };
  return { tipo: 'chamada', chamada: { telefone, externoId: id, video: d.isVideo === true, criadoEm: lerData(d.date), origem: 'evento' } };
}

/**
 * Registro de chamada perdida dentro de `messages.upsert`. Devolve null quando a mensagem não é de chamada (o
 * parser de mensagens segue). `telefone` já vem resolvido pela chave da mensagem.
 */
export function chamadaDaMensagem(
  d: Obj,
  base: { externoId: string; telefone: string; fromMe: boolean; criadoEm: Date | null },
): ResultadoChamada | null {
  const stub = d.messageStubType;
  if (stub === undefined || stub === null || !Object.hasOwn(STUB_CHAMADA_PERDIDA, String(stub))) return null;
  if (base.fromMe) return { tipo: 'ignorado', motivo: 'chamada feita pelo número da conexão' };
  return { tipo: 'chamada', chamada: { ...semFromMe(base), video: STUB_CHAMADA_PERDIDA[String(stub)]!, origem: 'registro' } };
}

function semFromMe(b: { externoId: string; telefone: string; criadoEm: Date | null }) {
  return { externoId: b.externoId, telefone: b.telefone, criadoEm: b.criadoEm };
}
