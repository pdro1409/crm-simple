import { describe, expect, it } from 'vitest';
import { cnpjValido, cpfValido, documentoValido, normalizarTelefoneExtra } from './documento.js';

describe('documento', () => {
  it('CPF: confere os dígitos verificadores', () => {
    expect(cpfValido('52998224725')).toBe(true);
    expect(cpfValido('52998224724')).toBe(false);
    expect(cpfValido('11111111111')).toBe(false);
    expect(cpfValido('5299822472')).toBe(false);
  });

  it('CNPJ: confere os dígitos verificadores', () => {
    expect(cnpjValido('11222333000181')).toBe(true);
    expect(cnpjValido('11222333000182')).toBe(false);
    expect(cnpjValido('00000000000000')).toBe(false);
  });

  it('documentoValido escolhe pelo tamanho', () => {
    expect(documentoValido('52998224725')).toBe(true);
    expect(documentoValido('11222333000181')).toBe(true);
    expect(documentoValido('123')).toBe(false);
  });

  it('telefone extra: com DDD ganha o 55; fora do tamanho é null', () => {
    expect(normalizarTelefoneExtra('(11) 3333-4444')).toBe('551133334444');
    expect(normalizarTelefoneExtra('(11) 98765-4321')).toBe('5511987654321');
    expect(normalizarTelefoneExtra('+55 11 98765-4321')).toBe('5511987654321');
    expect(normalizarTelefoneExtra('123')).toBeNull();
  });
});
