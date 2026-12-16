import { describe, expect, it } from 'vitest';
import { podeVerConversa, type MembroComAcesso } from './acesso.js';
import type { Chave } from './permissoes.js';

const A = 'usuario-a';
const B = 'usuario-b';
const NUMERO = 'conexao-1';

function membro(usuarioId: string, chaves: Chave[], extra: Partial<MembroComAcesso> = {}): MembroComAcesso {
  return { usuarioId, acessoTotal: false, permissoes: new Set(chaves), conexoes: new Set([NUMERO]), ...extra };
}

type Situacao = 'aberta' | 'em_espera' | 'finalizada' | 'arquivada';
function conversa(situacao: Situacao, responsavel: string | null, ultimo: string | null = null) {
  return { situacao, responsavel_id: responsavel, ultimo_responsavel_id: ultimo, conexao_id: NUMERO };
}

const atendenteA = membro(A, ['mensagens.ver', 'mensagens.enviar']);
const atendenteB = membro(B, ['mensagens.ver', 'mensagens.enviar']);
const supervisor = membro('supervisor', ['mensagens.ver', 'conversas.ver_todas']);
const admin = membro('admin', [], { acessoTotal: true, conexoes: new Set() });

describe('podeVerConversa', () => {
  it('aberta ou em espera sem responsável: fila para todos do número', () => {
    for (const s of ['aberta', 'em_espera'] as const) {
      expect(podeVerConversa(atendenteB, conversa(s, null, A)), s).toBe(true);
      expect(podeVerConversa(membro(B, ['mensagens.ver'], { conexoes: new Set() }), conversa(s, null)), s).toBe(false);
    }
  });

  it('aberta com responsável: só ele, quem vê todas e admin', () => {
    const c = conversa('aberta', A);
    expect(podeVerConversa(atendenteA, c)).toBe(true);
    expect(podeVerConversa(atendenteB, c)).toBe(false);
    expect(podeVerConversa(supervisor, c)).toBe(true);
    expect(podeVerConversa(admin, c)).toBe(true);
  });

  it('finalizada ou arquivada sem responsável: só o último responsável, quem vê todas no número e admin', () => {
    for (const s of ['finalizada', 'arquivada'] as const) {
      const c = conversa(s, null, A);
      expect(podeVerConversa(atendenteA, c), s).toBe(true);
      expect(podeVerConversa(atendenteB, c), s).toBe(false);
      expect(podeVerConversa(supervisor, c), s).toBe(true);
      expect(podeVerConversa(admin, c), s).toBe(true);
      // ver_todas vale só nos números do membro; o último responsável vê mesmo sem o número.
      expect(podeVerConversa({ ...supervisor, conexoes: new Set() }, c), s).toBe(false);
      expect(podeVerConversa({ ...atendenteA, conexoes: new Set() }, c), s).toBe(true);
    }
  });

  it('finalizada sem último responsável (finalizada da fila): ninguém do número sem ver_todas', () => {
    const c = conversa('finalizada', null, null);
    expect(podeVerConversa(atendenteA, c)).toBe(false);
    expect(podeVerConversa(supervisor, c)).toBe(true);
  });

  it('sem nenhum "ver" não vê nada', () => {
    expect(podeVerConversa(membro(A, ['mensagens.enviar']), conversa('finalizada', null, A))).toBe(false);
  });
});
