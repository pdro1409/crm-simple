import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Ambiente } from './ambiente.js';

describe('funis: grupos, ordem, descrição, duplicar e cor das etapas', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  it('funil novo vai para o fim e PUT /funis/ordem reordena só com os funis da conta', async () => {
    const { admin, funil } = await amb.criarConta();
    const outraConta = await amb.criarConta();
    const b = await amb.api(admin).post('/api/funis').send({ nome: 'B' });
    const c = await amb.api(admin).post('/api/funis').send({ nome: 'C' });
    expect(b.body.posicao).toBe(2);
    expect(c.body.posicao).toBe(3);
    expect(b.body.etapas.map((e: { cor: string }) => e.cor)).toEqual(['azul', 'violeta', 'verde', 'vermelho']);

    const r = await amb.api(admin).put('/api/funis/ordem').send({ funilIds: [c.body.id, funil.id, b.body.id] });
    expect(r.status).toBe(200);
    expect(r.body.map((f: { id: string }) => f.id)).toEqual([c.body.id, funil.id, b.body.id]);

    const incompleta = await amb.api(admin).put('/api/funis/ordem').send({ funilIds: [c.body.id, funil.id] });
    expect(incompleta.status).toBe(422);
    const alheia = await amb
      .api(admin)
      .put('/api/funis/ordem')
      .send({ funilIds: [c.body.id, funil.id, outraConta.funil.id] });
    expect(alheia.status).toBe(422);
  });

  it('PATCH /funis/:id: nome, descrição (null limpa) e grupo da conta', async () => {
    const { admin, funil } = await amb.criarConta();
    const outraConta = await amb.criarConta();
    const grupoAlheio = await amb.api(outraConta.admin).post('/api/funil-grupos').send({ nome: 'Alheio' });
    const grupo = await amb.api(admin).post('/api/funil-grupos').send({ nome: 'Vendas' });
    expect(grupo.status).toBe(201);

    const r = await amb
      .api(admin)
      .patch(`/api/funis/${funil.id}`)
      .send({ nome: 'Comercial', descricao: '  Leads do site  ', grupoId: grupo.body.id });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ nome: 'Comercial', descricao: 'Leads do site', grupo_id: grupo.body.id });

    const limpa = await amb.api(admin).patch(`/api/funis/${funil.id}`).send({ descricao: null, grupoId: null });
    expect(limpa.body).toMatchObject({ nome: 'Comercial', descricao: null, grupo_id: null });
    expect((await amb.api(admin).patch(`/api/funis/${funil.id}`).send({ descricao: '' })).body.descricao).toBeNull();

    const alheio = await amb.api(admin).patch(`/api/funis/${funil.id}`).send({ grupoId: grupoAlheio.body.id });
    expect(alheio.status).toBe(422);
    expect(alheio.body.erro.codigo).toBe('grupo_invalido');
    expect((await amb.api(admin).patch(`/api/funis/${funil.id}`).send({ descricao: 'x'.repeat(201) })).status).toBe(422);
  });

  it('grupos: cria, renomeia, nome repetido 409, reordena e excluir deixa o funil sem grupo', async () => {
    const { admin, funil, contaId } = await amb.criarConta();
    const g1 = await amb.api(admin).post('/api/funil-grupos').send({ nome: 'Vendas' });
    const g2 = await amb.api(admin).post('/api/funil-grupos').send({ nome: 'Pós-venda' });
    expect([g1.body.posicao, g2.body.posicao]).toEqual([1, 2]);
    expect((await amb.api(admin).post('/api/funil-grupos').send({ nome: ' vendas ' })).status).toBe(409);
    const ren = await amb.api(admin).patch(`/api/funil-grupos/${g1.body.id}`).send({ nome: 'Comercial' });
    expect(ren.body.nome).toBe('Comercial');

    const ordem = await amb.api(admin).put('/api/funil-grupos/ordem').send({ grupoIds: [g2.body.id, g1.body.id] });
    expect(ordem.status).toBe(200);
    expect(ordem.body.map((g: { id: string }) => g.id)).toEqual([g2.body.id, g1.body.id]);
    expect((await amb.api(admin).put('/api/funil-grupos/ordem').send({ grupoIds: [g2.body.id] })).status).toBe(422);

    await amb.api(admin).patch(`/api/funis/${funil.id}`).send({ grupoId: g1.body.id });
    expect((await amb.api(admin).delete(`/api/funil-grupos/${g1.body.id}`)).status).toBe(204);
    const { data: f } = await amb.admin.from('funis').select('grupo_id, conta_id').eq('id', funil.id).single();
    expect(f).toEqual({ grupo_id: null, conta_id: contaId });
    expect((await amb.api(admin).delete(`/api/funil-grupos/${g1.body.id}`)).status).toBe(404);
  });

  it('grupo de outra conta: admin da conta B recebe 404 ao renomear e ao excluir', async () => {
    const { admin, contaId } = await amb.criarConta();
    const outraConta = await amb.criarConta();
    const grupo = await amb.api(admin).post('/api/funil-grupos').send({ nome: 'Vendas' });
    expect(grupo.status).toBe(201);

    const ren = await amb.api(outraConta.admin).patch(`/api/funil-grupos/${grupo.body.id}`).send({ nome: 'Invadido' });
    expect(ren.status).toBe(404);
    expect((await amb.api(outraConta.admin).delete(`/api/funil-grupos/${grupo.body.id}`)).status).toBe(404);

    const { data: g } = await amb.admin.from('funil_grupos').select('nome, conta_id').eq('id', grupo.body.id).single();
    expect(g).toEqual({ nome: 'Vendas', conta_id: contaId });
  });

  it('grupos e ordem exigem funis.gerenciar', async () => {
    const { contaId } = await amb.criarConta();
    const atendente = await amb.criarMembro(contaId, 'Atendente');
    expect((await amb.api(atendente).post('/api/funil-grupos').send({ nome: 'X' })).status).toBe(403);
    expect((await amb.api(atendente).put('/api/funis/ordem').send({ funilIds: [] })).status).toBe(403);
  });

  it('duplicar copia etapas (nome, tipo, cor, posição), grupo e descrição, sem leads', async () => {
    const { admin, funil } = await amb.criarConta();
    const grupo = await amb.api(admin).post('/api/funil-grupos').send({ nome: 'Vendas' });
    await amb.api(admin).patch(`/api/funis/${funil.id}`).send({ descricao: 'Desc', grupoId: grupo.body.id });
    await amb.api(admin).patch(`/api/etapas/${funil.etapas[1]!.id}`).send({ cor: 'rosa' });

    const r = await amb.api(admin).post(`/api/funis/${funil.id}/duplicar`).send({ nome: 'Cópia' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ nome: 'Cópia', descricao: 'Desc', grupo_id: grupo.body.id, posicao: 2 });
    expect(r.body.etapas.map((e: { nome: string; tipo: string; cor: string; posicao: number }) => [e.nome, e.tipo, e.cor, e.posicao])).toEqual([
      ['Novo', 'normal', 'azul', 1],
      ['Em atendimento', 'normal', 'rosa', 2],
      ['Ganho', 'ganho', 'verde', 3],
      ['Perdido', 'perdido', 'vermelho', 4],
    ]);
    expect((await amb.api(admin).post(`/api/funis/${funil.id}/duplicar`).send({ nome: '' })).status).toBe(422);
  });

  it('cor da etapa: padrão pela posição, escolhida no POST/PATCH, validada pela paleta, segue o tipo', async () => {
    const { admin, funil } = await amb.criarConta();
    const quinta = await amb.api(admin).post(`/api/funis/${funil.id}/etapas`).send({ nome: 'Quinta' });
    expect(quinta.body.cor).toBe('rosa'); // índice 4 na rotação
    const escolhida = await amb.api(admin).post(`/api/funis/${funil.id}/etapas`).send({ nome: 'Sexta', cor: 'celeste' });
    expect(escolhida.body.cor).toBe('celeste');
    expect((await amb.api(admin).post(`/api/funis/${funil.id}/etapas`).send({ nome: 'X', cor: 'cinza' })).status).toBe(422);

    const editada = await amb.api(admin).patch(`/api/etapas/${quinta.body.id}`).send({ cor: 'teal' });
    expect(editada.body.cor).toBe('teal');
    expect((await amb.api(admin).patch(`/api/etapas/${quinta.body.id}`).send({ cor: '#fff' })).status).toBe(422);

    const ganho = await amb.api(admin).patch(`/api/etapas/${quinta.body.id}`).send({ tipo: 'ganho' });
    expect(ganho.body).toMatchObject({ tipo: 'ganho', cor: 'verde' });
    const perdidoRoxo = await amb.api(admin).patch(`/api/etapas/${quinta.body.id}`).send({ tipo: 'perdido', cor: 'roxo' });
    expect(perdidoRoxo.body).toMatchObject({ tipo: 'perdido', cor: 'roxo' });
  });
});
