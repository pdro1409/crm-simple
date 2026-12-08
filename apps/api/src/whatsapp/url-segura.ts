import { lookup as lookupDns } from 'node:dns/promises';
import type { LookupFunction } from 'node:net';
import { BlockList, isIP } from 'node:net';
import { Agent } from 'undici';

/**
 * Defesa contra SSRF pela URL da Evolution informada pelo cliente.
 *
 * - Só http/https, sem credenciais, query ou fragmento.
 * - Resolve o DNS e recusa se QUALQUER endereço for interno (loopback, RFC1918, link-local,
 *   CGNAT, 0/8, ULA, multicast, IPv4-mapped privado...).
 * - O fetch usa um Agent cujo `connect.lookup` devolve o IP já validado (contra DNS rebinding).
 *
 * `PERMITIR_URL_PRIVADA=1` (só dev e teste) desliga a checagem de IP; o formato continua valendo.
 */

export interface EnderecoResolvido {
  address: string;
  family: 4 | 6;
}

export type ResolverDns = (host: string) => Promise<EnderecoResolvido[]>;

export interface OpcoesUrlSegura {
  /** Desliga a checagem de IP (PERMITIR_URL_PRIVADA=1). Nunca em produção. */
  permitirPrivada?: boolean;
  /** Troca o DNS (testes). Padrão: dns.promises.lookup com all: true. */
  resolver?: ResolverDns;
}

export class ErroUrlInsegura extends Error {
  /** true quando o DNS falhou (pode ser passageiro); false quando a URL ou o IP são proibidos. */
  constructor(
    mensagem: string,
    readonly dnsFalhou = false,
  ) {
    super(mensagem);
    this.name = 'ErroUrlInsegura';
  }
}

const bloqueados = new BlockList();
// IPv4
for (const [rede, prefixo] of [
  ['0.0.0.0', 8], // "esta rede"
  ['10.0.0.0', 8], // RFC1918
  ['100.64.0.0', 10], // CGNAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local (metadata de nuvem)
  ['172.16.0.0', 12], // RFC1918
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.168.0.0', 16], // RFC1918
  ['198.18.0.0', 15], // benchmark
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reservado + broadcast
] as const) {
  bloqueados.addSubnet(rede, prefixo, 'ipv4');
}
// IPv6
for (const [rede, prefixo] of [
  ['::', 128], // não especificado
  ['::1', 128], // loopback
  ['64:ff9b::', 96], // NAT64 (pode embutir IPv4 interno)
  ['100::', 64], // discard
  ['fc00::', 7], // ULA
  ['fe80::', 10], // link-local
  ['ff00::', 8], // multicast
] as const) {
  bloqueados.addSubnet(rede, prefixo, 'ipv6');
}

/** IPv4 embutido em IPv6 (::ffff:a.b.c.d, ::a.b.c.d, ::ffff:0a00:0001). */
function ipv4Embutido(ip: string): string | null {
  const m = /^::(?:ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (m) return m[1]!;
  const h = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ip);
  if (h) {
    const a = parseInt(h[1]!, 16);
    const b = parseInt(h[2]!, 16);
    return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
  }
  return null;
}

/** true se o IP não pode ser destino de uma chamada para fora. */
export function ipProibido(ip: string): boolean {
  const semZona = ip.split('%')[0]!.toLowerCase();
  const familia = isIP(semZona);
  if (familia === 4) return bloqueados.check(semZona, 'ipv4');
  if (familia === 6) {
    const v4 = ipv4Embutido(semZona);
    if (v4) return bloqueados.check(v4, 'ipv4');
    return bloqueados.check(semZona, 'ipv6');
  }
  return true;
}

export interface FormatoUrl {
  /** Aceita query string (URL de foto do CDN do WhatsApp, que vem assinada na query). Fragmento nunca. */
  permitirQuery?: boolean;
}

/** Confere o formato da URL. Não faz I/O. */
export function conferirFormatoUrl(bruta: string, formato: FormatoUrl = {}): URL {
  let url: URL;
  try {
    url = new URL(bruta);
  } catch {
    throw new ErroUrlInsegura('URL inválida.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ErroUrlInsegura('A URL precisa usar http ou https.');
  }
  if (url.username || url.password) throw new ErroUrlInsegura('A URL não pode ter usuário ou senha.');
  if (url.hash || bruta.includes('#')) throw new ErroUrlInsegura('A URL não pode ter fragmento.');
  if (!formato.permitirQuery && (url.search || bruta.includes('?'))) {
    throw new ErroUrlInsegura('A URL não pode ter query string nem fragmento.');
  }
  if (!url.hostname) throw new ErroUrlInsegura('URL sem host.');
  return url;
}

const resolverPadrao: ResolverDns = async (host) => {
  const r = await lookupDns(host, { all: true, verbatim: true });
  return r.map((e) => ({ address: e.address, family: e.family === 6 ? 6 : 4 }));
};

/** Tira os colchetes de um IPv6 literal no hostname da URL. */
function hostSemColchetes(url: URL): string {
  return url.hostname.replace(/^\[(.*)\]$/, '$1');
}

/**
 * Valida a URL e resolve o host. Devolve o endereço que deve ser usado na conexão.
 * Lança ErroUrlInsegura se o formato for inválido ou se algum IP for interno.
 */
export async function resolverUrlSegura(
  bruta: string,
  opcoes: OpcoesUrlSegura = {},
  formato: FormatoUrl = {},
): Promise<{ url: URL; endereco: EnderecoResolvido }> {
  const url = conferirFormatoUrl(bruta, formato);
  const host = hostSemColchetes(url);
  const literal = isIP(host);
  let enderecos: EnderecoResolvido[];
  if (literal) {
    enderecos = [{ address: host, family: literal === 6 ? 6 : 4 }];
  } else {
    try {
      enderecos = await (opcoes.resolver ?? resolverPadrao)(host);
    } catch {
      throw new ErroUrlInsegura('Não foi possível resolver o endereço da URL.', true);
    }
  }
  if (enderecos.length === 0) throw new ErroUrlInsegura('Não foi possível resolver o endereço da URL.', true);
  if (!opcoes.permitirPrivada && enderecos.some((e) => ipProibido(e.address))) {
    throw new ErroUrlInsegura('A URL aponta para um endereço de rede interna, que não é permitido.');
  }
  return { url, endereco: enderecos[0]! };
}

/** Agent do undici que só conecta no endereço já validado, ignorando um novo DNS. */
export function agentFixo(endereco: EnderecoResolvido): Agent {
  const lookup: LookupFunction = (_host, opcoes, callback) => {
    if (opcoes && typeof opcoes === 'object' && opcoes.all) {
      (callback as (e: null, l: EnderecoResolvido[]) => void)(null, [endereco]);
    } else {
      callback(null, endereco.address, endereco.family);
    }
  };
  return new Agent({ connect: { lookup } });
}
