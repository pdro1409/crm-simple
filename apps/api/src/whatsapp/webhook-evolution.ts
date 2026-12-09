import { normalizarTelefone } from '../telefone.js';
import { chamadaDaMensagem, interpretarEventoChamada, lerData, type ChamadaPerdida } from './chamada-evolution.js';
import type { EstadoConexao } from './provedor.js';
import { lerVcard, type ContatoCompartilhado } from './vcard.js';

/** Parser puro (sem I/O) do webhook da Evolution v2 para eventos normalizados. */

export type TipoMensagem =
  | 'texto'
  | 'imagem'
  | 'audio'
  | 'video'
  | 'documento'
  | 'figurinha'
  | 'localizacao'
  | 'contato'
  | 'enquete'
  | 'visualizacao_unica'
  | 'nao_suportada';

/** Conteúdo estruturado dos tipos novos (vai para mensagens.dados). */
export type DadosMensagem =
  | { animada: boolean; hash?: string }
  | {
      latitude: number;
      longitude: number;
      nome: string | null;
      endereco: string | null;
      ao_vivo: boolean;
      legenda?: string | null;
    }
  | { contatos: ContatoCompartilhado[] }
  | { pergunta: string; opcoes: string[]; multipla: boolean }
  | { midia: 'imagem' | 'video' | 'audio' };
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
  dados: DadosMensagem | null;
}

/**
 * Mensagem do WhatsApp apagada ou editada. Telefone e lado (`fromMe`) dizem quem apagou ou editou e vêm sempre da
 * key de fora (a do envelope, preenchida pelo servidor do WhatsApp). O banco só aplica se o autor do evento é o
 * autor da mensagem: o lead (fromMe false) só mexe em mensagem de entrada da conversa dele; o número da conexão
 * (fromMe true), em mensagem de saída. Autor desconhecido (null) não altera nada (a API registra em log).
 */
export interface AlvoAlteracao {
  telefone: string | null;
  /** Quem apagou ou editou é o número da conexão (alvo é uma mensagem enviada). */
  fromMe: boolean | null;
  externoId: string;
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
  | { tipo: 'chamada'; chamada: ChamadaPerdida }
  | { tipo: 'apagada'; alvo: AlvoAlteracao }
  | { tipo: 'editada'; alvo: AlvoAlteracao; texto: string; editadaEm: Date | null }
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
 * Tipos ignorados: não gravam e não reabrem o lead. Voto de enquete e mensagens de protocolo (fora apagar e
 * editar, que viram os eventos 'apagada' e 'editada') não contam como mensagem. Reação vira o evento 'reacao'.
 */
const TIPOS_IGNORADOS = new Set([
  'protocolMessage',
  'senderKeyDistributionMessage',
  'editedMessage',
  'pollUpdateMessage',
  'messageContextInfo',
]);

/** Limites do conteúdo estruturado (o banco aceita até 16 KB em mensagens.dados). */
const MAX_CONTATOS = 10;
const MAX_OPCOES_ENQUETE = 12;
const MAX_TEXTO_DADOS = 300;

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
    case 'call':
      return itens.map((d) => interpretarEventoChamada(obj(d)));
    case 'messages.delete':
      return itens.map((d) => interpretarApagadaEvento(obj(d)));
    case 'messages.edited':
      return itens.map((d) => interpretarEditadaEvento(obj(d)));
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
  const fromMe = key.fromMe === true;

  // Apagar e editar chegam como protocolMessage (direto ou dentro de editedMessage).
  const protocolo = protocoloDe(message);
  if (protocolo) {
    const alteracao = interpretarProtocolo(protocolo, telefone, fromMe, lerTimestamp(d.messageTimestamp));
    if (alteracao) return alteracao;
  }
  const chamada = chamadaDaMensagem(d, { externoId, telefone, fromMe, criadoEm: lerTimestamp(d.messageTimestamp) });
  if (chamada) return chamada;

  if (TIPOS_IGNORADOS.has(messageType)) return { tipo: 'ignorado', motivo: `tipo ${messageType}` };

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
    return { tipo: 'mensagem', mensagem: { ...base, tipo: 'texto', texto, midia: null, dados: null } };
  }

  const especial = interpretarTipoNovo(message);
  if (especial) return { tipo: 'mensagem', mensagem: { ...base, ...especial } };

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
          dados: null,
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
        dados: null,
      },
    };
  }

  return { tipo: 'mensagem', mensagem: { ...base, tipo: 'nao_suportada', texto: 'Mensagem não suportada', midia: null, dados: null } };
}

type ConteudoNovo = Pick<MensagemRecebida, 'tipo' | 'texto' | 'midia' | 'dados'>;

const corta = (v: unknown, max = MAX_TEXTO_DADOS): string | null => {
  const s = str(typeof v === 'string' ? v.trim() : null);
  return s ? Array.from(s).slice(0, max).join('') : null;
};

const numero = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** Mídia de visualização única: o envelope (viewOnceMessage*) ou o flag `viewOnce` no próprio conteúdo. */
function visualizacaoUnica(message: Obj): ConteudoNovo | null {
  const candidatos = [
    obj(obj(message.viewOnceMessage).message),
    obj(obj(message.viewOnceMessageV2).message),
    obj(obj(message.viewOnceMessageV2Extension).message),
  ];
  const temEnvelope = Boolean(message.viewOnceMessage || message.viewOnceMessageV2 || message.viewOnceMessageV2Extension);
  const tipoDe = (m: Obj): 'imagem' | 'video' | 'audio' | null =>
    m.imageMessage ? 'imagem' : m.videoMessage ? 'video' : m.audioMessage ? 'audio' : null;
  if (temEnvelope) {
    const midia = candidatos.map(tipoDe).find(Boolean) ?? 'imagem';
    return { tipo: 'visualizacao_unica', texto: null, midia: null, dados: { midia } };
  }
  for (const [campo, midia] of [
    ['imageMessage', 'imagem'],
    ['videoMessage', 'video'],
    ['audioMessage', 'audio'],
  ] as const) {
    if (obj(message[campo]).viewOnce === true) return { tipo: 'visualizacao_unica', texto: null, midia: null, dados: { midia } };
  }
  return null;
}

/** Figurinha, localização, contato, enquete e visualização única. Null: não é nenhum deles. */
function interpretarTipoNovo(message: Obj): ConteudoNovo | null {
  const unica = visualizacaoUnica(message);
  if (unica) return unica;

  if (message.stickerMessage) {
    const s = obj(message.stickerMessage);
    // Guardada como image/webp (é o formato da figurinha no WhatsApp), baixada depois como as outras mídias.
    return { tipo: 'figurinha', texto: null, midia: { mime: 'image/webp', nomeArquivo: null }, dados: { animada: s.isAnimated === true } };
  }

  const loc = message.locationMessage ? obj(message.locationMessage) : message.liveLocationMessage ? obj(message.liveLocationMessage) : null;
  if (loc) {
    const latitude = numero(loc.degreesLatitude);
    const longitude = numero(loc.degreesLongitude);
    if (latitude === null || longitude === null || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
      return { tipo: 'nao_suportada', texto: 'Localização', midia: null, dados: null };
    }
    const aoVivo = Boolean(message.liveLocationMessage) || loc.isLive === true;
    const nome = corta(loc.name);
    const endereco = corta(loc.address);
    const legenda = corta(loc.caption ?? loc.comment);
    return {
      tipo: 'localizacao',
      texto: nome ?? endereco ?? legenda,
      midia: null,
      dados: { latitude, longitude, nome, endereco, ao_vivo: aoVivo, ...(legenda ? { legenda } : {}) },
    };
  }

  if (message.contactMessage || message.contactsArrayMessage) {
    const lista = message.contactMessage
      ? [obj(message.contactMessage)]
      : (Array.isArray(obj(message.contactsArrayMessage).contacts) ? (obj(message.contactsArrayMessage).contacts as unknown[]) : []).map(obj);
    const contatos = lista
      .slice(0, MAX_CONTATOS)
      .map((c) => lerVcard(str(c.vcard), corta(c.displayName, 120)))
      .filter((c): c is ContatoCompartilhado => c !== null);
    if (contatos.length === 0) return { tipo: 'nao_suportada', texto: 'Contato', midia: null, dados: null };
    const nomes = contatos.map((c) => c.nome);
    const texto = nomes.length === 1 ? nomes[0]! : `${nomes[0]} e mais ${nomes.length - 1}`;
    return { tipo: 'contato', texto: corta(texto, 200), midia: null, dados: { contatos } };
  }

  const enquete = ['pollCreationMessage', 'pollCreationMessageV2', 'pollCreationMessageV3']
    .map((k) => (message[k] ? obj(message[k]) : null))
    .find(Boolean);
  if (enquete) {
    const pergunta = corta(enquete.name) ?? 'Enquete';
    const opcoes = (Array.isArray(enquete.options) ? enquete.options : [])
      .map((o) => corta(obj(o).optionName, 100))
      .filter((o): o is string => o !== null)
      .slice(0, MAX_OPCOES_ENQUETE);
    const quantas = numero(enquete.selectableOptionsCount);
    return { tipo: 'enquete', texto: pergunta, midia: null, dados: { pergunta, opcoes, multipla: quantas !== 1 } };
  }
  return null;
}

/** protocolMessage direto, ou dentro de editedMessage.message (formato de edição do WhatsApp). */
function protocoloDe(message: Obj): Obj | null {
  if (message.protocolMessage) return obj(message.protocolMessage);
  const editada = obj(obj(message.editedMessage).message).protocolMessage;
  return editada ? obj(editada) : null;
}

/** Tipos do ProtocolMessage (WAProto): REVOKE = 0, MESSAGE_EDIT = 14. Chegam como número ou nome. */
const PROTOCOLO_APAGAR = new Set(['0', 'REVOKE']);
const PROTOCOLO_EDITAR = new Set(['14', 'MESSAGE_EDIT']);

function textoEditado(m: Obj): string | null {
  return (
    str(m.conversation) ??
    str(obj(m.extendedTextMessage).text) ??
    str(obj(m.imageMessage).caption) ??
    str(obj(m.videoMessage).caption) ??
    str(obj(m.documentMessage).caption)
  );
}

/**
 * Apagar (REVOKE) e editar (MESSAGE_EDIT): o alvo é `protocolMessage.key.id`; telefone e lado vêm da mensagem de
 * protocolo (quem apagou ou editou). Outros tipos de protocolo: null (são ignorados adiante).
 */
function interpretarProtocolo(
  p: Obj,
  telefone: string | null,
  fromMe: boolean | null,
  quando: Date | null,
): EventoWebhook | null {
  const tipo = String(p.type ?? '');
  const alvoId = str(obj(p.key).id);
  if (PROTOCOLO_APAGAR.has(tipo)) {
    if (!alvoId) return { tipo: 'ignorado', motivo: 'apagar sem key.id da mensagem' };
    return { tipo: 'apagada', alvo: { telefone, fromMe, externoId: alvoId } };
  }
  if (PROTOCOLO_EDITAR.has(tipo) || p.editedMessage) {
    if (!alvoId) return { tipo: 'ignorado', motivo: 'edição sem key.id da mensagem' };
    const texto = textoEditado(obj(p.editedMessage));
    if (!texto) return { tipo: 'ignorado', motivo: 'edição sem texto' };
    return { tipo: 'editada', alvo: { telefone, fromMe, externoId: alvoId }, texto, editadaEm: lerData(p.timestampMs) ?? quando };
  }
  return null;
}

/**
 * Evento `messages.delete` da Evolution (vem do messages.update do Baileys com message null): `data` é a key da
 * mensagem de protocolo com o id da apagada e `status: 'DELETED'` ({ id, remoteJid, fromMe, ... }). Telefone e lado
 * são os de quem apagou, como no upsert.
 */
function interpretarApagadaEvento(d: Obj): EventoWebhook {
  const key = Object.keys(obj(d.key)).length > 0 ? obj(d.key) : d;
  const externoId = str(key.id);
  if (!externoId) return { tipo: 'ignorado', motivo: 'messages.delete sem id' };
  const telefone = telefoneDaChave(key);
  if (telefone === 'ignorar') return { tipo: 'ignorado', motivo: 'grupo, status ou broadcast' };
  const fromMe = typeof key.fromMe === 'boolean' ? key.fromMe : null;
  return { tipo: 'apagada', alvo: { telefone, fromMe, externoId } };
}

/**
 * Evento `messages.edited` da Evolution. Com a mensagem inteira ({ key, message: { protocolMessage } }), a key de
 * fora diz quem editou ou apagou (remoteJid e fromMe, como no upsert) e o evento segue.
 *
 * Sem envelope, chega só o protocolMessage cru ({ key, type, editedMessage, timestampMs }). A key dele é a da
 * mensagem alterada escrita por QUEM ENVIOU a edição, na perspectiva dele (remoteJid é o outro lado e fromMe é
 * sempre true), e o remetente escreve o que quiser nela: um lead pode mandar { remoteJid: o próprio número,
 * fromMe: true } e se passar pelo celular da empresa. Não identifica o autor, então o evento é ignorado com log.
 * A mesma ação chega também no messages.upsert (com o envelope), que é o caminho que aplica.
 */
function interpretarEditadaEvento(d: Obj): EventoWebhook {
  if (d.message) {
    const ev = interpretarMensagem(d);
    return ev.tipo === 'editada' || ev.tipo === 'apagada' ? ev : { tipo: 'ignorado', motivo: 'messages.edited sem edição' };
  }
  const ev = interpretarProtocolo(d, null, null, lerData(d.timestampMs));
  if (!ev) return { tipo: 'ignorado', motivo: `protocolo ${String(d.type ?? 'vazio')}` };
  if (ev.tipo !== 'editada' && ev.tipo !== 'apagada') return ev;
  return { tipo: 'ignorado', motivo: `messages.edited sem envelope (${ev.tipo}): autor desconhecido`, alertar: true };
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
  if (q.stickerMessage) return '🏷️ Figurinha';
  const loc = q.locationMessage ? obj(q.locationMessage) : q.liveLocationMessage ? obj(q.liveLocationMessage) : null;
  if (loc) return corta(`📍 ${str(loc.name) ?? str(loc.address) ?? 'Localização'}`);
  if (q.contactMessage) return corta(`👤 ${str(obj(q.contactMessage).displayName) ?? 'Contato'}`);
  if (q.contactsArrayMessage) return '👤 Contatos';
  const enquete = obj(q.pollCreationMessage ?? q.pollCreationMessageV2 ?? q.pollCreationMessageV3);
  if (Object.keys(enquete).length > 0) return corta(`📊 ${str(enquete.name) ?? 'Enquete'}`);
  if (q.viewOnceMessage || q.viewOnceMessageV2 || q.viewOnceMessageV2Extension) return '📷 Visualização única';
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
