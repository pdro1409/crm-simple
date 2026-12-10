/**
 * Clientes REST dos provedores de IA: Gemini (texto) e Groq (transcrição, API compatível com a da OpenAI).
 * Só a API fala com eles; a chave nunca vai ao front. Nada do conteúdo (prompt, resposta, áudio) vai para o log.
 */

/** fetch injetável (testes simulam o provedor; nada de chamada real). */
export type FetchIa = (url: string, init: RequestInit) => Promise<Response>;

export type TipoErroIa = 'timeout' | 'rede' | 'http' | 'resposta';

/** Falha do provedor de IA. A mensagem é genérica: nunca leva conteúdo da conversa nem a chave. */
export class ErroIa extends Error {
  constructor(
    readonly tipo: TipoErroIa,
    mensagem: string,
    readonly status?: number,
  ) {
    super(mensagem);
    this.name = 'ErroIa';
  }
}

export interface PedidoTexto {
  /** Instruções fixas (systemInstruction). */
  sistema: string;
  /** Conteúdo do pedido (texto do atendente ou a conversa). */
  usuario: string;
  /** Pede a resposta em JSON (responseMimeType application/json). */
  json?: boolean;
  temperatura?: number;
  maxTokens?: number;
}

/** Gera texto. Devolve o texto bruto do modelo (quem chama sanitiza). */
export type GeradorTexto = (pedido: PedidoTexto) => Promise<string>;

/** Transcreve um áudio. Devolve o texto bruto (quem chama sanitiza). */
export type Transcritor = (audio: Buffer, mime: string) => Promise<string>;

/** Serviços de IA da API. `null` = chave não configurada (os botões ficam desabilitados, nada é transcrito). */
export interface ServicosIa {
  texto: GeradorTexto | null;
  transcricao: Transcritor | null;
}

export const IA_DESLIGADA: ServicosIa = { texto: null, transcricao: null };

export const URL_GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models';
export const URL_GROQ = 'https://api.groq.com/openai/v1/audio/transcriptions';
export const MODELO_GEMINI_PADRAO = 'gemini-3.6-flash';
export const MODELO_GROQ_PADRAO = 'whisper-large-v3-turbo';
export const TIMEOUT_TEXTO_MS = 20_000;
export const TIMEOUT_TRANSCRICAO_MS = 60_000;
/** Teto do arquivo aceito pela transcrição do Groq (plano gratuito). Acima disso nem tenta. */
export const LIMITE_AUDIO_BYTES = 25 * 1024 * 1024;
/** Teto da resposta lida do provedor (protege a memória contra resposta gigante). */
const LIMITE_RESPOSTA_BYTES = 1024 * 1024;

type NivelThinking = 'minimal' | 'low';

async function chamar(fetchIa: FetchIa, url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  try {
    return await fetchIa(url, { ...init, signal: AbortSignal.timeout(timeoutMs), redirect: 'error' });
  } catch (e) {
    const nome = (e as { name?: string })?.name;
    if (nome === 'TimeoutError' || nome === 'AbortError') throw new ErroIa('timeout', 'O provedor de IA não respondeu a tempo.');
    throw new ErroIa('rede', 'Não foi possível falar com o provedor de IA.');
  }
}

async function lerCorpo(r: Response): Promise<string> {
  const texto = await r.text().catch(() => '');
  if (texto.length > LIMITE_RESPOSTA_BYTES) throw new ErroIa('resposta', 'Resposta do provedor de IA grande demais.');
  return texto;
}

/** O 400 do Gemini é por causa do thinkingLevel (modelo que não aceita "minimal")? */
function recusouThinking(status: number, corpo: string): boolean {
  return status === 400 && /thinking/i.test(corpo);
}

/**
 * Gemini por REST (generateContent), com o thinking no nível mínimo. Se a API recusar o "minimal" (400 citando
 * thinking), tenta de novo com "low" e passa a usar "low" daí em diante.
 */
export function criarGemini(opcoes: {
  chave: string;
  modelo?: string;
  fetch?: FetchIa;
  timeoutMs?: number;
}): GeradorTexto {
  const fetchIa = opcoes.fetch ?? ((u, i) => fetch(u, i));
  const modelo = opcoes.modelo || MODELO_GEMINI_PADRAO;
  const timeoutMs = opcoes.timeoutMs ?? TIMEOUT_TEXTO_MS;
  const url = `${URL_GEMINI}/${encodeURIComponent(modelo)}:generateContent`;
  let nivel: NivelThinking = 'minimal';

  async function tentar(pedido: PedidoTexto, nivelAtual: NivelThinking) {
    const corpo = {
      systemInstruction: { parts: [{ text: pedido.sistema }] },
      contents: [{ role: 'user', parts: [{ text: pedido.usuario }] }],
      generationConfig: {
        temperature: pedido.temperatura ?? 0.4,
        maxOutputTokens: pedido.maxTokens ?? 2048,
        thinkingConfig: { thinkingLevel: nivelAtual },
        ...(pedido.json ? { responseMimeType: 'application/json' } : {}),
      },
    };
    const r = await chamar(
      fetchIa,
      url,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': opcoes.chave },
        body: JSON.stringify(corpo),
      },
      timeoutMs,
    );
    return { status: r.status, ok: r.ok, corpo: await lerCorpo(r) };
  }

  return async (pedido) => {
    let r = await tentar(pedido, nivel);
    if (!r.ok && nivel === 'minimal' && recusouThinking(r.status, r.corpo)) {
      nivel = 'low';
      r = await tentar(pedido, nivel);
    }
    if (!r.ok) throw new ErroIa('http', `O provedor de IA respondeu ${r.status}.`, r.status);
    let dados: unknown;
    try {
      dados = JSON.parse(r.corpo);
    } catch {
      throw new ErroIa('resposta', 'Resposta do provedor de IA ilegível.');
    }
    const texto = textoDoGemini(dados);
    if (!texto) throw new ErroIa('resposta', 'O provedor de IA não devolveu texto.');
    return texto;
  };
}

/** Junta as partes de texto do primeiro candidato, sem as de raciocínio (`thought`). */
export function textoDoGemini(dados: unknown): string {
  const candidatos = (dados as { candidates?: unknown })?.candidates;
  if (!Array.isArray(candidatos) || candidatos.length === 0) return '';
  const partes = (candidatos[0] as { content?: { parts?: unknown } })?.content?.parts;
  if (!Array.isArray(partes)) return '';
  return partes
    .filter((p): p is { text: string } => !!p && typeof p === 'object' && typeof (p as { text?: unknown }).text === 'string' && !(p as { thought?: unknown }).thought)
    .map((p) => p.text)
    .join('');
}

const EXTENSOES_AUDIO: Record<string, string> = {
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/aac': 'm4a',
  'audio/webm': 'webm',
  'audio/amr': 'amr',
};

/** Transcrição pelo Groq (Whisper), em português. */
export function criarGroq(opcoes: { chave: string; modelo?: string; fetch?: FetchIa; timeoutMs?: number }): Transcritor {
  const fetchIa = opcoes.fetch ?? ((u, i) => fetch(u, i));
  const modelo = opcoes.modelo || MODELO_GROQ_PADRAO;
  const timeoutMs = opcoes.timeoutMs ?? TIMEOUT_TRANSCRICAO_MS;
  return async (audio, mime) => {
    if (audio.length === 0) throw new ErroIa('resposta', 'Áudio vazio.');
    if (audio.length > LIMITE_AUDIO_BYTES) throw new ErroIa('resposta', 'Áudio grande demais para transcrever.');
    const base = mime.split(';')[0]!.trim().toLowerCase();
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(audio)], { type: base }), `audio.${EXTENSOES_AUDIO[base] ?? 'ogg'}`);
    form.append('model', modelo);
    form.append('language', 'pt');
    form.append('response_format', 'json');
    form.append('temperature', '0');
    const r = await chamar(
      fetchIa,
      URL_GROQ,
      { method: 'POST', headers: { authorization: `Bearer ${opcoes.chave}` }, body: form },
      timeoutMs,
    );
    const corpo = await lerCorpo(r);
    if (!r.ok) throw new ErroIa('http', `O provedor de transcrição respondeu ${r.status}.`, r.status);
    let dados: unknown;
    try {
      dados = JSON.parse(corpo);
    } catch {
      throw new ErroIa('resposta', 'Resposta do provedor de transcrição ilegível.');
    }
    const texto = (dados as { text?: unknown })?.text;
    if (typeof texto !== 'string') throw new ErroIa('resposta', 'O provedor de transcrição não devolveu texto.');
    return texto;
  };
}

/** Monta os serviços a partir das chaves (sem chave, aquele serviço fica desligado). */
export function criarServicosIa(c: {
  geminiApiKey: string | null;
  geminiModelo: string;
  groqApiKey: string | null;
  groqModelo: string;
}): ServicosIa {
  return {
    texto: c.geminiApiKey ? criarGemini({ chave: c.geminiApiKey, modelo: c.geminiModelo }) : null,
    transcricao: c.groqApiKey ? criarGroq({ chave: c.groqApiKey, modelo: c.groqModelo }) : null,
  };
}
