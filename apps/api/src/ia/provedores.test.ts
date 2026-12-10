import { describe, expect, it } from 'vitest';
import { criarGemini, criarGroq, ErroIa, textoDoGemini, type FetchIa } from './provedores.js';

type Chamada = { url: string; init: RequestInit; corpo: unknown };

/** Gemini simulado: devolve as respostas na ordem e registra os pedidos. */
function geminiFalso(respostas: (() => Response)[]) {
  const chamadas: Chamada[] = [];
  const fetchIa: FetchIa = async (url, init) => {
    chamadas.push({ url, init, corpo: JSON.parse(String(init.body)) });
    const r = respostas.shift();
    if (!r) throw new Error('chamada a mais');
    return r();
  };
  return { chamadas, fetchIa };
}

const respostaTexto = (texto: string, extra: object[] = []) => () =>
  Response.json({ candidates: [{ content: { parts: [...extra, { text: texto }] } }] });
const recusaThinking = () => () =>
  Response.json({ error: { code: 400, message: 'Invalid thinking level: minimal is not supported for this model.' } }, { status: 400 });

const nivel = (c: Chamada) => (c.corpo as { generationConfig: { thinkingConfig: { thinkingLevel: string } } }).generationConfig.thinkingConfig.thinkingLevel;

describe('criarGemini', () => {
  it('chama generateContent com a chave no header, o modelo na URL e thinking mínimo', async () => {
    const { chamadas, fetchIa } = geminiFalso([respostaTexto('Olá!')]);
    const gerar = criarGemini({ chave: 'chave-de-teste', modelo: 'modelo-teste', fetch: fetchIa });
    expect(await gerar({ sistema: 'regras', usuario: 'oi', json: true })).toBe('Olá!');
    expect(chamadas).toHaveLength(1);
    const c = chamadas[0]!;
    expect(c.url).toBe('https://generativelanguage.googleapis.com/v1beta/models/modelo-teste:generateContent');
    expect((c.init.headers as Record<string, string>)['x-goog-api-key']).toBe('chave-de-teste');
    expect(c.url).not.toContain('chave-de-teste');
    expect(c.init.signal).toBeInstanceOf(AbortSignal);
    expect(c.corpo).toMatchObject({
      systemInstruction: { parts: [{ text: 'regras' }] },
      contents: [{ role: 'user', parts: [{ text: 'oi' }] }],
      generationConfig: { thinkingConfig: { thinkingLevel: 'minimal' }, responseMimeType: 'application/json' },
    });
  });

  it('modelo padrão gemini-3.6-flash', async () => {
    const { chamadas, fetchIa } = geminiFalso([respostaTexto('ok')]);
    await criarGemini({ chave: 'chave-de-teste', fetch: fetchIa })({ sistema: 's', usuario: 'u' });
    expect(chamadas[0]!.url).toContain('/models/gemini-3.6-flash:generateContent');
  });

  it('API recusa o "minimal": tenta com "low" e continua com "low" nas próximas', async () => {
    const { chamadas, fetchIa } = geminiFalso([recusaThinking(), respostaTexto('primeira'), respostaTexto('segunda')]);
    const gerar = criarGemini({ chave: 'chave-de-teste', fetch: fetchIa });
    expect(await gerar({ sistema: 's', usuario: 'u' })).toBe('primeira');
    expect(await gerar({ sistema: 's', usuario: 'u' })).toBe('segunda');
    expect(chamadas.map(nivel)).toEqual(['minimal', 'low', 'low']);
  });

  it('400 que não é do thinking não tenta de novo', async () => {
    const { chamadas, fetchIa } = geminiFalso([
      () => Response.json({ error: { message: 'API key not valid' } }, { status: 400 }),
    ]);
    const gerar = criarGemini({ chave: 'chave-de-teste', fetch: fetchIa });
    await expect(gerar({ sistema: 's', usuario: 'u' })).rejects.toMatchObject({ tipo: 'http', status: 400 });
    expect(chamadas).toHaveLength(1);
  });

  it('erro não carrega a chave nem o conteúdo', async () => {
    const { fetchIa } = geminiFalso([() => new Response('falhou: segredo do cliente', { status: 500 })]);
    const erro = await criarGemini({ chave: 'chave-de-teste', fetch: fetchIa })({ sistema: 's', usuario: 'segredo do cliente' }).catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroIa);
    expect((erro as Error).message).not.toMatch(/segredo|chave-de-teste/);
  });

  it('timeout vira ErroIa timeout', async () => {
    const fetchIa: FetchIa = (_url, init) =>
      new Promise((_r, rejeitar) => {
        init.signal!.addEventListener('abort', () => rejeitar(init.signal!.reason));
      });
    const gerar = criarGemini({ chave: 'chave-de-teste', fetch: fetchIa, timeoutMs: 20 });
    await expect(gerar({ sistema: 's', usuario: 'u' })).rejects.toMatchObject({ tipo: 'timeout' });
  });

  it('falha de rede vira ErroIa rede', async () => {
    const gerar = criarGemini({ chave: 'chave-de-teste', fetch: async () => { throw new TypeError('fetch failed'); } });
    await expect(gerar({ sistema: 's', usuario: 'u' })).rejects.toMatchObject({ tipo: 'rede' });
  });

  it('sem texto na resposta (ex.: bloqueio) vira ErroIa resposta', async () => {
    const { fetchIa } = geminiFalso([() => Response.json({ candidates: [{ finishReason: 'SAFETY' }] })]);
    await expect(criarGemini({ chave: 'chave-de-teste', fetch: fetchIa })({ sistema: 's', usuario: 'u' })).rejects.toMatchObject({
      tipo: 'resposta',
    });
  });

  it('ignora as partes de raciocínio (thought)', () => {
    expect(
      textoDoGemini({ candidates: [{ content: { parts: [{ text: 'pensando…', thought: true }, { text: 'resposta' }] } }] }),
    ).toBe('resposta');
  });
});

describe('criarGroq', () => {
  it('manda o áudio em multipart com modelo, idioma e a chave no Authorization', async () => {
    const chamadas: { url: string; init: RequestInit }[] = [];
    const transcrever = criarGroq({
      chave: 'chave-groq-de-teste',
      fetch: async (url, init) => {
        chamadas.push({ url, init });
        return Response.json({ text: ' olá, tudo bem? ' });
      },
    });
    expect(await transcrever(Buffer.from('audio-falso'), 'audio/ogg; codecs=opus')).toBe(' olá, tudo bem? ');
    const c = chamadas[0]!;
    expect(c.url).toBe('https://api.groq.com/openai/v1/audio/transcriptions');
    expect((c.init.headers as Record<string, string>).authorization).toBe('Bearer chave-groq-de-teste');
    const form = c.init.body as FormData;
    expect(form.get('model')).toBe('whisper-large-v3-turbo');
    expect(form.get('language')).toBe('pt');
    const arquivo = form.get('file') as File;
    expect(arquivo.name).toBe('audio.ogg');
    expect(arquivo.type).toBe('audio/ogg');
    expect(Buffer.from(await arquivo.arrayBuffer()).toString()).toBe('audio-falso');
  });

  it('modelo configurável', async () => {
    let modelo: unknown;
    const transcrever = criarGroq({
      chave: 'k',
      modelo: 'whisper-outro',
      fetch: async (_u, init) => {
        modelo = (init.body as FormData).get('model');
        return Response.json({ text: 'x' });
      },
    });
    await transcrever(Buffer.from('a'), 'audio/mpeg');
    expect(modelo).toBe('whisper-outro');
  });

  it('HTTP de erro e áudio grande demais viram ErroIa', async () => {
    const transcrever = criarGroq({ chave: 'k', fetch: async () => new Response('x', { status: 429 }) });
    await expect(transcrever(Buffer.from('a'), 'audio/ogg')).rejects.toMatchObject({ tipo: 'http', status: 429 });
    await expect(transcrever(Buffer.alloc(26 * 1024 * 1024), 'audio/ogg')).rejects.toMatchObject({ tipo: 'resposta' });
  });
});
