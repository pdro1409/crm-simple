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
});
