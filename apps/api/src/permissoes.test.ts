import { describe, expect, it } from 'vitest';
import { ErroApi } from './erros.js';
import { CHAVES, GRUPOS, validarChaves } from './permissoes.js';
import { nomeDeCopia } from './rotas/cargos.js';

function erroDe(f: () => unknown): ErroApi {
  try {
    f();
  } catch (e) {
    if (e instanceof ErroApi) return e;
    throw e;
  }
  throw new Error('não lançou');
}

describe('catálogo de permissões', () => {
  it('cada chave está em exatamente um grupo; o ver do grupo é do próprio grupo', () => {
    const nosGrupos = GRUPOS.flatMap((g) => g.chaves);
    expect([...nosGrupos].sort()).toEqual([...CHAVES].sort());
    expect(new Set(nosGrupos).size).toBe(CHAVES.length);
    for (const g of GRUPOS) if (g.ver) expect(g.chaves).toContain(g.ver);
  });

  it('validarChaves: tira repetidas, devolve na ordem do catálogo', () => {
    expect(validarChaves(['funil.mover', 'funil.ver', 'mensagens.ver', 'funil.ver'])).toEqual([
      'mensagens.ver',
      'funil.ver',
      'funil.mover',
    ]);
    expect(validarChaves([])).toEqual([]);
    expect(validarChaves([...CHAVES])).toEqual([...CHAVES]);
    // Configurações não tem ver: cada chave vale sozinha.
    expect(validarChaves(['tags.gerenciar'])).toEqual(['tags.gerenciar']);
  });

  it('validarChaves: chave desconhecida → 422 chave_invalida; ação sem o ver do grupo → 422 chave_sem_ver', () => {
    const desconhecida = erroDe(() => validarChaves(['mensagens.ver', 'mensagens.apagar']));
    expect([desconhecida.status, desconhecida.codigo]).toEqual([422, 'chave_invalida']);
    expect(desconhecida.message).toContain('mensagens.apagar');

    for (const [acao, ver, grupo] of [
      ['mensagens.enviar', 'mensagens.ver', 'Mensagens'],
      ['conversas.transferir', 'mensagens.ver', 'Mensagens'],
      ['funil.mover', 'funil.ver', 'Funil'],
      ['leads.excluir', 'leads.ver', 'Leads'],
      ['automacoes.editar', 'automacoes.ver', 'Automações'],
    ] as const) {
      const e = erroDe(() => validarChaves([acao]));
      expect([e.status, e.codigo]).toEqual([422, 'chave_sem_ver']);
      expect(e.message).toBe(`Para dar ações de ${grupo}, o cargo precisa poder ver ${grupo}.`);
      expect(validarChaves([acao, ver])).toHaveLength(2);
    }
  });

  it('nomeDeCopia: primeiro nome livre e cabe em 60 caracteres', () => {
    expect(nomeDeCopia('Atendente', new Set())).toBe('Atendente (cópia)');
    expect(nomeDeCopia('Atendente', new Set(['atendente (cópia)']))).toBe('Atendente (cópia 2)');
    expect(nomeDeCopia('Atendente', new Set(['atendente (cópia)', 'atendente (cópia 2)']))).toBe('Atendente (cópia 3)');
    const longo = 'x'.repeat(60);
    expect(nomeDeCopia(longo, new Set())).toHaveLength(60);
    expect(nomeDeCopia(longo, new Set())).toMatch(/ \(cópia\)$/);
  });
});
