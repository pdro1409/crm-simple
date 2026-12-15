import { webcrypto } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from './db/tipos.js';
import { usuarioDoToken } from './auth.js';

const URL_SUPABASE = 'http://supabase.example.test';
const KID = 'chave-de-teste';

const b64url = (dados: Uint8Array | string) =>
  Buffer.from(typeof dados === 'string' ? dados : dados).toString('base64url');

let chaves: webcrypto.CryptoKeyPair;
let jwkPublica: Record<string, unknown>;

beforeAll(async () => {
  chaves = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  jwkPublica = { ...(await webcrypto.subtle.exportKey('jwk', chaves.publicKey)), kid: KID, alg: 'ES256', key_ops: ['verify'] };
});

/** JWT ES256 assinado com a chave do teste (como o Supabase de produção). */
async function assinar(claims: Record<string, unknown>, chave = chaves.privateKey): Promise<string> {
  const cabecalho = b64url(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid: KID }));
  const corpo = b64url(JSON.stringify(claims));
  const assinatura = await webcrypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    chave,
    new TextEncoder().encode(`${cabecalho}.${corpo}`),
  );
  return `${cabecalho}.${corpo}.${b64url(new Uint8Array(assinatura))}`;
}

const agora = () => Math.floor(Date.now() / 1000);
const claimsUsuario = (extra: Record<string, unknown> = {}) => ({
  sub: '11111111-1111-4111-8111-111111111111',
  role: 'authenticated',
  aud: 'authenticated',
  email: 'atendente@example.test',
  exp: agora() + 3600,
  ...extra,
});

/** Supabase falso: serve o JWKS e registra toda chamada (o /auth/v1/user não pode ser chamado com ES256). */
let chamadas: string[] = [];
function cliente() {
  return createClient<Database>(URL_SUPABASE, 'chave-de-teste', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: async (entrada: string | URL | Request) => {
        const url = String(entrada instanceof Request ? entrada.url : entrada);
        chamadas.push(new URL(url).pathname);
        if (url.endsWith('/auth/v1/.well-known/jwks.json')) return Response.json({ keys: [jwkPublica] });
        return Response.json({ code: 401, msg: 'invalid JWT' }, { status: 401 });
      },
    },
  });
}

beforeEach(() => {
  chamadas = [];
});

describe('usuarioDoToken (JWT ES256 conferido localmente)', () => {
  it('token válido de usuário: id e e-mail dos claims, sem chamar o Auth (JWKS lido uma vez só)', async () => {
    const supabase = cliente();
    const token = await assinar(claimsUsuario());
    expect(await usuarioDoToken(supabase, token)).toEqual({
      id: '11111111-1111-4111-8111-111111111111',
      email: 'atendente@example.test',
    });
    expect(await usuarioDoToken(supabase, token)).not.toBeNull();
    expect(chamadas).toEqual(['/auth/v1/.well-known/jwks.json']);
  });

  it('sem e-mail nos claims: e-mail vazio', async () => {
    const token = await assinar(claimsUsuario({ email: undefined }));
    expect(await usuarioDoToken(cliente(), token)).toEqual({ id: '11111111-1111-4111-8111-111111111111', email: '' });
  });

  it('token expirado → null', async () => {
    const token = await assinar(claimsUsuario({ exp: agora() - 10 }));
    expect(await usuarioDoToken(cliente(), token)).toBeNull();
  });

  it('token sem exp → null', async () => {
    const token = await assinar(claimsUsuario({ exp: undefined }));
    expect(await usuarioDoToken(cliente(), token)).toBeNull();
  });

  it('papel anon ou service_role (mesmo bem assinado) → null', async () => {
    for (const role of ['anon', 'service_role']) {
      const token = await assinar(claimsUsuario({ role }));
      expect(await usuarioDoToken(cliente(), token)).toBeNull();
    }
    // A chave anon/service_role não tem `sub`.
    expect(await usuarioDoToken(cliente(), await assinar({ role: 'authenticated', exp: agora() + 60 }))).toBeNull();
  });

  it('assinatura de outra chave → null', async () => {
    const outra = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const token = await assinar(claimsUsuario(), outra.privateKey);
    expect(await usuarioDoToken(cliente(), token)).toBeNull();
  });

  it('claims alterados depois de assinar → null', async () => {
    const token = await assinar(claimsUsuario());
    const [cab, , sig] = token.split('.');
    const forjado = `${cab}.${b64url(JSON.stringify(claimsUsuario({ sub: '22222222-2222-4222-8222-222222222222' })))}.${sig}`;
    expect(await usuarioDoToken(cliente(), forjado)).toBeNull();
  });

  it('alg desconhecido no cabeçalho ou token malformado → null (não 500)', async () => {
    const token = await assinar(claimsUsuario());
    const [, corpo, sig] = token.split('.');
    const cab = b64url(JSON.stringify({ alg: 'XX999', typ: 'JWT', kid: KID }));
    expect(await usuarioDoToken(cliente(), `${cab}.${corpo}.${sig}`)).toBeNull();
    expect(await usuarioDoToken(cliente(), 'invalido')).toBeNull();
  });

  it('token HS256 (chave legada) cai no servidor de Auth; recusado lá → null', async () => {
    const cab = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const token = `${cab}.${b64url(JSON.stringify(claimsUsuario()))}.${b64url('assinatura')}`;
    expect(await usuarioDoToken(cliente(), token)).toBeNull();
    expect(chamadas).toEqual(['/auth/v1/user']);
  });
});
