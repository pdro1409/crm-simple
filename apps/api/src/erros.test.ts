import { describe, expect, it } from 'vitest';
import { erroDoBanco } from './erros.js';
import { descreverErro } from './log.js';

describe('erroDoBanco e log', () => {
  it('guarda o erro original em cause e o log registra só code e message do Postgres', () => {
    for (const code of ['23505', 'XX000']) {
      const e = erroDoBanco({ code, message: 'msg do pg', details: 'Key (email)=(contato@example.test)' } as never);
      expect(e.cause).toEqual({ code, message: 'msg do pg' });
      const log = descreverErro(e);
      expect(log.pg).toEqual({ code, message: 'msg do pg' });
      expect(JSON.stringify(log)).not.toContain('contato@example.test');
    }
  });

  it('erros da situação da conversa viram 409/422 com mensagem em português', () => {
    const casos = [
      ['55000', 'situacao_invalida', 409, 'A conversa não está numa situação que permita isso.'],
      ['55000', 'desfazer_expirado', 409, 'Não dá mais para desfazer: o prazo passou.'],
      ['55000', 'conversa_arquivada', 409, 'Conversa arquivada. Desarquive para enviar mensagens.'],
      ['22023', 'prazo_invalido', 422, 'Escolha um prazo no futuro, até 1 ano à frente.'],
      ['22023', 'limite_excedido', 422, 'Envie no máximo 1000 conversas por vez.'],
    ] as const;
    for (const [code, message, status, mensagem] of casos) {
      const e = erroDoBanco({ code, message });
      expect({ status: e.status, codigo: e.codigo, mensagem: e.message }).toEqual({ status, codigo: message, mensagem });
    }
  });
});
