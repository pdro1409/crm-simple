import { describe, expect, it } from 'vitest';
import { aplicarAssinatura, nomeNaAssinatura } from './assinatura.js';

describe('nomeNaAssinatura', () => {
  it('tira os caracteres proibidos antes do trim (sem espaço sobrando antes dos dois-pontos)', () => {
    expect(nomeNaAssinatura({ nome: 'Ana *', nomeAssinatura: null })).toBe('Ana');
    expect(aplicarAssinatura(nomeNaAssinatura({ nome: 'Ana *', nomeAssinatura: null }), 'oi')).toBe('*Ana:*\noi');
    expect(nomeNaAssinatura({ nome: 'x', nomeAssinatura: ' Bia\n' })).toBe('Bia');
  });

  it('nome_assinatura que só tem caracteres proibidos cai para o nome', () => {
    expect(nomeNaAssinatura({ nome: ' Carla ', nomeAssinatura: ' * ' })).toBe('Carla');
    expect(nomeNaAssinatura({ nome: '**', nomeAssinatura: null })).toBe('');
  });
});
