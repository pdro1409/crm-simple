import { describe, expect, it } from 'vitest';
import { antecipar, emOrdem } from './paralelo.js';

const depois = <T>(ms: number, valor: T) => new Promise<T>((ok) => setTimeout(() => ok(valor), ms));
const falhaDepois = (ms: number, msg: string) => new Promise<never>((_, erro) => setTimeout(() => erro(new Error(msg)), ms));

describe('emOrdem', () => {
  it('devolve os valores na ordem dos argumentos', async () => {
    expect(await emOrdem(depois(20, 'a'), depois(1, 2), Promise.resolve(null))).toEqual(['a', 2, null]);
  });

  it('lança o erro do primeiro argumento que falhou, mesmo que outro falhe antes no tempo', async () => {
    await expect(emOrdem(falhaDepois(20, 'primeiro'), falhaDepois(1, 'segundo'))).rejects.toThrow('primeiro');
    await expect(emOrdem(depois(5, 1), falhaDepois(1, 'segundo'))).rejects.toThrow('segundo');
  });

  it('espera todas antes de lançar (nenhuma consulta fica correndo depois da resposta)', async () => {
    let terminou = false;
    const lenta = depois(20, 1).then((v) => {
      terminou = true;
      return v;
    });
    await expect(emOrdem(Promise.reject(new Error('x')), lenta)).rejects.toThrow('x');
    expect(terminou).toBe(true);
  });
});

describe('antecipar', () => {
  it('quem aguarda recebe o erro; quem não aguarda não gera unhandledRejection', async () => {
    const falhas: unknown[] = [];
    const ouvinte = (e: unknown) => falhas.push(e);
    process.on('unhandledRejection', ouvinte);
    try {
      antecipar(Promise.reject(new Error('ninguém aguardou')));
      const aguardada = antecipar(Promise.reject(new Error('aguardada')));
      await expect(aguardada).rejects.toThrow('aguardada');
      await depois(10, null);
      expect(falhas).toEqual([]);
    } finally {
      process.off('unhandledRejection', ouvinte);
    }
  });
});
