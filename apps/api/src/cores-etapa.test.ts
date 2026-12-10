import { describe, expect, it } from 'vitest';
import { PALETA_ETAPA, corEtapa, corPadraoEtapa } from './cores-etapa.js';

describe('paleta de etapas', () => {
  it('tem 12 cores sem repetir', () => {
    expect(PALETA_ETAPA).toHaveLength(12);
    expect(new Set(PALETA_ETAPA).size).toBe(12);
  });

  it('ganho é verde e perdido é vermelho, em qualquer posição', () => {
    expect(corPadraoEtapa('ganho', 0)).toBe('verde');
    expect(corPadraoEtapa('perdido', 7)).toBe('vermelho');
  });

  // Mesma ordem de --color-etapa-1..10 (blue, violet, amber, cyan, pink, indigo, orange, teal, fuchsia, sky).
  it('normal segue a rotação pelo índice, voltando ao início depois de 10', () => {
    const esperadas = ['azul', 'violeta', 'ambar', 'ciano', 'rosa', 'indigo', 'laranja', 'teal', 'roxo', 'celeste'];
    expect(esperadas.map((_, i) => corPadraoEtapa('normal', i))).toEqual(esperadas);
    expect(corPadraoEtapa('normal', 10)).toBe('azul');
    expect(corPadraoEtapa('normal', 13)).toBe('ciano');
  });

  it('índice inválido cai na primeira cor', () => {
    expect(corPadraoEtapa('normal', -1)).toBe('azul');
    expect(corPadraoEtapa('normal', Number.NaN)).toBe('azul');
  });

  it('o enum aceita só nomes da paleta', () => {
    expect(corEtapa.safeParse('celeste').success).toBe(true);
    expect(corEtapa.safeParse('cinza').success).toBe(false);
    expect(corEtapa.safeParse('#ff0000').success).toBe(false);
  });
});
