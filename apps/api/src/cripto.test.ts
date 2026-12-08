import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { conferirToken, criarCripto, gerarTokenWebhook, sha256 } from './cripto.js';

describe('cripto', () => {
  const cripto = criarCripto(randomBytes(32));

  it('cifra e decifra no formato iv.tag.dado', () => {
    const c = cripto.cifrar('token-de-teste');
    expect(c.split('.')).toHaveLength(3);
    expect(c).not.toContain('token-de-teste');
    expect(cripto.decifrar(c)).toBe('token-de-teste');
  });

  it('IV aleatório: o mesmo texto gera cifras diferentes', () => {
    expect(cripto.cifrar('x')).not.toBe(cripto.cifrar('x'));
  });

  it('rejeita dado adulterado e chave errada', () => {
    const c = cripto.cifrar('token-de-teste');
    const [iv, tag, dado] = c.split('.') as [string, string, string];
    const adulterado = Buffer.from(dado, 'base64');
    adulterado[0]! ^= 1;
    expect(() => cripto.decifrar(`${iv}.${tag}.${adulterado.toString('base64')}`)).toThrow();
    expect(() => criarCripto(randomBytes(32)).decifrar(c)).toThrow();
  });

  it('exige chave de 32 bytes', () => {
    expect(() => criarCripto(randomBytes(16))).toThrow();
  });

  it('token do webhook: 64 hex e conferência pelo hash', () => {
    const t = gerarTokenWebhook();
    expect(t).toMatch(/^[0-9a-f]{64}$/);
    const hash = sha256(t);
    expect(conferirToken(t, hash)).toBe(true);
    expect(conferirToken(`${t}x`, hash)).toBe(false);
    expect(conferirToken(t, 'abc')).toBe(false);
  });
});
