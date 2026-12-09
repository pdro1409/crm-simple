import { describe, expect, it } from 'vitest';
import type { Deps } from './deps.js';
import { baixarFoto, caminhoFoto, falhaPermanente, fotoVencida, LIMITE_FOTO, mimeFoto, urlFotoPermitida, VALIDADE_FOTO_MS } from './foto-lead.js';
import type { FetchEvolution } from './whatsapp/evolution.js';
import { ErroProvedor } from './whatsapp/provedor.js';
import type { ResolverDns } from './whatsapp/url-segura.js';

const resolver: ResolverDns = async (host) =>
  host === 'interno.whatsapp.net' ? [{ address: '10.0.0.1', family: 4 }] : [{ address: '157.240.1.1', family: 4 }];

function cdn(resposta: { status?: number; tipo?: string; corpo?: Uint8Array; tamanho?: string }) {
  const urls: string[] = [];
  const f: FetchEvolution = async (url, init) => {
    urls.push(url);
    expect(init.redirect).toBe('manual');
    expect(init.dispatcher).toBeDefined();
    const headers: Record<string, string> = { 'content-type': resposta.tipo ?? 'image/jpeg' };
    if (resposta.tamanho) headers['content-length'] = resposta.tamanho;
    return new Response(resposta.corpo ?? new Uint8Array([1, 2, 3]), { status: resposta.status ?? 200, headers });
  };
  return { f, urls };
}

const deps = (fetchFoto: FetchEvolution) => ({ urlSegura: { resolver }, fetchFoto }) as unknown as Deps;
const URL_OK = 'https://pps.whatsapp.net/v/t61.24694-24/123_n.jpg?ccb=11-4&oh=abc&oe=def&_nc_cat=1';

async function falha(promessa: Promise<unknown>, tipo: ErroProvedor['tipo']) {
  const e = await promessa.catch((x: unknown) => x);
  expect(e).toBeInstanceOf(ErroProvedor);
  expect((e as ErroProvedor).tipo).toBe(tipo);
  // A mensagem vai para o log: nunca leva a URL assinada.
  expect((e as ErroProvedor).message).not.toContain('whatsapp.net');
}

describe('foto do lead: host permitido e parser', () => {
  it('aceita https em subdomínio de whatsapp.net, com query assinada', () => {
    expect(urlFotoPermitida(URL_OK)?.hostname).toBe('pps.whatsapp.net');
    expect(urlFotoPermitida('https://mmg.whatsapp.net/v/foto.jpg?oh=1')?.hostname).toBe('mmg.whatsapp.net');
    expect(urlFotoPermitida('https://PPS.WhatsApp.NET/a.jpg')).not.toBeNull();
  });

  it('recusa http, outro host, sufixo falso, porta, credenciais e lixo', () => {
    for (const url of [
      'http://pps.whatsapp.net/a.jpg',
      'https://evil.example.com/a.jpg',
      'https://scontent.xx.fbcdn.net/v/foto.jpg',
      'https://whatsapp.net.evil.com/a.jpg',
      'https://evilwhatsapp.net/a.jpg',
      'https://.whatsapp.net/a.jpg',
      'https://pps.whatsapp.net:8443/a.jpg',
      'https://user:x@pps.whatsapp.net/a.jpg',
      'https://pps.whatsapp.net/a.jpg#x',
      'file:///etc/passwd',
      'não é url',
    ]) {
      expect(urlFotoPermitida(url), url).toBeNull();
    }
  });

  it('mime: só jpeg, png e webp (ignora parâmetros)', () => {
    expect(mimeFoto('image/jpeg')).toBe('image/jpeg');
    expect(mimeFoto('IMAGE/PNG; charset=binary')).toBe('image/png');
    expect(mimeFoto('image/webp')).toBe('image/webp');
    expect(mimeFoto('image/svg+xml')).toBeNull();
    expect(mimeFoto('text/html')).toBeNull();
    expect(mimeFoto(null)).toBeNull();
  });

  it('caminho {conta}/leads/{lead}.webp e validade de 24 h', () => {
    expect(caminhoFoto('c', 'l')).toBe('c/leads/l.webp');
    expect(VALIDADE_FOTO_MS).toBe(24 * 60 * 60 * 1000);
    const agora = Date.now();
    expect(fotoVencida(null, agora)).toBe(true);
    expect(fotoVencida(new Date(agora - VALIDADE_FOTO_MS + 60_000).toISOString(), agora)).toBe(false);
    expect(fotoVencida(new Date(agora - VALIDADE_FOTO_MS - 60_000).toISOString(), agora)).toBe(true);
  });
});

describe('foto do lead: download', () => {
  it('baixa a imagem com IP fixo, sem redirect, e devolve bytes e mime', async () => {
    const { f, urls } = cdn({ tipo: 'image/png', corpo: new Uint8Array([9, 9]) });
    const r = await baixarFoto(deps(f), URL_OK);
    expect(r.mime).toBe('image/png');
    expect([...r.dados]).toEqual([9, 9]);
    expect(urls).toEqual([URL_OK]);
  });

  it('host fora da lista nem chega a fazer a requisição', async () => {
    const { f, urls } = cdn({});
    await falha(baixarFoto(deps(f), 'https://evil.example.com/a.jpg'), 'url_bloqueada');
    expect(urls).toEqual([]);
  });

  it('host permitido que resolve para IP interno é recusado (SSRF)', async () => {
    const { f, urls } = cdn({});
    await falha(baixarFoto(deps(f), 'https://interno.whatsapp.net/a.jpg'), 'url_bloqueada');
    expect(urls).toEqual([]);
  });

  it('recusa redirecionamento, content-type errado e corpo acima de 2 MB', async () => {
    await falha(baixarFoto(deps(cdn({ status: 302 }).f), URL_OK), 'http');
    await falha(baixarFoto(deps(cdn({ tipo: 'text/html' }).f), URL_OK), 'resposta_invalida');
    await falha(baixarFoto(deps(cdn({ tamanho: String(LIMITE_FOTO + 1) }).f), URL_OK), 'resposta_grande');
    await falha(baixarFoto(deps(cdn({ corpo: new Uint8Array(LIMITE_FOTO + 1) }).f), URL_OK), 'resposta_grande');
  });
});

describe('foto do lead: falha permanente ou passageira', () => {
  it('host bloqueado, tipo e tamanho são permanentes; rede, http e timeout não', () => {
    for (const tipo of ['url_bloqueada', 'resposta_invalida', 'resposta_grande'] as const) {
      expect(falhaPermanente(new ErroProvedor(tipo, 'x')), tipo).toBe(true);
    }
    for (const tipo of ['rede', 'http', 'timeout'] as const) {
      expect(falhaPermanente(new ErroProvedor(tipo, 'x', 503)), tipo).toBe(false);
    }
    expect(falhaPermanente(new Error('x'))).toBe(false);
  });

  it('DNS que não resolve é passageiro (rede), não url_bloqueada', async () => {
    const semDns: ResolverDns = async () => {
      throw new Error('ENOTFOUND');
    };
    const { f, urls } = cdn({});
    const d = { urlSegura: { resolver: semDns }, fetchFoto: f } as unknown as Deps;
    await falha(baixarFoto(d, URL_OK), 'rede');
    expect(urls).toEqual([]);
  });
});
