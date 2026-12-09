import { normalizarTelefone } from '../telefone.js';
import type { EstadoConexao } from './provedor.js';

/** Parser puro (sem I/O) do webhook da Evolution v2 para eventos normalizados. */

export type TipoMensagem = 'texto' | 'imagem' | 'audio' | 'video' | 'documento' | 'nao_suportada';
export type StatusEntrega = 'enviada' | 'entregue' | 'lida' | 'falhou';

/** A mídia sempre é baixada depois (baixarMidia); o webhook é configurado com base64: false. */
export interface MidiaRecebida {
  mime: string | null;
  nomeArquivo: string | null;
}

/** Mensagem citada numa resposta (contextInfo.stanzaId e o trecho de contextInfo.quotedMessage). */
export interface CitacaoRecebida {
  externoId: string;
  /** Até 140 caracteres; mídia sem legenda vira "📷 Foto", "🎤 Áudio", "📄 nome.pdf"… */
  previa: string | null;
}

export interface MensagemRecebida {
  externoId: string;
  fromMe: boolean;
  telefone: string;
  nome: string | null;
  criadoEm: Date | null;
  tipo: TipoMensagem;
  texto: string | null;
  midia: MidiaRecebida | null;
  citacao: CitacaoRecebida | null;
}

/** Reação a uma mensagem da conversa. `emoji` vazio = reação removida. */
export interface ReacaoRecebida {
  telefone: string;
  /** Reação feita pelo número da conexão (celular ou eco do envio pelo CRM). */
  fromMe: boolean;
  /** externo_id da mensagem que recebeu a reação. */
  alvoExternoId: string;
  emoji: string;
}

export type EventoWebhook =
  | { tipo: 'mensagem'; mensagem: MensagemRecebida }
  | { tipo: 'reacao'; reacao: ReacaoRecebida }
  | { tipo: 'status'; externoId: string; status: StatusEntrega }
  | { tipo: 'conexao'; estado: EstadoConexao; numero: string | null }
  /** `alertar`: vale um warn no log (ex.: telefone não identificado). */
  | { tipo: 'ignorado'; motivo: string; alertar?: true };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

function nomeEvento(v: unknown): string {
  return (str(v) ?? '').toLowerCase().replace(/_/g, '.');
}

/**
 * Tipos ignorados: não gravam e não reabrem o lead. Edição, voto de enquete e mensagens de protocolo
 * não contam como mensagem. Reação vira o evento 'reacao' (também não é mensagem nem reabre o lead).
 */
const TIPOS_IGNORADOS = new Set([
  'protocolMessage',
  'senderKeyDistributionMessage',
  'editedMessage',
  'pollUpdateMessage',
  'messageContextInfo',
]);

/** Texto mostrado para tipos que o CRM não exibe. Fora daqui: "Mensagem não suportada". */
const ROTULOS_NAO_SUPORTADA: Record<string, string> = {
  stickerMessage: 'Figurinha',
  locationMessage: 'Localização',
  liveLocationMessage: 'Localização',
  contactMessage: 'Contato',
  contactsArrayMessage: 'Contato',
  pollCreationMessage: 'Enquete',
  pollCreationMessageV2: 'Enquete',
  pollCreationMessageV3: 'Enquete',
};

const STATUS: Record<string, StatusEntrega> = {
  SERVER_ACK: 'enviada',
  DELIVERY_ACK: 'entregue',
  READ: 'lida',
  PLAYED: 'lida',
  ERROR: 'falhou',
};

export function interpretarWebhook(corpo: unknown): EventoWebhook[] {
  const raiz = obj(corpo);
  const evento = nomeEvento(raiz.event);
  const itens = Array.isArray(raiz.data) ? raiz.data : [raiz.data];

  switch (evento) {
    case 'messages.upsert':
      return itens.map((d) => interpretarMensagem(obj(d)));
    case 'messages.update':
      return itens.map((d) => interpretarStatus(obj(d)));
    case 'connection.update':
      return itens.map((d) => interpretarConexao(obj(d), raiz));
    default:
      return [{ tipo: 'ignorado', motivo: `evento ${evento || 'vazio'}` }];
  }
}

function telefoneDaChave(key: Obj): string | null | 'ignorar' {
  const jid = str(key.remoteJid);
  if (!jid) return null;
  if (jid.endsWith('@g.us') || jid.endsWith('@broadcast') || jid === 'status@broadcast' || jid.endsWith('@newsletter')) {
    return 'ignorar';
  }
  if (jid.endsWith('@lid')) {
    const alt = str(key.remoteJidAlt) ?? str(key.senderPn);
    return alt ? normalizarTelefone(alt) : null;
  }
  return normalizarTelefone(jid);
}

function lerTimestamp(v: unknown): Date | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  if (!Number.isFinite(n) || n <= 0) return null;
  return new Date(n * 1000);
}

function interpretarMensagem(d: Obj): EventoWebhook {
  const key = obj(d.key);
  const externoId = str(key.id);
  if (!externoId) return { tipo: 'ignorado', motivo: 'mensagem sem key.id' };

  const telefone = telefoneDaChave(key);
  if (telefone === 'ignorar') return { tipo: 'ignorado', motivo: 'grupo, status ou broadcast' };
  if (!telefone) return { tipo: 'ignorado', motivo: 'telefone não identificado (@lid sem número alternativo)', alertar: true };

  const message = obj(d.message);
  const messageType =
    str(d.messageType) ?? Object.keys(message).find((k) => k !== 'messageContextInfo' && k !== 'base64') ?? 'desconhecido';
  if (TIPOS_IGNORADOS.has(messageType)) return { tipo: 'ignorado', motivo: `tipo ${messageType}` };

  const fromMe = key.fromMe === true;
  if (messageType === 'reactionMessage') {
    const reacao = obj(message.reactionMessage);
    const alvoExternoId = str(obj(reacao.key).id);
    if (!alvoExternoId) return { tipo: 'ignorado', motivo: 'reação sem key.id da mensagem' };
    // text vazio ou ausente: a reação foi removida.
    const emoji = typeof reacao.text === 'string' ? reacao.text.trim() : '';
    return { tipo: 'reacao', reacao: { telefone, fromMe, alvoExternoId, emoji } };
  }
  const base = {
    externoId,
    fromMe,
    telefone,
    // pushName de mensagem fromMe é o nome do próprio dono do número.
    nome: fromMe ? null : str(d.pushName),
    criadoEm: lerTimestamp(d.messageTimestamp),
    citacao: lerCitacao(d, message),
  };

  const texto = str(message.conversation) ?? str(obj(message.extendedTextMessage).text);
  if (texto !== null && (messageType === 'conversation' || messageType === 'extendedTextMessage' || !hasMidia(message))) {
    return { tipo: 'mensagem', mensagem: { ...base, tipo: 'texto', texto, midia: null } };
  }

  const midias: [string, TipoMensagem][] = [
    ['imageMessage', 'imagem'],
    ['audioMessage', 'audio'],
    ['videoMessage', 'video'],
    ['documentMessage', 'documento'],
  ];
  for (const [campo, tipo] of midias) {
    if (message[campo]) {
      const m = obj(message[campo]);
      return {
        tipo: 'mensagem',
        mensagem: {
          ...base,
          tipo,
          texto: str(m.caption),
          midia: { mime: str(m.mimetype), nomeArquivo: str(m.fileName) },
        },
      };
    }
  }
  const docComLegenda = obj(obj(obj(message.documentWithCaptionMessage).message).documentMessage);
  if (Object.keys(docComLegenda).length > 0) {
    return {
      tipo: 'mensagem',
      mensagem: {
        ...base,
        tipo: 'documento',
        texto: str(docComLegenda.caption),
        midia: { mime: str(docComLegenda.mimetype), nomeArquivo: str(docComLegenda.fileName) },
      },
    };
  }

  const rotulo = ROTULOS_NAO_SUPORTADA[messageType] ?? 'Mensagem não suportada';
  return { tipo: 'mensagem', mensagem: { ...base, tipo: 'nao_suportada', texto: rotulo, midia: null } };
}

const LIMITE_PREVIA_CITACAO = 140;

/**
 * contextInfo fica dentro do conteúdo da mensagem (extendedTextMessage, imageMessage…); a Evolution v2
 * também o repete no topo de `data`. Sem stanzaId não há citação.
 */
function lerCitacao(d: Obj, message: Obj): CitacaoRecebida | null {
  const candidatos = [obj(d.contextInfo)];
  for (const v of Object.values(message)) candidatos.push(obj(obj(v).contextInfo));
  candidatos.push(obj(obj(obj(obj(message.documentWithCaptionMessage).message).documentMessage).contextInfo));
  const ctx = candidatos.find((c) => str(c.stanzaId));
  if (!ctx) return null;
  return { externoId: str(ctx.stanzaId)!, previa: previaCitada(obj(ctx.quotedMessage)) };
}

function previaCitada(q: Obj): string | null {
  const corta = (t: string | null) => (t ? Array.from(t).slice(0, LIMITE_PREVIA_CITACAO).join('') : null);
  const texto = str(q.conversation) ?? str(obj(q.extendedTextMessage).text);
  if (texto) return corta(texto);
  const legenda = (campo: string) => str(obj(q[campo]).caption);
  if (q.imageMessage) return corta(`📷 ${legenda('imageMessage') ?? 'Foto'}`);
  if (q.videoMessage) return corta(`🎬 ${legenda('videoMessage') ?? 'Vídeo'}`);
  if (q.audioMessage) {
    const s = Number(obj(q.audioMessage).seconds);
    return Number.isFinite(s) && s > 0 ? `🎤 Áudio (${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')})` : '🎤 Áudio';
  }
  const doc = q.documentMessage ? obj(q.documentMessage) : obj(obj(obj(q.documentWithCaptionMessage).message).documentMessage);
  if (Object.keys(doc).length > 0) return corta(`📄 ${str(doc.fileName) ?? str(doc.caption) ?? 'Documento'}`);
  if (q.stickerMessage) return 'Figurinha';
  return null;
}

function hasMidia(message: Obj): boolean {
  return ['imageMessage', 'audioMessage', 'videoMessage', 'documentMessage', 'documentWithCaptionMessage'].some(
    (k) => Boolean(message[k]),
  );
}

function interpretarStatus(d: Obj): EventoWebhook {
  const externoId = str(d.keyId) ?? str(obj(d.key).id);
  const bruto = str(d.status);
  const status = bruto ? STATUS[bruto.toUpperCase()] : undefined;
  if (!externoId || !status) return { tipo: 'ignorado', motivo: `status ${bruto ?? 'vazio'}` };
  return { tipo: 'status', externoId, status };
}

function interpretarConexao(d: Obj, raiz: Obj): EventoWebhook {
  const state = str(d.state);
  if (!state) return { tipo: 'ignorado', motivo: 'connection.update sem state' };
  const estado: EstadoConexao = state === 'open' ? 'conectado' : state === 'connecting' ? 'aguardando_qr' : 'desconectado';
  const numero = estado === 'conectado' ? normalizarTelefone(str(d.wuid) ?? str(raiz.sender)) : null;
  return { tipo: 'conexao', estado, numero };
}
