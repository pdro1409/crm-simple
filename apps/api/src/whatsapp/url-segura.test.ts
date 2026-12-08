import { describe, expect, it } from 'vitest';
import { ErroUrlInsegura, ipProibido, resolverUrlSegura, type ResolverDns } from './url-segura.js';

const dnsFalso =
  (mapa: Record<string, string[]>): ResolverDns =>
  async (host) => {
    const ips = mapa[host];
    if (!ips) throw new Error('ENOTFOUND');
    return ips.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
  };

const resolver = dnsFalso({
  'evolution.example.test': ['93.184.216.34'],
  'interna.example.test': ['10.0.0.5'],
  'mista.example.test': ['93.184.216.34', '192.168.1.10'],
  'v6interna.example.test': ['fd00::1'],
  localhost: ['127.0.0.1', '::1'],
});

async function recusa(url: string, opcoes = { resolver }) {
  await expect(resolverUrlSegura(url, opcoes)).rejects.toBeInstanceOf(ErroUrlInsegura);
}

describe('URL segura da Evolution (SSRF)', () => {
  it('recusa a URL de metadata da nuvem', async () => {
    await recusa('http://169.254.169.254/latest/meta-data');
  });

  it('recusa localhost (nome e literais)', async () => {
    await recusa('http://localhost:8080');
    await recusa('http://127.0.0.1:8080');
    await recusa('http://[::1]:8080');
    await recusa('http://0.0.0.0');
  });

  it('recusa hostname que resolve para IP privado, inclusive se só um dos IPs for privado', async () => {
    await recusa('https://interna.example.test');
    await recusa('https://mista.example.test');
    await recusa('https://v6interna.example.test');
  });

  it('recusa esquema, credenciais, query e fragmento', async () => {
    await recusa('ftp://evolution.example.test');
    await recusa('file:///etc/passwd');
    await recusa('https://user:senha@evolution.example.test');
    await recusa('https://evolution.example.test/?a=1');
    await recusa('https://evolution.example.test/?');
    await recusa('https://evolution.example.test/#x');
    await recusa('https://nao-existe.example.test');
  });

  it('query só passa com permitirQuery (URL assinada do CDN); fragmento nunca', async () => {
    const r = await resolverUrlSegura('https://evolution.example.test/a.jpg?oh=1', { resolver }, { permitirQuery: true });
    expect(r.url.search).toBe('?oh=1');
    await expect(
      resolverUrlSegura('https://evolution.example.test/a.jpg#x', { resolver }, { permitirQuery: true }),
    ).rejects.toBeInstanceOf(ErroUrlInsegura);
    await expect(
      resolverUrlSegura('https://interna.example.test/a.jpg?oh=1', { resolver }, { permitirQuery: true }),
    ).rejects.toBeInstanceOf(ErroUrlInsegura);
  });

  it('aceita host público e devolve o IP resolvido', async () => {
    const r = await resolverUrlSegura('https://evolution.example.test/api', { resolver });
    expect(r.endereco).toEqual({ address: '93.184.216.34', family: 4 });
  });

  it('PERMITIR_URL_PRIVADA desliga só a checagem de IP', async () => {
    const r = await resolverUrlSegura('http://interna.example.test', { resolver, permitirPrivada: true });
    expect(r.endereco.address).toBe('10.0.0.5');
    await expect(resolverUrlSegura('ftp://interna.example.test', { resolver, permitirPrivada: true })).rejects.toBeInstanceOf(
      ErroUrlInsegura,
    );
  });

  it.each([
    ['10.1.2.3', true],
    ['172.16.0.1', true],
    ['172.31.255.255', true],
    ['192.168.0.1', true],
    ['100.64.0.1', true],
    ['100.127.255.255', true],
    ['169.254.1.1', true],
    ['224.0.0.1', true],
    ['255.255.255.255', true],
    ['::', true],
    ['::1', true],
    ['fe80::1', true],
    ['fc00::1', true],
    ['fd12:3456::1', true],
    ['ff02::1', true],
    ['::ffff:10.0.0.1', true],
    ['::ffff:7f00:1', true],
    ['::ffff:169.254.169.254', true],
    ['8.8.8.8', false],
    ['172.32.0.1', false],
    ['100.128.0.1', false],
    ['2606:4700::1111', false],
    ['::ffff:8.8.8.8', false],
    ['não-é-ip', true],
  ])('ipProibido(%s) = %s', (ip, esperado) => {
    expect(ipProibido(ip)).toBe(esperado);
  });
});
