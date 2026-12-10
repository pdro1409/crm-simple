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
  | { midia: 'imagem' | 'video' | 'audio' }
  /** Mensagem de tipo que o CRM não mostra: o nome do tipo do WhatsApp (ex.: ptvMessage), para saber o que implementar. */
  | { tipo_original: string };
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
  /** Só em `nao_suportada`: o tipo do WhatsApp e a estrutura do conteúdo (chaves e tipos, sem valores) para o log. */
  naoSuportada?: { tipoOriginal: string; estrutura: unknown };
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

/**
 * De onde veio um apagar/editar, para o log (nunca telefone nem texto). `jid` diz só o tipo do remoteJid de quem fez:
 * `pn` (número), `lid`, `grupo` (grupo, status ou broadcast) ou `ausente`.
 */
export interface RastroAlteracao {
  via: 'messages.upsert' | 'messages.edited' | 'messages.delete' | 'messages.update';
  /** key.id da mensagem de protocolo (o próprio evento), quando houver. */
  protocoloId: string | null;
  jid: 'pn' | 'lid' | 'grupo' | 'ausente';
}

/** Apagar ou editar, para o log: descartado ainda no parser (com o motivo) ou processado na rota. */
export interface InfoAlteracao {
  acao: 'apagar' | 'editar';
  /** externo_id da mensagem que seria apagada ou editada. */
  alvoId: string | null;
  fromMe: boolean | null;
  rastro: RastroAlteracao;
}

export type EventoWebhook =
  | { tipo: 'mensagem'; mensagem: MensagemRecebida }
  | { tipo: 'reacao'; reacao: ReacaoRecebida }
  | { tipo: 'chamada'; chamada: ChamadaPerdida }
  | { tipo: 'apagada'; alvo: AlvoAlteracao; rastro: RastroAlteracao }
  | { tipo: 'editada'; alvo: AlvoAlteracao; texto: string; editadaEm: Date | null; rastro: RastroAlteracao }
  | { tipo: 'status'; externoId: string; status: StatusEntrega }
  | { tipo: 'conexao'; estado: EstadoConexao; numero: string | null }
  /**
   * `alertar`: vale um warn no log (ex.: telefone não identificado). `alteracao`: era um apagar ou editar (a API
   * registra sempre, com o motivo).
   */
  | { tipo: 'ignorado'; motivo: string; alertar?: true; alteracao?: InfoAlteracao };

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

/** Tipo do remoteJid, para o log (nunca o número). */
function tipoJid(key: Obj): RastroAlteracao['jid'] {
  const jid = str(key.remoteJid);
  if (!jid) return 'ausente';
  if (jid.endsWith('@g.us') || jid.endsWith('@broadcast') || jid.endsWith('@newsletter')) return 'grupo';
  return jid.endsWith('@lid') ? 'lid' : 'pn';
}

/** Nome do tipo do WhatsApp para gravar e logar: só identificador simples (o campo vem de fora). */
function nomeTipoSeguro(v: string): string {
  return /^[A-Za-z0-9_]{1,64}$/.test(v) ? v : 'desconhecido';
}

const MAX_CHAVES_ESTRUTURA = 40;
const MAX_PROFUNDIDADE_ESTRUTURA = 4;

/**
 * Estrutura do conteúdo para o log de tipo não suportado: as chaves e o tipo de cada valor ('string', 'number'…),
 * nunca o valor. Lista vira `[estrutura do 1º item, quantidade]`. Chave fora do formato de campo vira '?'.
 */
export function estruturaSegura(v: unknown, profundidade = 0): unknown {
  if (v === null) return 'null';
  if (Array.isArray(v)) {
    if (v.length === 0) return 'array(0)';
    const primeiro = v[0];
    return primeiro && typeof primeiro === 'object' && profundidade < MAX_PROFUNDIDADE_ESTRUTURA
      ? [estruturaSegura(primeiro, profundidade + 1), v.length]
      : `array(${v.length})`;
  }
  if (typeof v !== 'object') return typeof v;
  if (profundidade >= MAX_PROFUNDIDADE_ESTRUTURA) return 'object';
  // Sem protótipo: uma chave `__proto__` vinda de fora vira propriedade comum (aparece no log e não troca o protótipo).
  const saida = Object.create(null) as Record<string, unknown>;
  const chaves = Object.keys(v as Obj);
  for (const k of chaves.slice(0, MAX_CHAVES_ESTRUTURA)) {
    // Nome de campo do protobuf; começando por dígito pode ser um número (jid como chave): não vai para o log.
    const nome = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(k) ? k : '?';
    saida[nome] = estruturaSegura((v as Obj)[k], profundidade + 1);
  }
  if (chaves.length > MAX_CHAVES_ESTRUTURA) saida['…'] = chaves.length - MAX_CHAVES_ESTRUTURA;
  return saida;
}

function interpretarMensagem(d: Obj, via: 'messages.upsert' | 'messages.edited' = 'messages.upsert'): EventoWebhook {
  const key = obj(d.key);
  const externoId = str(key.id);
  const message = obj(d.message);
  const fromMe = key.fromMe === true;

  // Apagar e editar chegam como protocolMessage (direto ou dentro de editedMessage). Todo descarte deles leva
  // `alteracao`, para o log dizer que chegou e por que não virou nada.
  const protocolo = protocoloDe(message);
  const acao = protocolo ? acaoDoProtocolo(protocolo) : message.editedMessage ? 'editar' : null;
  const rastro: RastroAlteracao = { via, protocoloId: externoId, jid: tipoJid(key) };
  const descartar = (motivo: string, alertar?: true): EventoWebhook => ({
    tipo: 'ignorado',
    motivo,
    ...(alertar ? { alertar } : {}),
    ...(acao ? { alteracao: { acao, alvoId: protocolo ? str(obj(protocolo.key).id) : null, fromMe, rastro } } : {}),
  });

  if (!externoId) return descartar('mensagem sem key.id');

  const telefone = telefoneDaChave(key);
  if (telefone === 'ignorar') return descartar('grupo, status ou broadcast');
  if (!telefone) return descartar('telefone não identificado (@lid sem número alternativo)', true);

  const messageType =
    str(d.messageType) ?? Object.keys(message).find((k) => k !== 'messageContextInfo' && k !== 'base64') ?? 'desconhecido';

  if (protocolo) {
    const alteracao = interpretarProtocolo(protocolo, telefone, fromMe, lerTimestamp(d.messageTimestamp), rastro);
    if (alteracao) return alteracao;
  } else if (acao) {
    return descartar('editedMessage sem protocolMessage');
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

  const naoSuportada = (conteudo: ConteudoNovo): EventoWebhook => {
    const tipoOriginal = nomeTipoSeguro(messageType);
    return {
      tipo: 'mensagem',
      mensagem: {
        ...base,
        ...conteudo,
        dados: { tipo_original: tipoOriginal },
        naoSuportada: { tipoOriginal, estrutura: estruturaSegura(message) },
      },
    };
  };

  const especial = interpretarTipoNovo(message);
  if (especial) return especial.tipo === 'nao_suportada' ? naoSuportada(especial) : { tipo: 'mensagem', mensagem: { ...base, ...especial } };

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

  return naoSuportada({ tipo: 'nao_suportada', texto: 'Mensagem não suportada', midia: null, dados: null });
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

/** 'apagar' (REVOKE), 'editar' (MESSAGE_EDIT ou com editedMessage) ou null (outro protocolo). */
function acaoDoProtocolo(p: Obj): 'apagar' | 'editar' | null {
  const tipo = String(p.type ?? '');
  if (PROTOCOLO_APAGAR.has(tipo)) return 'apagar';
  if (PROTOCOLO_EDITAR.has(tipo) || p.editedMessage) return 'editar';
  return null;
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
  rastro: RastroAlteracao,
): EventoWebhook | null {
  const acao = acaoDoProtocolo(p);
  if (!acao) return null;
  const alvoId = str(obj(p.key).id);
  const descartar = (motivo: string): EventoWebhook => ({ tipo: 'ignorado', motivo, alteracao: { acao, alvoId, fromMe, rastro } });
  if (acao === 'apagar') {
    if (!alvoId) return descartar('apagar sem key.id da mensagem');
    return { tipo: 'apagada', alvo: { telefone, fromMe, externoId: alvoId }, rastro };
  }
  if (!alvoId) return descartar('edição sem key.id da mensagem');
  const texto = textoEditado(obj(p.editedMessage));
  if (!texto) return descartar('edição sem texto');
  return { tipo: 'editada', alvo: { telefone, fromMe, externoId: alvoId }, texto, editadaEm: lerData(p.timestampMs) ?? quando, rastro };
}

/**
 * Evento `messages.delete` da Evolution (vem do messages.update do Baileys com message null): `data` é a key da
 * mensagem de protocolo com o id da apagada e `status: 'DELETED'` ({ id, remoteJid, fromMe, ... }). Telefone e lado
 * são os de quem apagou, como no upsert.
 */
function interpretarApagadaEvento(d: Obj): EventoWebhook {
  const key = Object.keys(obj(d.key)).length > 0 ? obj(d.key) : d;
  const externoId = str(key.id);
  const fromMe = typeof key.fromMe === 'boolean' ? key.fromMe : null;
  const rastro: RastroAlteracao = { via: 'messages.delete', protocoloId: null, jid: tipoJid(key) };
  const descartar = (motivo: string): EventoWebhook => ({
    tipo: 'ignorado',
    motivo,
    alteracao: { acao: 'apagar', alvoId: externoId, fromMe, rastro },
  });
  if (!externoId) return descartar('messages.delete sem id');
  const telefone = telefoneDaChave(key);
  if (telefone === 'ignorar') return descartar('grupo, status ou broadcast');
  return { tipo: 'apagada', alvo: { telefone, fromMe, externoId }, rastro };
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
    const ev = interpretarMensagem(d, 'messages.edited');
    if (ev.tipo === 'editada' || ev.tipo === 'apagada' || (ev.tipo === 'ignorado' && ev.alteracao)) return ev;
    const key = obj(d.key);
    return {
      tipo: 'ignorado',
      motivo: 'messages.edited sem edição',
      alteracao: {
        acao: 'editar',
        alvoId: null,
        fromMe: typeof key.fromMe === 'boolean' ? key.fromMe : null,
        rastro: { via: 'messages.edited', protocoloId: str(key.id), jid: tipoJid(key) },
      },
    };
  }
  const rastro: RastroAlteracao = { via: 'messages.edited', protocoloId: null, jid: 'ausente' };
  const ev = interpretarProtocolo(d, null, null, lerData(d.timestampMs), rastro);
  if (!ev) {
    return {
      tipo: 'ignorado',
      motivo: `protocolo ${nomeTipoSeguro(String(d.type ?? 'vazio'))}`,
      alteracao: { acao: 'editar', alvoId: str(obj(d.key).id), fromMe: null, rastro },
    };
  }
  if (ev.tipo !== 'editada' && ev.tipo !== 'apagada') return ev;
  return {
    tipo: 'ignorado',
    motivo: 'messages.edited sem envelope: autor desconhecido',
    alertar: true,
    alteracao: { acao: ev.tipo === 'apagada' ? 'apagar' : 'editar', alvoId: ev.alvo.externoId, fromMe: null, rastro },
  };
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
  if (bruto?.toUpperCase() === 'DELETED') {
    // Algumas versões da Evolution avisam o apagamento também por aqui. Não aplica (vale o messages.delete ou o
    // upsert com REVOKE, que dizem quem apagou), mas fica no log que chegou.
    return {
      tipo: 'ignorado',
      motivo: 'messages.update com status DELETED (aplica pelo messages.delete ou pelo upsert)',
      alteracao: {
        acao: 'apagar',
        alvoId: externoId,
        fromMe: typeof d.fromMe === 'boolean' ? d.fromMe : null,
        rastro: { via: 'messages.update', protocoloId: null, jid: tipoJid(d) },
      },
    };
  }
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
