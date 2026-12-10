import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import { criarSupabaseAdmin } from '../src/db/cliente.js';
import type { Logger } from '../src/log.js';
import { CHAVES, type Chave } from '../src/permissoes.js';
import { Ambiente, mensagemTexto, type Usuario } from './ambiente.js';

const X = randomUUID();
const Y = randomUUID();

interface Rota {
  metodo: 'get' | 'post' | 'put' | 'patch' | 'delete';
  caminho: string;
  /** Qualquer uma basta. Vazio = só acesso total (Administrador). */
  chaves: Chave[];
}

/** Rotas protegidas por chave ou por acesso total. Ids aleatórios: com a chave, a resposta é 404/422, nunca 403. */
const ROTAS: Rota[] = [
  { metodo: 'post', caminho: '/api/conexoes', chaves: ['conexoes.gerenciar'] },
  { metodo: 'patch', caminho: `/api/conexoes/${X}`, chaves: ['conexoes.gerenciar'] },
  { metodo: 'delete', caminho: `/api/conexoes/${X}`, chaves: ['conexoes.gerenciar'] },
  { metodo: 'get', caminho: `/api/conexoes/${X}/qr`, chaves: ['conexoes.gerenciar'] },
  { metodo: 'post', caminho: `/api/conexoes/${X}/desconectar`, chaves: ['conexoes.gerenciar'] },
  { metodo: 'post', caminho: `/api/conexoes/${X}/sincronizar`, chaves: ['conexoes.gerenciar'] },
  { metodo: 'put', caminho: `/api/conexoes/${X}/usuarios`, chaves: ['conexoes.gerenciar'] },
  { metodo: 'post', caminho: '/api/funis', chaves: ['funis.gerenciar'] },
  { metodo: 'patch', caminho: `/api/funis/${X}`, chaves: ['funis.gerenciar'] },
  { metodo: 'delete', caminho: `/api/funis/${X}`, chaves: ['funis.gerenciar'] },
  { metodo: 'post', caminho: `/api/funis/${X}/etapas`, chaves: ['funis.gerenciar'] },
  { metodo: 'put', caminho: `/api/funis/${X}/etapas/ordem`, chaves: ['funis.gerenciar'] },
  { metodo: 'patch', caminho: `/api/etapas/${X}`, chaves: ['funis.gerenciar'] },
  { metodo: 'delete', caminho: `/api/etapas/${X}`, chaves: ['funis.gerenciar'] },
  { metodo: 'post', caminho: `/api/funis/${X}/membros`, chaves: ['funis.gerenciar'] },
  { metodo: 'delete', caminho: `/api/funis/${X}/membros/${Y}`, chaves: ['funis.gerenciar'] },
  { metodo: 'post', caminho: '/api/tags', chaves: ['tags.gerenciar', 'leads.editar'] },
  { metodo: 'patch', caminho: `/api/tags/${X}`, chaves: ['tags.gerenciar'] },
  { metodo: 'delete', caminho: `/api/tags/${X}`, chaves: ['tags.gerenciar'] },
  { metodo: 'patch', caminho: `/api/leads/${X}`, chaves: ['leads.editar'] },
  { metodo: 'post', caminho: '/api/leads/busca-documento', chaves: ['mensagens.ver', 'funil.ver', 'leads.ver'] },
  { metodo: 'post', caminho: `/api/leads/${X}/documento/revelar`, chaves: ['leads.editar'] },
  { metodo: 'post', caminho: `/api/leads/${X}/telefones`, chaves: ['leads.editar'] },
  { metodo: 'patch', caminho: `/api/leads/${X}/telefones/${Y}`, chaves: ['leads.editar'] },
  { metodo: 'delete', caminho: `/api/leads/${X}/telefones/${Y}`, chaves: ['leads.editar'] },
  { metodo: 'post', caminho: `/api/leads/${X}/anotacoes`, chaves: ['leads.editar'] },
  { metodo: 'patch', caminho: `/api/leads/${X}/anotacoes/${Y}`, chaves: ['leads.editar'] },
  { metodo: 'delete', caminho: `/api/leads/${X}/anotacoes/${Y}`, chaves: ['leads.editar'] },
  { metodo: 'post', caminho: `/api/leads/${X}/tags`, chaves: ['leads.editar'] },
  { metodo: 'delete', caminho: `/api/leads/${X}/tags/${Y}`, chaves: ['leads.editar'] },
  { metodo: 'delete', caminho: `/api/leads/${X}`, chaves: ['leads.excluir'] },
  { metodo: 'get', caminho: `/api/leads/${X}/exclusao`, chaves: ['leads.excluir'] },
  { metodo: 'post', caminho: '/api/negocios', chaves: ['negocios.editar'] },
  { metodo: 'patch', caminho: `/api/negocios/${X}`, chaves: ['negocios.editar'] },
  { metodo: 'post', caminho: `/api/negocios/${X}/mover`, chaves: ['funil.mover'] },
  { metodo: 'delete', caminho: `/api/negocios/${X}`, chaves: ['negocios.excluir'] },
  { metodo: 'post', caminho: `/api/negocios/${X}/arquivos`, chaves: ['negocios.editar'] },
  { metodo: 'patch', caminho: `/api/negocio-arquivos/${X}`, chaves: ['negocios.editar'] },
  { metodo: 'delete', caminho: `/api/negocio-arquivos/${X}`, chaves: ['negocios.editar'] },
  { metodo: 'get', caminho: '/api/dashboard', chaves: ['dashboard.ver'] },
  { metodo: 'post', caminho: `/api/negocios/${X}/itens`, chaves: ['negocios.editar'] },
  { metodo: 'patch', caminho: `/api/negocio-itens/${X}`, chaves: ['negocios.editar'] },
  { metodo: 'delete', caminho: `/api/negocio-itens/${X}`, chaves: ['negocios.editar'] },
  { metodo: 'post', caminho: `/api/negocios/${X}/usar-soma`, chaves: ['negocios.editar'] },
  { metodo: 'post', caminho: `/api/negocios/${X}/atividades`, chaves: ['negocios.editar'] },
  { metodo: 'patch', caminho: `/api/negocio-atividades/${X}`, chaves: ['negocios.editar'] },
  { metodo: 'delete', caminho: `/api/negocio-atividades/${X}`, chaves: ['negocios.editar'] },
  { metodo: 'put', caminho: `/api/negocios/${X}/campos/${Y}`, chaves: ['negocios.editar'] },
  { metodo: 'post', caminho: '/api/produtos', chaves: ['produtos.gerenciar'] },
  { metodo: 'patch', caminho: `/api/produtos/${X}`, chaves: ['produtos.gerenciar'] },
  { metodo: 'delete', caminho: `/api/produtos/${X}`, chaves: ['produtos.gerenciar'] },
  { metodo: 'post', caminho: `/api/funis/${X}/campos`, chaves: ['funis.gerenciar'] },
  { metodo: 'put', caminho: `/api/funis/${X}/campos/ordem`, chaves: ['funis.gerenciar'] },
  { metodo: 'patch', caminho: `/api/funil-campos/${X}`, chaves: ['funis.gerenciar'] },
  { metodo: 'delete', caminho: `/api/funil-campos/${X}`, chaves: ['funis.gerenciar'] },
  { metodo: 'post', caminho: `/api/leads/${X}/conversas`, chaves: ['conversas.iniciar'] },
  { metodo: 'post', caminho: `/api/conversas/${X}/mensagens`, chaves: ['mensagens.enviar'] },
  { metodo: 'post', caminho: `/api/conversas/${X}/midia`, chaves: ['mensagens.enviar'] },
  { metodo: 'post', caminho: `/api/mensagens/${X}/reenviar`, chaves: ['mensagens.enviar'] },
  { metodo: 'post', caminho: `/api/mensagens/${X}/reacao`, chaves: ['mensagens.enviar'] },
  { metodo: 'post', caminho: `/api/conversas/${X}/agendadas`, chaves: ['mensagens.enviar'] },
  { metodo: 'patch', caminho: `/api/agendadas/${X}`, chaves: ['mensagens.enviar'] },
  { metodo: 'delete', caminho: `/api/agendadas/${X}`, chaves: ['mensagens.enviar'] },
  { metodo: 'post', caminho: `/api/agendadas/${X}/enviar-agora`, chaves: ['mensagens.enviar'] },
  { metodo: 'post', caminho: `/api/conversas/${X}/assumir`, chaves: ['mensagens.ver'] },
  { metodo: 'post', caminho: `/api/conversas/${X}/lida`, chaves: ['mensagens.ver'] },
  { metodo: 'post', caminho: `/api/conversas/${X}/transferir`, chaves: ['mensagens.ver'] },
  { metodo: 'post', caminho: '/api/automacoes', chaves: ['automacoes.editar'] },
  { metodo: 'post', caminho: '/api/automacoes/midia', chaves: ['automacoes.editar'] },
  { metodo: 'patch', caminho: `/api/automacoes/${X}`, chaves: ['automacoes.editar'] },
  { metodo: 'post', caminho: `/api/automacoes/${X}/publicar`, chaves: ['automacoes.editar'] },
  { metodo: 'post', caminho: `/api/automacoes/${X}/pausar`, chaves: ['automacoes.editar'] },
  { metodo: 'post', caminho: `/api/automacoes/${X}/ativar`, chaves: ['automacoes.editar'] },
  { metodo: 'post', caminho: `/api/automacoes/${X}/duplicar`, chaves: ['automacoes.editar'] },
  { metodo: 'delete', caminho: `/api/automacoes/${X}`, chaves: ['automacoes.editar'] },
  { metodo: 'put', caminho: '/api/horario-comercial', chaves: ['automacoes.editar'] },
  { metodo: 'post', caminho: `/api/leads/${X}/automacoes/${Y}/disparar`, chaves: ['mensagens.enviar'] },
  { metodo: 'get', caminho: '/api/cargos', chaves: [] },
  { metodo: 'post', caminho: '/api/cargos', chaves: [] },
  { metodo: 'patch', caminho: `/api/cargos/${X}`, chaves: [] },
  { metodo: 'delete', caminho: `/api/cargos/${X}`, chaves: [] },
  { metodo: 'post', caminho: `/api/cargos/${X}/duplicar`, chaves: [] },
  { metodo: 'patch', caminho: '/api/conta', chaves: [] },
  { metodo: 'get', caminho: '/api/membros', chaves: [] },
  { metodo: 'patch', caminho: `/api/membros/${X}`, chaves: [] },
  { metodo: 'post', caminho: '/api/convites', chaves: [] },
  { metodo: 'post', caminho: `/api/convites/${X}/reenviar`, chaves: [] },
];

describe('cargos e permissões', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  function chamar(u: Usuario, rota: Rota) {
    const req = amb.api(u)[rota.metodo](rota.caminho);
    return rota.metodo === 'get' ? req : req.send({});
  }

  /** Chaves do cargo no banco, na ordem do catálogo. */
  async function chavesDoCargo(cargoId: string) {
    const { data } = await amb.admin.from('cargo_permissoes').select('chave').eq('cargo_id', cargoId);
    const deles = new Set(data!.map((d) => d.chave));
    return CHAVES.filter((c) => deles.has(c));
  }

  async function definirChaves(contaId: string, cargoId: string, nome: string, chaves: readonly string[]) {
    const { error } = await amb.admin.rpc('salvar_cargo', {
      p_conta_id: contaId,
      p_cargo_id: cargoId,
      p_nome: nome,
      p_chaves: [...chaves],
    });
    if (error) throw error;
  }

  it('cada rota protegida: 403 sem a chave (com todas as outras); passa com qualquer uma das chaves; acesso total passa', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { conexao } = await amb.criarConexao(admin, funil.id);
    const semId = await amb.criarCargo(contaId, 'Sem', []);
    const comId = await amb.criarCargo(contaId, 'Com', []);
    const sem = await amb.criarMembro(contaId, semId, [conexao.id]);
    const com = await amb.criarMembro(contaId, comId, [conexao.id]);

    for (const rota of ROTAS) {
      const nome = `${rota.metodo.toUpperCase()} ${rota.caminho}`;
      await definirChaves(contaId, semId, 'Sem', CHAVES.filter((c) => !rota.chaves.includes(c)));
      const negado = await chamar(sem, rota);
      expect(negado.status, `${nome} sem a chave`).toBe(403);
      expect(negado.body.erro.codigo, nome).toBe('proibido');

      for (const chave of rota.chaves) {
        await definirChaves(contaId, comId, 'Com', [chave]);
        expect((await chamar(com, rota)).status, `${nome} com ${chave}`).not.toBe(403);
      }
      expect((await chamar(admin, rota)).status, `${nome} com acesso total`).not.toBe(403);
    }
  });

  it('catálogo do código = check do banco: toda chave grava pelo salvar_cargo; chave inventada → chave_invalida', async () => {
    const { contaId } = await amb.criarConta();
    for (const chave of CHAVES) {
      const { error } = await amb.admin.rpc('salvar_cargo', {
        p_conta_id: contaId,
        p_cargo_id: null as unknown as string,
        p_nome: `Só ${chave}`,
        p_chaves: [chave],
      });
      expect(error, chave).toBeNull();
    }
    const { error } = await amb.admin.rpc('salvar_cargo', {
      p_conta_id: contaId,
      p_cargo_id: null as unknown as string,
      p_nome: 'Inventada',
      p_chaves: ['mensagens.apagar'],
    });
    expect(error).toMatchObject({ code: '22023', message: 'chave_invalida' });
  });

  it('GET /api/eu: cargo e permissões na ordem do catálogo; troca de cargo vale na próxima requisição', async () => {
    const { contaId } = await amb.criarConta();
    const u = await amb.criarMembro(contaId, 'Atendente');
    const atendenteId = await amb.cargoId(contaId, 'Atendente');
    const eu = await amb.api(u).get('/api/eu');
    expect(eu.status).toBe(200);
    expect(eu.body).toEqual({
      usuarioId: u.id,
      contaId,
      nome: 'Membro Teste',
      cargo: { id: atendenteId, nome: 'Atendente', acessoTotal: false },
      permissoes: ['mensagens.ver', 'mensagens.enviar', 'funil.ver', 'funil.mover', 'negocios.editar', 'leads.ver', 'leads.editar'],
      alcance: { leads: 'todos', funilIds: null },
    });

    const vazio = await amb.criarCargo(contaId, 'Nenhuma tela', []);
    await amb.admin.from('membros').update({ cargo_id: vazio }).eq('usuario_id', u.id);
    const depois = await amb.api(u).get('/api/eu');
    expect(depois.body.cargo).toEqual({ id: vazio, nome: 'Nenhuma tela', acessoTotal: false });
    expect(depois.body.permissoes).toEqual([]);
  });

  it('GET /api/cargos: Administrador primeiro, chaves e contagem de membros; só da própria conta', async () => {
    const { admin, contaId } = await amb.criarConta();
    await amb.criarMembro(contaId, 'Atendente');
    await amb.criarMembro(contaId, 'Atendente');
    await amb.criarConta();

    const r = await amb.api(admin).get('/api/cargos');
    expect(r.status).toBe(200);
    expect(r.body.map((c: { nome: string }) => c.nome)).toEqual(['Administrador', 'Atendente', 'Supervisor']);
    const [adm, atendente, supervisor] = r.body;
    expect(adm).toMatchObject({ sistema: true, acessoTotal: true, membros: 1, chaves: [...CHAVES] });
    expect(atendente).toMatchObject({
      id: await amb.cargoId(contaId, 'Atendente'),
      sistema: false,
      acessoTotal: false,
      membros: 2,
      chaves: ['mensagens.ver', 'mensagens.enviar', 'funil.ver', 'funil.mover', 'negocios.editar', 'leads.ver', 'leads.editar'],
    });
    expect(supervisor).toMatchObject({
      membros: 0,
      chaves: await chavesDoCargo(await amb.cargoId(contaId, 'Supervisor')),
    });
    expect(typeof adm.criadoEm).toBe('string');
    expect(typeof adm.atualizadoEm).toBe('string');
  });

  it('POST /api/cargos: cria; valida chaves, pré-requisito, nome repetido e tamanho', async () => {
    const { admin } = await amb.criarConta();
    const r = await amb
      .api(admin)
      .post('/api/cargos')
      .send({ nome: '  Financeiro ', chaves: ['leads.ver', 'funil.ver', 'leads.ver'] });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({
      id: expect.any(String),
      nome: 'Financeiro',
      sistema: false,
      acessoTotal: false,
      chaves: ['funil.ver', 'leads.ver'],
      membros: 0,
    });

    const desconhecida = await amb.api(admin).post('/api/cargos').send({ nome: 'X', chaves: ['leads.apagar'] });
    expect([desconhecida.status, desconhecida.body.erro.codigo]).toEqual([422, 'chave_invalida']);
    const semVer = await amb.api(admin).post('/api/cargos').send({ nome: 'X', chaves: ['leads.excluir'] });
    expect([semVer.status, semVer.body.erro.codigo]).toEqual([422, 'chave_sem_ver']);
    const repetido = await amb.api(admin).post('/api/cargos').send({ nome: 'FINANCEIRO', chaves: [] });
    expect(repetido.status).toBe(409);
    expect(repetido.body.erro.mensagem).toBe('Já existe um cargo com esse nome.');
    const longo = await amb.api(admin).post('/api/cargos').send({ nome: 'x'.repeat(61), chaves: [] });
    expect(longo.status).toBe(422);
    const sistema = await amb.api(admin).post('/api/cargos').send({ nome: 'Administrador', chaves: [] });
    expect(sistema.status).toBe(409);
  });

  it('PATCH /api/cargos/:id: nome e chaves; só nome mantém as chaves; Administrador → 409; outra conta → 404', async () => {
    const { admin, contaId } = await amb.criarConta();
    const atendenteId = await amb.cargoId(contaId, 'Atendente');
    const antes = (await amb.admin.from('cargos').select('atualizado_em').eq('id', atendenteId).single()).data!;

    const r = await amb
      .api(admin)
      .patch(`/api/cargos/${atendenteId}`)
      .send({ nome: 'Atendente júnior', chaves: ['mensagens.ver'] });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ id: atendenteId, nome: 'Atendente júnior', chaves: ['mensagens.ver'] });
    expect(r.body.atualizadoEm).not.toBe(antes.atualizado_em);

    const soNome = await amb.api(admin).patch(`/api/cargos/${atendenteId}`).send({ nome: 'Atendente' });
    expect(soNome.body).toMatchObject({ nome: 'Atendente', chaves: ['mensagens.ver'] });
    const semVer = await amb.api(admin).patch(`/api/cargos/${atendenteId}`).send({ chaves: ['mensagens.enviar'] });
    expect([semVer.status, semVer.body.erro.codigo]).toEqual([422, 'chave_sem_ver']);

    const adm = await amb.api(admin).patch(`/api/cargos/${await amb.cargoId(contaId, 'Administrador')}`).send({ nome: 'Chefe' });
    expect([adm.status, adm.body.erro.codigo]).toEqual([409, 'cargo_sistema']);

    const outra = await amb.criarConta();
    const alheio = await amb.api(admin).patch(`/api/cargos/${await amb.cargoId(outra.contaId, 'Atendente')}`).send({ nome: 'Y' });
    expect(alheio.status).toBe(404);
  });

  it('POST /api/cargos/:id/duplicar: "<nome> (cópia)" único, mesmas chaves; Administrador → 409', async () => {
    const { admin, contaId } = await amb.criarConta();
    const atendenteId = await amb.cargoId(contaId, 'Atendente');
    const c1 = await amb.api(admin).post(`/api/cargos/${atendenteId}/duplicar`);
    expect(c1.status).toBe(201);
    expect(c1.body).toMatchObject({
      nome: 'Atendente (cópia)',
      sistema: false,
      membros: 0,
      chaves: ['mensagens.ver', 'mensagens.enviar', 'funil.ver', 'funil.mover', 'negocios.editar', 'leads.ver', 'leads.editar'],
    });
    const c2 = await amb.api(admin).post(`/api/cargos/${atendenteId}/duplicar`);
    expect(c2.body.nome).toBe('Atendente (cópia 2)');
    const c3 = await amb.api(admin).post(`/api/cargos/${c1.body.id}/duplicar`);
    expect(c3.body.nome).toBe('Atendente (cópia) (cópia)');

    const adm = await amb.api(admin).post(`/api/cargos/${await amb.cargoId(contaId, 'Administrador')}/duplicar`);
    expect([adm.status, adm.body.erro.codigo]).toEqual([409, 'cargo_sistema']);
    expect((await amb.api(admin).post(`/api/cargos/${randomUUID()}/duplicar`)).status).toBe(404);
  });

  it('DELETE /api/cargos/:id: sem membros apaga; com membros exige substituto válido e move', async () => {
    const { admin, contaId } = await amb.criarConta();
    const vazio = await amb.criarCargo(contaId, 'Vazio', []);
    const r = await amb.api(admin).delete(`/api/cargos/${vazio}`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ membrosMovidos: 0 });
    expect((await amb.admin.from('cargos').select('id').eq('id', vazio)).data).toEqual([]);

    const atendenteId = await amb.cargoId(contaId, 'Atendente');
    const supervisorId = await amb.cargoId(contaId, 'Supervisor');
    const m1 = await amb.criarMembro(contaId, 'Atendente');
    const m2 = await amb.criarMembro(contaId, 'Atendente');

    const semSubst = await amb.api(admin).delete(`/api/cargos/${atendenteId}`);
    expect([semSubst.status, semSubst.body.erro.codigo]).toEqual([409, 'cargo_com_membros']);
    const proprio = await amb.api(admin).delete(`/api/cargos/${atendenteId}`).send({ substitutoId: atendenteId });
    expect([proprio.status, proprio.body.erro.codigo]).toEqual([422, 'substituto_invalido']);
    const outra = await amb.criarConta();
    const deFora = await amb
      .api(admin)
      .delete(`/api/cargos/${atendenteId}`)
      .send({ substitutoId: await amb.cargoId(outra.contaId, 'Supervisor') });
    expect([deFora.status, deFora.body.erro.codigo]).toEqual([422, 'substituto_invalido']);

    const ok = await amb.api(admin).delete(`/api/cargos/${atendenteId}`).send({ substitutoId: supervisorId });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ membrosMovidos: 2 });
    const { data: membros } = await amb.admin.from('membros').select('cargo_id').in('usuario_id', [m1.id, m2.id]);
    expect(membros!.map((m) => m.cargo_id)).toEqual([supervisorId, supervisorId]);

    const adm = await amb.api(admin).delete(`/api/cargos/${await amb.cargoId(contaId, 'Administrador')}`);
    expect([adm.status, adm.body.erro.codigo]).toEqual([409, 'cargo_sistema']);
    expect((await amb.api(admin).delete(`/api/cargos/${randomUUID()}`)).status).toBe(404);
    expect((await amb.api(admin).delete(`/api/cargos/${await amb.cargoId(outra.contaId, 'Atendente')}`)).status).toBe(404);
  });

  it('PATCH /api/membros/:usuarioId: troca o cargo; não tira o último Administrador', async () => {
    const { admin, contaId } = await amb.criarConta();
    const atendente = await amb.criarMembro(contaId, 'Atendente');
    const supervisorId = await amb.cargoId(contaId, 'Supervisor');
    const administradorId = await amb.cargoId(contaId, 'Administrador');

    const r = await amb.api(admin).patch(`/api/membros/${atendente.id}`).send({ cargoId: supervisorId });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ usuarioId: atendente.id, cargo: { id: supervisorId, nome: 'Supervisor', acessoTotal: false } });
    expect((await amb.api(atendente).get('/api/eu')).body.permissoes).toEqual(await chavesDoCargo(supervisorId));

    // Último Administrador não sai do cargo.
    const ultimo = await amb.api(admin).patch(`/api/membros/${admin.id}`).send({ cargoId: supervisorId });
    expect(ultimo.status).toBe(409);
    expect(ultimo.body.erro).toEqual({
      codigo: 'conta_sem_administrador',
      mensagem: 'A conta precisa de ao menos um usuário no cargo Administrador.',
    });

    // Com outro Administrador, pode.
    expect((await amb.api(admin).patch(`/api/membros/${atendente.id}`).send({ cargoId: administradorId })).status).toBe(200);
    expect((await amb.api(admin).patch(`/api/membros/${admin.id}`).send({ cargoId: supervisorId })).status).toBe(200);
    // Agora sem acesso total: não gerencia mais usuários.
    expect((await amb.api(admin).get('/api/membros')).status).toBe(403);

    const outra = await amb.criarConta();
    const cargoAlheio = await amb.api(atendente).patch(`/api/membros/${admin.id}`).send({ cargoId: await amb.cargoId(outra.contaId, 'Atendente') });
    expect([cargoAlheio.status, cargoAlheio.body.erro.codigo]).toEqual([422, 'cargo_invalido']);
    const membroAlheio = await amb.api(atendente).patch(`/api/membros/${outra.admin.id}`).send({ cargoId: supervisorId });
    expect(membroAlheio.status).toBe(404);
  });

  it('PATCH /api/conexoes/:id: trocar URL ou instância exige o token de novo (o guardado não vai para outro destino)', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const { conexao } = await amb.criarConexao(admin, funil.id);
    const gestor = await amb.criarMembro(contaId, await amb.criarCargo(contaId, 'Gestor', ['conexoes.gerenciar']));
    const chamadas = amb.fake.dados.length;

    for (const corpo of [{ evolutionUrl: 'https://outra.example.test' }, { instancia: 'outra-instancia' }]) {
      const r = await amb.api(gestor).patch(`/api/conexoes/${conexao.id}`).send(corpo);
      expect(r.status).toBe(422);
      expect(r.body.erro).toEqual({ codigo: 'token_obrigatorio', mensagem: 'Informe o token para trocar a URL ou a instância.' });
    }
    expect(amb.fake.dados).toHaveLength(chamadas);

    const ok = await amb
      .api(gestor)
      .patch(`/api/conexoes/${conexao.id}`)
      .send({ evolutionUrl: 'https://outra.example.test', token: 'token-de-teste-novo' });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ evolution_url: 'https://outra.example.test', token_final4: 'novo' });
    expect(amb.fake.dados.at(-1)).toEqual({
      evolutionUrl: 'https://outra.example.test',
      instancia: expect.any(String),
      token: 'token-de-teste-novo',
    });
    // Só o nome: não precisa de token.
    expect((await amb.api(gestor).patch(`/api/conexoes/${conexao.id}`).send({ nome: 'Outro nome' })).status).toBe(200);
  });

  describe('DELETE /api/leads/:id', () => {
    async function leadComMidia(a: Ambiente) {
      const { admin, contaId, funil } = await a.criarConta();
      const { webhook, conexao } = await a.criarConexao(admin, funil.id);
      await a.webhook(webhook, mensagemTexto('5511987654321', 'oi'));
      const { data: conversa } = await a.admin.from('conversas').select('id, lead_id').eq('conta_id', contaId).single();
      const midia = `${contaId}/${conversa!.id}/${randomUUID()}.txt`;
      const foto = `${contaId}/${conversa!.lead_id}.jpg`;
      expect((await a.admin.storage.from('midias').upload(midia, Buffer.from('x'), { contentType: 'text/plain' })).error).toBeNull();
      expect((await a.admin.storage.from('fotos-leads').upload(foto, Buffer.from('x'), { contentType: 'image/jpeg' })).error).toBeNull();
      await a.admin.from('leads').update({ foto_path: foto }).eq('id', conversa!.lead_id);
      return { admin, contaId, funil, conexao, conversa: conversa!, midia, foto };
    }

    async function existe(a: Ambiente, bucket: string, caminho: string) {
      const { data } = await a.admin.storage.from(bucket).exists(caminho);
      return data;
    }

    it('apaga lead, conversas e mensagens e limpa o Storage; 403 sem a chave; 404 lead invisível', async () => {
      const { contaId, conexao, conversa, midia, foto } = await leadComMidia(amb);
      const rota = `/api/leads/${conversa.lead_id}`;

      // Atendente vê o lead, mas não tem leads.excluir.
      const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
      expect((await amb.api(atendente).delete(rota)).status).toBe(403);

      // Tem a chave, mas não vê o lead (sem o número).
      const excluidor = await amb.criarCargo(contaId, 'Excluidor', ['leads.ver', 'leads.excluir']);
      const semNumero = await amb.criarMembro(contaId, excluidor);
      expect((await amb.api(semNumero).delete(rota)).status).toBe(404);

      const comNumero = await amb.criarMembro(contaId, excluidor, [conexao.id]);
      const r = await amb.api(comNumero).delete(rota);
      expect(r.status).toBe(204);
      expect((await amb.admin.from('leads').select('id').eq('id', conversa.lead_id)).data).toEqual([]);
      expect((await amb.admin.from('conversas').select('id').eq('id', conversa.id)).data).toEqual([]);
      expect((await amb.admin.from('mensagens').select('id').eq('conversa_id', conversa.id)).data).toEqual([]);
      expect(await existe(amb, 'midias', midia)).toBe(false);
      expect(await existe(amb, 'fotos-leads', foto)).toBe(false);

      expect((await amb.api(comNumero).delete(rota)).status).toBe(404);
    });

    it('só exclui quem vê todas as conversas do lead: GET /exclusao avisa e DELETE recusa 403', async () => {
      const { admin, contaId, funil, conexao, conversa } = await leadComMidia(amb);
      // Segunda conversa do mesmo lead, por outro número, com responsável: o excluidor não a vê.
      const { conexao: segunda, webhook: webhook2 } = await amb.criarConexao(admin, funil.id);
      await amb.webhook(webhook2, mensagemTexto('5511987654321', 'oi pelo segundo'));
      const dono = await amb.criarMembro(contaId, 'Atendente', [segunda.id]);
      await amb.admin.from('conversas').update({ responsavel_id: dono.id }).eq('conexao_id', segunda.id);

      const excluidor = await amb.criarMembro(
        contaId,
        await amb.criarCargo(contaId, 'Excluidor', ['mensagens.ver', 'leads.ver', 'leads.excluir']),
        [conexao.id],
      );
      await amb.admin.from('usuario_conexoes').delete().eq('usuario_id', excluidor.id).eq('conexao_id', segunda.id);
      const rota = `/api/leads/${conversa.lead_id}`;

      const av = await amb.api(excluidor).get(`${rota}/exclusao`);
      expect(av.status).toBe(200);
      // Não revela quantas conversas existem (nem quantas estão ocultas).
      expect(av.body).toEqual({ podeExcluir: false, motivo: 'Este lead tem conversas que você não vê.', conversas: null });
      const negado = await amb.api(excluidor).delete(rota);
      expect(negado.status).toBe(403);
      expect(negado.body.erro).toEqual({
        codigo: 'lead_com_conversas_ocultas',
        mensagem: 'Este lead tem conversas que você não vê.',
      });
      expect((await amb.admin.from('leads').select('id').eq('id', conversa.lead_id)).data).toHaveLength(1);

      // Sem a chave → 403; lead invisível → 404.
      const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
      expect((await amb.api(atendente).get(`${rota}/exclusao`)).status).toBe(403);
      const semNumero = await amb.criarMembro(contaId, await amb.cargoId(contaId, 'Excluidor'));
      expect((await amb.api(semNumero).get(`${rota}/exclusao`)).status).toBe(404);

      // Com ver_todas e os dois números, vê tudo e pode.
      const tudo = await amb.criarMembro(
        contaId,
        await amb.criarCargo(contaId, 'Excluidor total', ['mensagens.ver', 'conversas.ver_todas', 'leads.ver', 'leads.excluir']),
        [conexao.id, segunda.id],
      );
      expect((await amb.api(tudo).get(`${rota}/exclusao`)).body).toEqual({ podeExcluir: true, motivo: null, conversas: 2 });
      // Acesso total sempre pode.
      expect((await amb.api(admin).get(`${rota}/exclusao`)).body).toEqual({ podeExcluir: true, motivo: null, conversas: 2 });
      expect((await amb.api(tudo).delete(rota)).status).toBe(204);
      expect((await amb.admin.from('conversas').select('id').eq('lead_id', conversa.lead_id)).data).toEqual([]);
    });

    it('conversa nova entre a avaliação e a exclusão → 409 lead_conversas_mudaram, nada apagado', async () => {
      const real = criarSupabaseAdmin(inject('supabaseUrl'), inject('supabaseServiceKey'));
      let antes: (() => Promise<void>) | null = null;
      const supabase = new Proxy(real, {
        get(alvo, p) {
          if (p === 'rpc') {
            return async (nome: string, args: never) => {
              if (nome === 'excluir_lead' && antes) await antes();
              return alvo.rpc(nome as never, args);
            };
          }
          const v = Reflect.get(alvo, p, alvo);
          return typeof v === 'function' ? v.bind(alvo) : v;
        },
      });
      const outro = new Ambiente({ supabase });
      try {
        const { admin, contaId, funil, conversa } = await leadComMidia(outro);
        const { conexao: segunda } = await outro.criarConexao(admin, funil.id);
        let chamadas = 0;
        antes = async () => {
          chamadas++;
          const { error } = await real.rpc('iniciar_conversa', {
            p_conta_id: contaId,
            p_lead_id: conversa.lead_id,
            p_conexao_id: segunda.id,
            p_usuario_id: admin.id,
          });
          if (error) throw error;
        };
        const r = await outro.api(admin).delete(`/api/leads/${conversa.lead_id}`);
        expect(r.status).toBe(409);
        expect(r.body.erro).toEqual({
          codigo: 'lead_conversas_mudaram',
          mensagem: 'O lead recebeu uma conversa nova. Confira e tente de novo.',
        });
        expect(chamadas).toBe(1);
        expect((await outro.admin.from('conversas').select('id').eq('lead_id', conversa.lead_id)).data).toHaveLength(2);
      } finally {
        await outro.limpar();
      }
    });

    it('deadlock (40P01) no excluir_lead: repete até 3 vezes; na terceira falha, erro 500', async () => {
      const real = criarSupabaseAdmin(inject('supabaseUrl'), inject('supabaseServiceKey'));
      let falhasRestantes = 0;
      let chamadas = 0;
      const supabase = new Proxy(real, {
        get(alvo, p) {
          if (p === 'rpc') {
            return (nome: string, args: never) => {
              if (nome === 'excluir_lead') {
                chamadas++;
                if (falhasRestantes > 0) {
                  falhasRestantes--;
                  return Promise.resolve({ data: null, error: { code: '40P01', message: 'deadlock detected' } });
                }
              }
              return alvo.rpc(nome as never, args);
            };
          }
          const v = Reflect.get(alvo, p, alvo);
          return typeof v === 'function' ? v.bind(alvo) : v;
        },
      });
      const outro = new Ambiente({ supabase });
      try {
        const { admin, contaId, conversa } = await leadComMidia(outro);
        falhasRestantes = 2;
        const r = await outro.api(admin).delete(`/api/leads/${conversa.lead_id}`);
        expect(r.status).toBe(204);
        expect(chamadas).toBe(3);
        expect((await outro.admin.from('leads').select('id').eq('id', conversa.lead_id)).data).toEqual([]);

        // Três deadlocks seguidos: desiste com 500 e o lead continua lá.
        await outro.webhook((await outro.criarConexao(admin, (await outro.admin.from('funis').select('id').eq('conta_id', contaId).single()).data!.id)).webhook, mensagemTexto('5511900001111', 'oi'));
        const { data: lead2 } = await outro.admin.from('leads').select('id').eq('conta_id', contaId).single();
        falhasRestantes = 3;
        chamadas = 0;
        const r2 = await outro.api(admin).delete(`/api/leads/${lead2!.id}`);
        expect(r2.status).toBe(500);
        expect(chamadas).toBe(3);
        expect((await outro.admin.from('leads').select('id').eq('id', lead2!.id)).data).toHaveLength(1);
      } finally {
        await outro.limpar();
      }
    });

    it('falha ao limpar o Storage não falha a resposta: vai para o log', async () => {
      const avisos: string[] = [];
      const log: Logger = { info: () => {}, error: () => {}, warn: (m) => avisos.push(m) };
      const real = criarSupabaseAdmin(inject('supabaseUrl'), inject('supabaseServiceKey'));
      const falha = { data: null, error: { message: 'storage fora do ar' } };
      const storageQuebrado = { from: () => ({ list: async () => falha, remove: async () => falha }) };
      const supabase = new Proxy(real, {
        get(alvo, p) {
          if (p === 'storage') return storageQuebrado;
          const v = Reflect.get(alvo, p, alvo);
          return typeof v === 'function' ? v.bind(alvo) : v;
        },
      });
      const outro = new Ambiente({ supabase, log });
      try {
        const { admin, conversa, midia, foto } = await leadComMidia(outro);
        const r = await outro.api(admin).delete(`/api/leads/${conversa.lead_id}`);
        expect(r.status).toBe(204);
        expect((await outro.admin.from('leads').select('id').eq('id', conversa.lead_id)).data).toEqual([]);
        expect(avisos).toContain('falha ao limpar o Storage do lead excluído');
        // Os arquivos ficaram (a limpeza falhou); a limpeza do ambiente não os acha mais pelo banco.
        await outro.admin.storage.from('midias').remove([midia]);
        await outro.admin.storage.from('fotos-leads').remove([foto]);
      } finally {
        await outro.limpar();
      }
    });
  });
});
