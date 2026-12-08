import { describe, expect, it } from 'vitest';
import { normalizarTelefone } from './telefone.js';

describe('normalizarTelefone', () => {
  it('extrai os dígitos de um JID', () => {
    expect(normalizarTelefone('5511987654321@s.whatsapp.net')).toBe('5511987654321');
    expect(normalizarTelefone('5511987654321:12@s.whatsapp.net')).toBe('5511987654321');
  });
  it('insere o nono dígito em celular BR antigo', () => {
    expect(normalizarTelefone('551187654321')).toBe('5511987654321');
    expect(normalizarTelefone('+55 (21) 6123-4567')).toBe('5521961234567');
  });
  it('não mexe em fixo BR nem em número estrangeiro', () => {
    expect(normalizarTelefone('551132654321')).toBe('551132654321');
    expect(normalizarTelefone('14155552671')).toBe('14155552671');
  });
  it('rejeita tamanhos inválidos', () => {
    expect(normalizarTelefone('1234567')).toBeNull();
    expect(normalizarTelefone('1234567890123456')).toBeNull();
    expect(normalizarTelefone('')).toBeNull();
    expect(normalizarTelefone(null)).toBeNull();
  });
});
