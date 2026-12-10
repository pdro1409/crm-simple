import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { criarConta } from '../src/criar-conta.js';
import { Ambiente } from './ambiente.js';
import { CHAVES } from '../src/permissoes.js';

const opcoes = { webOrigin: 'http://web.example.test' };
const emailNovo = (p: string) => `${p}-${randomUUID().slice(0, 8)}@example.test`;

describe('comando interno criar-conta', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  it('com --senha: cria usuário confirmado, conta, admin e funil padrão; o admin entra', async () => {
    const email = emailNovo('Dono').toUpperCase();
    const senha = `senha-de-teste-${randomUUID()}`;
    const r = await criarConta(amb.admin, { empresa: ' Loja Nova ', nome: 'Dona', email, senha }, opcoes);
    amb.registrarConta(r.contaId);
    amb.registrarUsuario(r.usuarioId);
    expect(r).toMatchObject({ email: email.toLowerCase(), empresa: 'Loja Nova', nome: 'Dona', acesso: 'senha_definida' });

    const { data: conta } = await amb.admin.from('contas').select('nome').eq('id', r.contaId).single();
    expect(conta!.nome).toBe('Loja Nova');
    const { data: funis } = await amb.admin.from('funis').select('nome').eq('conta_id', r.contaId);
    expect(funis).toEqual([{ nome: 'Atendimento' }]);

    const jwt = await amb.login(email.toLowerCase(), senha);
    const eu = await amb.api({ id: r.usuarioId, email, jwt }).get('/api/eu');
    expect(eu.body).toEqual({
      usuarioId: r.usuarioId,
      contaId: r.contaId,
      nome: 'Dona',
      cargo: { id: expect.any(String), nome: 'Administrador', acessoTotal: true },
      permissoes: [...CHAVES],
      alcance: { leads: 'todos', funilIds: null },
    });
    // Cargos padrão criados com a conta.
    const { data: cargos } = await amb.admin.from('cargos').select('nome, sistema').eq('conta_id', r.contaId).order('nome');
    expect(cargos).toEqual([
      { nome: 'Administrador', sistema: true },
      { nome: 'Atendente', sistema: false },
      { nome: 'Supervisor', sistema: false },
    ]);
  });

  it('sem --senha: envia convite e o admin aparece como pendente', async () => {
    const email = emailNovo('convidado');
    const r = await criarConta(amb.admin, { empresa: 'Loja', nome: 'Admin', email }, opcoes);
    amb.registrarConta(r.contaId);
    amb.registrarUsuario(r.usuarioId);
    expect(r.acesso).toBe('convite_enviado');
    const { data } = await amb.admin.auth.admin.getUserById(r.usuarioId);
    expect(data.user!.email).toBe(email);
    expect(data.user!.invited_at).toBeTruthy();
    expect(data.user!.last_sign_in_at ?? null).toBeNull();
  });

  it('e-mail já no Auth sem conta: usa o usuário existente', async () => {
    const u = await amb.criarUsuario('sem-conta');
    for (const senha of [undefined, 'outra-senha-qualquer']) {
      const r = await criarConta(amb.admin, { empresa: 'Loja', nome: 'Admin', email: u.email, senha }, opcoes);
      amb.registrarConta(r.contaId);
      expect(r).toMatchObject({ usuarioId: u.id, acesso: 'usuario_existente' });
      // Libera o usuário para a próxima variante.
      await amb.admin.from('contas').delete().eq('id', r.contaId);
    }
  });

  it('recusa e-mail que já é membro de alguma conta, sem criar nada', async () => {
    const { admin } = await amb.criarConta();
    const { count: antes } = await amb.admin.from('contas').select('id', { count: 'exact', head: true });
    for (const senha of [undefined, 'senha-de-teste-123']) {
      await expect(
        criarConta(amb.admin, { empresa: 'Outra', nome: 'X', email: admin.email.toUpperCase(), senha }, opcoes),
      ).rejects.toThrow('Este e-mail já é membro de uma conta.');
    }
    const { count: depois } = await amb.admin.from('contas').select('id', { count: 'exact', head: true });
    expect(depois).toBe(antes);
  });

  it('valida a entrada', async () => {
    await expect(criarConta(amb.admin, { empresa: '', nome: 'X', email: 'a@example.test' }, opcoes)).rejects.toThrow(
      'Dados inválidos',
    );
    await expect(criarConta(amb.admin, { empresa: 'X', nome: 'X', email: 'nao-e-email' }, opcoes)).rejects.toThrow(
      'Dados inválidos',
    );
    await expect(
      criarConta(amb.admin, { empresa: 'X', nome: 'X', email: 'a@example.test', senha: 'curta' }, opcoes),
    ).rejects.toThrow('Dados inválidos');
  });
});
