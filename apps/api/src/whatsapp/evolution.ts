import { fetch as fetchUndici, type Dispatcher } from 'undici';
import {
  ErroProvedor,
  type Citacao,
  type DadosConexaoProvedor,
  type EstadoConexao,
  type ProvedorWhatsApp,
  type ResultadoEnvio,
} from './provedor.js';
import { agentFixo, ErroUrlInsegura, resolverUrlSegura, type EnderecoResolvido, type OpcoesUrlSegura } from './url-segura.js';

function erroDeRede(e: unknown): ErroProvedor {
  const nome = (e as Error)?.name;
  if (nome === 'TimeoutError' || nome === 'AbortError') {
    return new ErroProvedor('timeout', 'A Evolution não respondeu a tempo.');
  }
  return new ErroProvedor('rede', 'Não foi possível falar com a Evolution.');
}

const TIMEOUT_MS = 20_000;
const TIMEOUT_MIDIA_MS = 60_000;
/** Teto do corpo das respostas de controle (estado, qr, envio, webhook). */
export const LIMITE_RESPOSTA = 1024 * 1024;
/** Teto do corpo de getBase64FromMediaMessage (mídia em base64). */
export const LIMITE_RESPOSTA_MIDIA = 30 * 1024 * 1024;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

/** Assinatura mínima de fetch (undici) que o provedor usa; os testes injetam uma falsa. */
export type FetchEvolution = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: string;
    signal: AbortSignal;
    redirect: 'manual';
    dispatcher?: Dispatcher;
  },
) => Promise<{ status: number; ok: boolean; headers: { get(n: string): string | null }; body: ReadableStream<Uint8Array> | null }>;

export interface OpcoesEvolution extends OpcoesUrlSegura {
  fetchImpl?: FetchEvolution;
}

/** Lê o corpo até `limite` bytes; passou, cancela o stream e lança erro. */
export async function lerCorpoLimitado(corpo: ReadableStream<Uint8Array> | null, limite: number): Promise<string> {
  return (await lerBytesLimitado(corpo, limite)).toString('utf8');
}

/** Como lerCorpoLimitado, devolvendo os bytes. */
export async function lerBytesLimitado(corpo: ReadableStream<Uint8Array> | null, limite: number): Promise<Buffer> {
  if (!corpo) return Buffer.alloc(0);
  const leitor = corpo.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > limite) {
      await leitor.cancel().catch(() => {});
      throw new ErroProvedor('resposta_grande', 'A resposta da Evolution passou do tamanho permitido.');
    }
    partes.push(value);
  }
  return Buffer.concat(partes);
}

/** Implementação do ProvedorWhatsApp para a Evolution API v2 do cliente. */
export function criarProvedorEvolution(dados: DadosConexaoProvedor, opcoes: OpcoesEvolution = {}): ProvedorWhatsApp {
  const base = dados.evolutionUrl.replace(/\/+$/, '');
  const inst = encodeURIComponent(dados.instancia);
  const fetchImpl: FetchEvolution = opcoes.fetchImpl ?? (fetchUndici as unknown as FetchEvolution);

  async function chamar(
    metodo: string,
    caminho: string,
    corpo?: unknown,
    { limite = LIMITE_RESPOSTA, timeout = TIMEOUT_MS } = {},
  ): Promise<unknown> {
    let endereco: EnderecoResolvido;
    try {
      // Vale em toda chamada: a URL é revalidada e o IP resolvido agora é o único usado na conexão.
      ({ endereco } = await resolverUrlSegura(base, opcoes));
    } catch (e) {
      if (e instanceof ErroUrlInsegura) throw new ErroProvedor('url_bloqueada', e.message);
      throw e;
    }
    const dispatcher = agentFixo(endereco);
    try {
      let resp: Awaited<ReturnType<FetchEvolution>>;
      try {
        resp = await fetchImpl(`${base}${caminho}`, {
          method: metodo,
          headers: {
            apikey: dados.token,
            ...(corpo === undefined ? {} : { 'content-type': 'application/json' }),
          },
          body: corpo === undefined ? undefined : JSON.stringify(corpo),
          signal: AbortSignal.timeout(timeout),
          redirect: 'manual',
          dispatcher,
        });
      } catch (e) {
        throw erroDeRede(e);
      }
      if (resp.status >= 300 && resp.status < 400) {
        await resp.body?.cancel().catch(() => {});
        throw new ErroProvedor('http', `A Evolution respondeu com redirecionamento (${resp.status}).`, resp.status);
      }
      const tamanho = Number(resp.headers.get('content-length') ?? NaN);
      if (Number.isFinite(tamanho) && tamanho > limite) {
        await resp.body?.cancel().catch(() => {});
        throw new ErroProvedor('resposta_grande', 'A resposta da Evolution passou do tamanho permitido.');
      }
      let texto: string;
      try {
        texto = await lerCorpoLimitado(resp.body, limite);
      } catch (e) {
        if (e instanceof ErroProvedor) throw e;
        throw erroDeRede(e);
      }
      if (!resp.ok) {
        // Não repassa o corpo inteiro: pode conter dados sensíveis.
        throw new ErroProvedor('http', `A Evolution respondeu ${resp.status}.`, resp.status);
      }
      if (!texto) return {};
      try {
        return JSON.parse(texto) as unknown;
      } catch {
        throw new ErroProvedor('resposta_invalida', 'Resposta inválida da Evolution.');
      }
    } finally {
      void dispatcher.close().catch(() => {});
    }
  }

  const resultadoEnvio = (r: unknown): ResultadoEnvio => ({ externoId: str(obj(obj(r).key).id) });

  /**
   * Campo `quoted` da Evolution v2 (sendText, sendMedia e sendWhatsAppAudio):
   * { key: { id, remoteJid, fromMe }, message: { conversation } }. Com `message` presente, a Evolution
   * monta a citação sem buscar a original no próprio banco. Sem citação, o campo não vai.
   */
  const quoted = (numero: string, c: Citacao | null | undefined) =>
    c
      ? {
          quoted: {
            key: { id: c.externoId, remoteJid: `${numero}@s.whatsapp.net`, fromMe: c.fromMe },
            message: { conversation: c.texto },
          },
        }
      : {};

  return {
    async estado(): Promise<EstadoConexao> {
      const r = obj(await chamar('GET', `/instance/connectionState/${inst}`));
      const state = str(obj(r.instance).state) ?? str(r.state);
      if (state === 'open') return 'conectado';
      if (state === 'connecting') return 'aguardando_qr';
      return 'desconectado';
    },
    async qr() {
      const r = obj(await chamar('GET', `/instance/connect/${inst}`));
      return { qrBase64: str(r.base64), codigo: str(r.code), pairingCode: str(r.pairingCode) };
    },
    async desconectar() {
      await chamar('DELETE', `/instance/logout/${inst}`);
    },
    async configurarWebhook(url, token) {
      await chamar('POST', `/webhook/set/${inst}`, {
        webhook: {
          enabled: true,
          url,
          // O token vai no header; a query da URL fica como reserva para versões que ignoram headers.
          headers: { 'x-webhook-token': token },
          byEvents: false,
          // Sem base64 no webhook: a mídia é sempre baixada depois (getBase64FromMediaMessage).
          base64: false,
          // MESSAGES_EDITED e MESSAGES_DELETE: mensagem editada ou apagada pelo cliente. CALL: chamada perdida.
          events: ['MESSAGES_UPSERT', 'MESSAGES_UPDATE', 'MESSAGES_EDITED', 'MESSAGES_DELETE', 'CONNECTION_UPDATE', 'CALL'],
        },
      });
    },
    async enviarTexto(numero, texto, citacao) {
      return resultadoEnvio(
        await chamar('POST', `/message/sendText/${inst}`, { number: numero, text: texto, ...quoted(numero, citacao) }),
      );
    },
    async enviarMidia(numero, m, citacao) {
      return resultadoEnvio(
        await chamar('POST', `/message/sendMedia/${inst}`, {
          number: numero,
          mediatype: m.tipo === 'imagem' ? 'image' : m.tipo === 'video' ? 'video' : 'document',
          mimetype: m.mime,
          media: m.base64,
          fileName: m.nomeArquivo,
          caption: m.legenda ?? '',
          ...quoted(numero, citacao),
        }),
      );
    },
    async enviarAudio(numero, base64, citacao) {
      return resultadoEnvio(
        await chamar('POST', `/message/sendWhatsAppAudio/${inst}`, {
          number: numero,
          audio: base64,
          encoding: true,
          ...quoted(numero, citacao),
        }),
      );
    },
    async enviarFigurinha(numero, base64, citacao) {
      // Evolution v2: POST /message/sendSticker/{instancia} { number, sticker, quoted? }. `sticker` aceita URL ou
      // base64 puro (data URL é recusada); a Evolution passa a imagem pelo sharp de novo, sem problema para WebP.
      return resultadoEnvio(
        await chamar('POST', `/message/sendSticker/${inst}`, { number: numero, sticker: base64, ...quoted(numero, citacao) }),
      );
    },
    async enviarReacao(alvo, emoji) {
      // Evolution v2: POST /message/sendReaction/{instancia} { key: { remoteJid, fromMe, id }, reaction }.
      // reaction vazio remove a reação.
      await chamar('POST', `/message/sendReaction/${inst}`, {
        key: { remoteJid: `${alvo.numero}@s.whatsapp.net`, fromMe: alvo.fromMe, id: alvo.externoId },
        reaction: emoji,
      });
    },
    async baixarMidia(mensagemKeyId) {
      const r = obj(
        await chamar('POST', `/chat/getBase64FromMediaMessage/${inst}`, {
          message: { key: { id: mensagemKeyId } },
          convertToMp4: false,
        }, { limite: LIMITE_RESPOSTA_MIDIA, timeout: TIMEOUT_MIDIA_MS }),
      );
      const base64 = str(r.base64)?.replace(/^data:[^,]*,/, '') || null;
      if (!base64) throw new ErroProvedor('resposta_invalida', 'A Evolution não devolveu a mídia.');
      return { base64, mime: str(r.mimetype) };
    },
    async buscarFotoPerfil(numero) {
      const r = obj(await chamar('POST', `/chat/fetchProfilePictureUrl/${inst}`, { number: numero }));
      return str(r.profilePictureUrl);
    },
  };
}
