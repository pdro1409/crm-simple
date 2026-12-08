import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** AES-256-GCM. Formato: `iv.tag.dado`, cada parte em base64. */
export interface Cripto {
  cifrar(texto: string): string;
  decifrar(cifrado: string): string;
}

export function criarCripto(chave: Buffer): Cripto {
  if (chave.length !== 32) throw new Error('A chave precisa ter 32 bytes');
  return {
    cifrar(texto) {
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', chave, iv);
      const dado = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
      const tag = c.getAuthTag();
      return [iv, tag, dado].map((b) => b.toString('base64')).join('.');
    },
    decifrar(cifrado) {
      const partes = cifrado.split('.');
      if (partes.length !== 3) throw new Error('Texto cifrado inválido');
      const [iv, tag, dado] = partes.map((p) => Buffer.from(p, 'base64')) as [Buffer, Buffer, Buffer];
      const d = createDecipheriv('aes-256-gcm', chave, iv);
      d.setAuthTag(tag);
      return Buffer.concat([d.update(dado), d.final()]).toString('utf8');
    },
  };
}

export function sha256(texto: string): string {
  return createHash('sha256').update(texto, 'utf8').digest('hex');
}

/** Token do webhook: 32 bytes aleatórios em hex. */
export function gerarTokenWebhook(): string {
  return randomBytes(32).toString('hex');
}

/** Compara o hash do token recebido com o hash guardado, em tempo constante. */
export function conferirToken(token: string, hashGuardado: string): boolean {
  const a = Buffer.from(sha256(token), 'hex');
  const b = Buffer.from(hashGuardado, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
