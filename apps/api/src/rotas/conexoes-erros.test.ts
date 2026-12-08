import { describe, expect, it } from 'vitest';
import { ErroApi } from '../erros.js';
import { ErroProvedor } from '../whatsapp/provedor.js';
import { erroTesteEvolution, normalizarUrlEvolution } from './conexoes.js';

describe('normalizarUrlEvolution', () => {
  it('mantém a URL base e tira a barra final', () => {
    expect(normalizarUrlEvolution('https://evo.exemplo.test/')).toBe('https://evo.exemplo.test');
    expect(normalizarUrlEvolution('https://exemplo.test/evolution/')).toBe('https://exemplo.test/evolution');
  });
  it('troca a URL do painel (/manager) pela base da API', () => {
    expect(normalizarUrlEvolution('https://evo.exemplo.test/manager')).toBe('https://evo.exemplo.test');
    expect(normalizarUrlEvolution('https://evo.exemplo.test/manager/instance/abc/dashboard')).toBe('https://evo.exemplo.test');
    expect(normalizarUrlEvolution('https://exemplo.test/evo/manager/')).toBe('https://exemplo.test/evo');
  });
  it('preserva a query (a checagem de URL segura recusa adiante)', () => {
    expect(normalizarUrlEvolution('https://evo.exemplo.test/?x=1')).toContain('?x=1');
  });
  it('não mexe em caminho que só começa com "manager"', () => {
    expect(normalizarUrlEvolution('https://exemplo.test/managerapi')).toBe('https://exemplo.test/managerapi');
  });
});

describe('erroTesteEvolution', () => {
  const codigo = (e: unknown) => (erroTesteEvolution(e, 'Minha-Instancia') as ErroApi & { codigo: string }).codigo;
  it('404 vira instância não encontrada, citando o nome', () => {
    const e = erroTesteEvolution(new ErroProvedor('http', 'x', 404), 'Minha-Instancia');
    expect(e).toBeInstanceOf(ErroApi);
    expect(e.message).toContain('"Minha-Instancia"');
    expect(codigo(new ErroProvedor('http', 'x', 404))).toBe('instancia_nao_encontrada');
  });
  it('401/403 vira token recusado', () => {
    expect(codigo(new ErroProvedor('http', 'x', 401))).toBe('token_recusado');
    expect(codigo(new ErroProvedor('http', 'x', 403))).toBe('token_recusado');
  });
  it('rede, timeout e URL bloqueada viram Evolution inacessível', () => {
    expect(codigo(new ErroProvedor('rede', 'x'))).toBe('evolution_inacessivel');
    expect(codigo(new ErroProvedor('timeout', 'x'))).toBe('evolution_inacessivel');
  });
});
