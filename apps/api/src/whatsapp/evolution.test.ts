import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { criarProvedorEvolution, LIMITE_RESPOSTA, type FetchEvolution } from './evolution.js';
import { ErroProvedor } from './provedor.js';
import type { ResolverDns } from './url-segura.js';

const resolverPublico: ResolverDns = async () => [{ address: '93.184.216.34', family: 4 }];

function fetchFalso(respostas: Record<string, { status?: number; corpo?: unknown }>) {
  const chamadas: { url: string; metodo: string; headers: Record<string, string>; corpo: unknown; init: unknown }[] = [];
  const f: FetchEvolution = async (url, init) => {
    chamadas.push({
      url,
      metodo: init.method,
      headers: init.headers,
      corpo: init.body ? JSON.parse(init.body) : undefined,
      init,
    });
    const chave = `${init.method} ${new URL(url).pathname}`;
    const r = respostas[chave] ?? { corpo: {} };
    return new Response(JSON.stringify(r.corpo ?? {}), { status: r.status ?? 200 });
  };
  return { f, chamadas };
}

const dados = { evolutionUrl: 'https://evo.example.test/', instancia: 'minha loja', token: 'token-de-teste' };
const opcoes = (fetchImpl: FetchEvolution) => ({ fetchImpl, resolver: resolverPublico });

describe('provedor Evolution v2', () => {
  it('busca a URL da foto de perfil; sem foto ou com privacidade, null', async () => {
    const url = 'https://pps.whatsapp.net/v/foto.jpg?oh=1';
    const { f, chamadas } = fetchFalso({
      'POST /chat/fetchProfilePictureUrl/minha%20loja': { corpo: { wuid: '5511987654321@s.whatsapp.net', profilePictureUrl: url } },
    });
    expect(await criarProvedorEvolution(dados, opcoes(f)).buscarFotoPerfil('5511987654321')).toBe(url);
    expect(chamadas[0]).toMatchObject({ metodo: 'POST', corpo: { number: '5511987654321' } });

    for (const corpo of [{ wuid: 'x', profilePictureUrl: null }, { wuid: 'x' }, { profilePictureUrl: '' }]) {
      const { f: f2 } = fetchFalso({ 'POST /chat/fetchProfilePictureUrl/minha%20loja': { corpo } });
      expect(await criarProvedorEvolution(dados, opcoes(f2)).buscarFotoPerfil('5511987654321')).toBeNull();
    }
  });

  it('mapeia o estado, manda apikey, não segue redirect e usa o Agent com IP fixo', async () => {
    for (const [state, esperado] of [['open', 'conectado'], ['connecting', 'aguardando_qr'], ['close', 'desconectado']]) {
      const { f, chamadas } = fetchFalso({
        'GET /instance/connectionState/minha%20loja': { corpo: { instance: { state } } },
      });
      expect(await criarProvedorEvolution(dados, opcoes(f)).estado()).toBe(esperado);
      expect(chamadas[0]!.headers.apikey).toBe('token-de-teste');
      expect(chamadas[0]!.url).toBe('https://evo.example.test/instance/connectionState/minha%20loja');
      expect(chamadas[0]!.init).toMatchObject({ redirect: 'manual' });
      expect((chamadas[0]!.init as { dispatcher?: unknown }).dispatcher).toBeDefined();
    }
  });

  it('envia texto, mídia e áudio no formato da v2 e devolve key.id', async () => {
    const { f, chamadas } = fetchFalso({
      'POST /message/sendText/minha%20loja': { corpo: { key: { id: 'ID1' } } },
      'POST /message/sendMedia/minha%20loja': { corpo: { key: { id: 'ID2' } } },
      'POST /message/sendWhatsAppAudio/minha%20loja': { corpo: { key: { id: 'ID3' } } },
    });
    const p = criarProvedorEvolution(dados, opcoes(f));
    expect(await p.enviarTexto('5511987654321', 'oi')).toEqual({ externoId: 'ID1' });
    expect(
      await p.enviarMidia('5511987654321', { tipo: 'documento', base64: 'QQ==', mime: 'application/pdf', nomeArquivo: 'a.pdf', legenda: 'x' }),
    ).toEqual({ externoId: 'ID2' });
    expect(await p.enviarAudio('5511987654321', 'QQ==')).toEqual({ externoId: 'ID3' });
    expect(chamadas.map((c) => c.corpo)).toEqual([
      { number: '5511987654321', text: 'oi' },
      { number: '5511987654321', mediatype: 'document', mimetype: 'application/pdf', media: 'QQ==', fileName: 'a.pdf', caption: 'x' },
      { number: '5511987654321', audio: 'QQ==', encoding: true },
    ]);
  });

  it('figurinha: POST /message/sendSticker com number e sticker em base64 puro; citação no quoted', async () => {
    const { f, chamadas } = fetchFalso({ 'POST /message/sendSticker/minha%20loja': { corpo: { key: { id: 'STK1' } } } });
    const p = criarProvedorEvolution(dados, opcoes(f));
    expect(await p.enviarFigurinha('5511987654321', 'UklGRg==')).toEqual({ externoId: 'STK1' });
    await p.enviarFigurinha('5511987654321', 'UklGRg==', { externoId: 'ORIG', fromMe: true, texto: 'oi' });
    expect(chamadas.map((c) => c.corpo)).toEqual([
      { number: '5511987654321', sticker: 'UklGRg==' },
      {
        number: '5511987654321',
        sticker: 'UklGRg==',
        quoted: { key: { id: 'ORIG', remoteJid: '5511987654321@s.whatsapp.net', fromMe: true }, message: { conversation: 'oi' } },
      },
    ]);
  });

  it('responder: manda quoted { key: { id, remoteJid, fromMe }, message: { conversation } } em texto, mídia e áudio', async () => {
    const { f, chamadas } = fetchFalso({});
    const p = criarProvedorEvolution(dados, opcoes(f));
    const citacao = { externoId: 'ORIG-1', fromMe: false, texto: 'qual o preço?' };
    await p.enviarTexto('5511987654321', 'R$ 10', citacao);
    await p.enviarMidia(
      '5511987654321',
      { tipo: 'imagem', base64: 'QQ==', mime: 'image/png', nomeArquivo: 'a.png', legenda: 'foto' },
      { ...citacao, fromMe: true },
    );
    await p.enviarAudio('5511987654321', 'QQ==', citacao);
    await p.enviarTexto('5511987654321', 'sem citar', null);
    const quoted = (fromMe: boolean) => ({
      key: { id: 'ORIG-1', remoteJid: '5511987654321@s.whatsapp.net', fromMe },
      message: { conversation: 'qual o preço?' },
    });
    expect(chamadas.map((c) => c.corpo)).toEqual([
      { number: '5511987654321', text: 'R$ 10', quoted: quoted(false) },
      {
        number: '5511987654321',
        mediatype: 'image',
        mimetype: 'image/png',
        media: 'QQ==',
        fileName: 'a.png',
        caption: 'foto',
        quoted: quoted(true),
      },
      { number: '5511987654321', audio: 'QQ==', encoding: true, quoted: quoted(false) },
      { number: '5511987654321', text: 'sem citar' },
    ]);
  });

  it('envia vídeo como mediatype video', async () => {
    const { f, chamadas } = fetchFalso({ 'POST /message/sendMedia/minha%20loja': { corpo: { key: { id: 'V1' } } } });
    const p = criarProvedorEvolution(dados, opcoes(f));
    expect(
      await p.enviarMidia('5511987654321', { tipo: 'video', base64: 'QQ==', mime: 'video/mp4', nomeArquivo: 'v.mp4', legenda: null }),
    ).toEqual({ externoId: 'V1' });
    expect(chamadas[0]!.corpo).toMatchObject({ mediatype: 'video', mimetype: 'video/mp4', caption: '' });
  });

  it('reage com sendReaction: key da mensagem alvo e reaction (vazio remove)', async () => {
    const { f, chamadas } = fetchFalso({ 'POST /message/sendReaction/minha%20loja': { corpo: { key: { id: 'R1' } } } });
    const p = criarProvedorEvolution(dados, opcoes(f));
    await p.enviarReacao({ numero: '5511987654321', fromMe: false, externoId: 'ABC' }, '👍');
    await p.enviarReacao({ numero: '5511987654321', fromMe: true, externoId: 'DEF' }, '');
    expect(chamadas.map((c) => [c.metodo, new URL(c.url).pathname, c.corpo])).toEqual([
      [
        'POST',
        '/message/sendReaction/minha%20loja',
        { key: { remoteJid: '5511987654321@s.whatsapp.net', fromMe: false, id: 'ABC' }, reaction: '👍' },
      ],
      [
        'POST',
        '/message/sendReaction/minha%20loja',
        { key: { remoteJid: '5511987654321@s.whatsapp.net', fromMe: true, id: 'DEF' }, reaction: '' },
      ],
    ]);
  });

  it('configura o webhook com os eventos, base64 desligado e o token no header', async () => {
    const { f, chamadas } = fetchFalso({});
    await criarProvedorEvolution(dados, opcoes(f)).configurarWebhook('https://api.example.test/webhooks/evolution/x?token=t', 't');
    expect(chamadas[0]).toMatchObject({
      metodo: 'POST',
      corpo: {
        webhook: {
          enabled: true,
          url: 'https://api.example.test/webhooks/evolution/x?token=t',
          headers: { 'x-webhook-token': 't' },
          byEvents: false,
          base64: false,
          events: ['MESSAGES_UPSERT', 'MESSAGES_UPDATE', 'MESSAGES_EDITED', 'MESSAGES_DELETE', 'CONNECTION_UPDATE', 'CALL'],
        },
      },
    });
  });

  it('erro HTTP vira ErroProvedor sem o corpo da resposta', async () => {
    const { f } = fetchFalso({ 'GET /instance/connect/minha%20loja': { status: 401, corpo: { segredo: 'nao-vazar' } } });
    const erro = await criarProvedorEvolution(dados, opcoes(f)).qr().catch((e: unknown) => e);
    expect(erro).toBeInstanceOf(ErroProvedor);
    expect((erro as ErroProvedor).status).toBe(401);
    expect((erro as ErroProvedor).message).not.toContain('nao-vazar');
  });

  it('URL que resolve para IP interno é bloqueada em toda chamada, sem chegar ao fetch', async () => {
    const { f, chamadas } = fetchFalso({});
    const p = criarProvedorEvolution(dados, { fetchImpl: f, resolver: async () => [{ address: '10.0.0.7', family: 4 }] });
    for (const chamada of [() => p.estado(), () => p.qr(), () => p.desconectar(), () => p.enviarTexto('1', 'a'), () => p.baixarMidia('X')]) {
      const erro = await chamada().catch((e: unknown) => e);
      expect(erro).toMatchObject({ name: 'ErroProvedor', tipo: 'url_bloqueada' });
    }
    expect(chamadas).toHaveLength(0);
  });
});

describe('provedor Evolution contra um servidor HTTP de verdade', () => {
  let servidor: Server | null = null;
  afterEach(async () => {
    await new Promise<void>((r) => (servidor ? servidor.close(() => r()) : r()));
    servidor = null;
  });

  async function subir(handler: Parameters<typeof createServer>[1]) {
    servidor = createServer(handler);
    await new Promise<void>((r) => servidor!.listen(0, '127.0.0.1', () => r()));
    return (servidor.address() as AddressInfo).port;
  }

  /** O hostname não existe no DNS real: a conexão só funciona porque o Agent usa o IP já validado. */
  const resolverLocal: ResolverDns = async () => [{ address: '127.0.0.1', family: 4 }];
  const provedor = (porta: number, permitirPrivada = true) =>
    criarProvedorEvolution(
      { evolutionUrl: `http://evolution.nao-existe.test:${porta}`, instancia: 'loja', token: 'token-de-teste' },
      { resolver: resolverLocal, permitirPrivada },
    );

  it('conecta no IP fixado pelo lookup validado', async () => {
    const porta = await subir((_req, res) => res.end(JSON.stringify({ instance: { state: 'open' } })));
    expect(await provedor(porta).estado()).toBe('conectado');
  });

  it('sem PERMITIR_URL_PRIVADA, 127.0.0.1 é recusado', async () => {
    const porta = await subir((_req, res) => res.end('{}'));
    await expect(provedor(porta, false).estado()).rejects.toMatchObject({ tipo: 'url_bloqueada' });
  });

  it('3xx é erro (não segue redirect)', async () => {
    const porta = await subir((_req, res) => {
      res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data' });
      res.end();
    });
    await expect(provedor(porta).estado()).rejects.toMatchObject({ tipo: 'http', status: 302 });
  });

  it('corpo acima de 1 MB numa chamada de controle aborta, mesmo sem content-length', async () => {
    const porta = await subir((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      const pedaco = 'a'.repeat(64 * 1024);
      for (let i = 0; i < Math.ceil(LIMITE_RESPOSTA / pedaco.length) + 2; i++) res.write(pedaco);
      res.end();
    });
    await expect(provedor(porta).qr()).rejects.toMatchObject({ tipo: 'resposta_grande' });
  });

  it('getBase64FromMediaMessage aceita até 30 MB (aqui, 2 MB)', async () => {
    const base64 = Buffer.alloc(1536 * 1024, 7).toString('base64');
    const porta = await subir((_req, res) => res.end(JSON.stringify({ base64, mimetype: 'image/png' })));
    const r = await provedor(porta).baixarMidia('X');
    expect(r.base64.length).toBe(base64.length);
  });
});
