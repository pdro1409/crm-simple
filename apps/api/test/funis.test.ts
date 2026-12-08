import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Ambiente, mensagemTexto } from './ambiente.js';

describe('funis, etapas, tags e conexões', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  async function comLead() {
    const base = await amb.criarConta();
    const { webhook, conexao } = await amb.criarConexao(base.admin, base.funil.id);
    await amb.webhook(webhook, mensagemTexto('5511987654321', 'oi'));
    const { data: lead } = await amb.admin.from('leads').select('*').eq('conta_id', base.contaId).single();
    return { ...base, conexao, lead: lead! };
  }

  it('excluir etapa com leads sem moverPara → 409; com moverPara move e exclui', async () => {
    const { admin, funil, lead } = await comLead();
    const novo = funil.etapas[0]!;
    const emAtendimento = funil.etapas[1]!;
    await amb.api(admin).post(`/api/leads/${lead.id}/mover`).send({ etapaId: emAtendimento.id });

    const r = await amb.api(admin).delete(`/api/etapas/${emAtendimento.id}`);
    expect(r.status).toBe(409);
    expect(r.body.erro.codigo).toBe('etapa_com_leads');

    const ok = await amb.api(admin).delete(`/api/etapas/${emAtendimento.id}?moverPara=${novo.id}`);
    expect(ok.status).toBe(204);
    const { data: l } = await amb.admin.from('leads').select('etapa_id').eq('id', lead.id).single();
    expect(l!.etapa_id).toBe(novo.id);
    const { data: etapas } = await amb.admin.from('etapas').select('nome, posicao').eq('funil_id', funil.id).order('posicao');
    expect(etapas).toEqual([
      { nome: 'Novo', posicao: 1 },
      { nome: 'Ganho', posicao: 2 },
      { nome: 'Perdido', posicao: 3 },
    ]);
  });

  it('primeira etapa precisa ser normal; reordenação valida', async () => {
    const { admin, funil } = await amb.criarConta();
    const [novo, emAt, ganho, perdido] = funil.etapas as [typeof funil.etapas[0], typeof funil.etapas[0], typeof funil.etapas[0], typeof funil.etapas[0]];
    expect((await amb.api(admin).patch(`/api/etapas/${novo.id}`).send({ tipo: 'ganho' })).status).toBe(409);
    const ruim = await amb.api(admin).put(`/api/funis/${funil.id}/etapas/ordem`).send({ etapaIds: [ganho.id, novo.id, emAt.id, perdido.id] });
    expect(ruim.status).toBe(409);
    const incompleta = await amb.api(admin).put(`/api/funis/${funil.id}/etapas/ordem`).send({ etapaIds: [novo.id] });
    expect(incompleta.status).toBe(422);
    const boa = await amb.api(admin).put(`/api/funis/${funil.id}/etapas/ordem`).send({ etapaIds: [emAt.id, novo.id, perdido.id, ganho.id] });
    expect(boa.status).toBe(200);
    expect(boa.body.etapas.map((e: { id: string }) => e.id)).toEqual([emAt.id, novo.id, perdido.id, ganho.id]);

    const nova = await amb.api(admin).post(`/api/funis/${funil.id}/etapas`).send({ nome: 'Pós-venda', tipo: 'normal' });
    expect(nova.status).toBe(201);
    expect(nova.body.posicao).toBe(5);
  });

  it('funil de entrada de conexão ou com leads não é excluído (409); funil vazio é', async () => {
    const { admin, funil, conexao } = await comLead();
    expect((await amb.api(admin).delete(`/api/funis/${funil.id}`)).body.erro.codigo).toBe('funil_de_entrada');
    const outro = await amb.api(admin).post('/api/funis').send({ nome: 'Outro' });
    await amb.api(admin).patch(`/api/conexoes/${conexao.id}`).send({ funilEntradaId: outro.body.id });
    const comLeads = await amb.api(admin).delete(`/api/funis/${funil.id}`);
    expect(comLeads.status).toBe(409);
    expect(comLeads.body.erro.codigo).toBe('funil_com_leads');
    const vazio = await amb.api(admin).post('/api/funis').send({ nome: 'Vazio' });
    expect((await amb.api(admin).delete(`/api/funis/${vazio.body.id}`)).status).toBe(204);
  });

  it('conexão com conversas não é excluída (409); PATCH com token novo reconfigura o webhook', async () => {
    const { admin, conexao } = await comLead();
    expect((await amb.api(admin).delete(`/api/conexoes/${conexao.id}`)).status).toBe(409);
    const antes = amb.fake.webhookUrl;
    const r = await amb.api(admin).patch(`/api/conexoes/${conexao.id}`).send({ token: 'token-novo-9876' });
    expect(r.status).toBe(200);
    expect(r.body.token_final4).toBe('9876');
    expect(amb.fake.webhookUrl).not.toBe(antes);
    // O token antigo do webhook deixa de valer.
    const velho = new URL(antes!);
    expect((await amb.webhook(`${velho.pathname}${velho.search}`, mensagemTexto('5511987654321', 'x'))).status).toBe(401);
    expect((await amb.api(admin).get(`/api/conexoes/${conexao.id}/qr`)).body).toEqual({ conectado: true });
  });

  it('tags: membro cria e aplica; nome repetido reaproveita; só admin exclui', async () => {
    const { admin, contaId, conexao, lead } = await comLead();
    const atendente = await amb.criarMembro(contaId, 'atendente', [conexao.id]);
    const t = await amb.api(atendente).post('/api/tags').send({ nome: 'VIP', cor: 'roxo' });
    expect(t.status).toBe(201);
    expect((await amb.api(atendente).post('/api/tags').send({ nome: 'vip', cor: 'azul' })).status).toBe(409);
    const aplicada = await amb.api(atendente).post(`/api/leads/${lead.id}/tags`).send({ nome: ' Vip ', cor: 'azul' });
    expect(aplicada.status).toBe(201);
    expect(aplicada.body.id).toBe(t.body.id);
    expect((await amb.api(atendente).delete(`/api/tags/${t.body.id}`)).status).toBe(403);
    expect((await amb.api(atendente).delete(`/api/leads/${lead.id}/tags/${t.body.id}`)).status).toBe(204);
    expect((await amb.api(admin).delete(`/api/tags/${t.body.id}`)).status).toBe(204);
  });
});
