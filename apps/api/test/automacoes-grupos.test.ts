import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Ambiente, type Usuario } from './ambiente.js';

/** Grupos de automações e conflito de edição do rascunho (PR 2 de automações). */
describe('automações: grupos e conflito de edição', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  const grafoManual = (extra: { id: string; tipo: string; config: Record<string, unknown> }[] = []) => ({
    nos: [{ id: 'gatilho', tipo: 'gatilho', config: { tipo: 'manual' } }, ...extra].map((n) => ({ ...n, posicao: { x: 0, y: 0 } })),
    arestas: extra.length ? [{ id: 'a0', origem: 'gatilho', saida: 'padrao', destino: extra[0]!.id }] : [],
  });

  async function criarFluxo(admin: Usuario, corpo: Record<string, unknown> = {}) {
    const r = await amb.api(admin).post('/api/automacoes').send({ nome: 'Fluxo', gatilho: { tipo: 'manual' }, ...corpo });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body as { id: string; grupo_id: string | null; rascunho: { atualizado_em: string; atualizado_por: string | null } };
  }

  it('grupos: CRUD com automacoes.editar, nome único por conta, mover fluxo, duplicar mantém, apagar devolve a "Sem grupo"', async () => {
    const { admin, contaId } = await amb.criarConta();
    const atendente = await amb.criarMembro(contaId, 'Atendente');
    // Supervisor tem automacoes.ver, mas não automacoes.editar.
    const supervisor = await amb.criarMembro(contaId, 'Supervisor');
    const outra = await amb.criarConta();

    // Criar
    expect((await amb.api(atendente).post('/api/automacao-grupos').send({ nome: 'Vendas' })).status).toBe(403);
    expect((await amb.api(supervisor).post('/api/automacao-grupos').send({ nome: 'Vendas' })).status).toBe(403);
    expect((await amb.api(admin).post('/api/automacao-grupos').send({ nome: '   ' })).status).toBe(422);
    expect((await amb.api(admin).post('/api/automacao-grupos').send({ nome: 'x'.repeat(61) })).status).toBe(422);
    const g1 = await amb.api(admin).post('/api/automacao-grupos').send({ nome: ' Vendas ' });
    expect(g1.status).toBe(201);
    expect(g1.body).toMatchObject({ nome: 'Vendas', conta_id: contaId });
    const dup = await amb.api(admin).post('/api/automacao-grupos').send({ nome: 'vendas' });
    expect(dup.status).toBe(409);
    expect(dup.body.erro).toEqual({ codigo: 'grupo_duplicado', mensagem: 'Já existe um grupo com esse nome.' });
    expect((await amb.api(outra.admin).post('/api/automacao-grupos').send({ nome: 'Vendas' })).status).toBe(201);
    const g2 = await amb.api(admin).post('/api/automacao-grupos').send({ nome: 'Pós-venda' });
    expect(g2.status).toBe(201);
    const gOutra = (await amb.api(outra.admin).post('/api/automacao-grupos').send({ nome: 'Outra' })).body as { id: string };

    // Renomear
    expect((await amb.api(atendente).patch(`/api/automacao-grupos/${g1.body.id}`).send({ nome: 'X' })).status).toBe(403);
    expect((await amb.api(outra.admin).patch(`/api/automacao-grupos/${g1.body.id}`).send({ nome: 'X' })).status).toBe(404);
    const repetido = await amb.api(admin).patch(`/api/automacao-grupos/${g2.body.id}`).send({ nome: 'VENDAS' });
    expect(repetido.status).toBe(409);
    expect(repetido.body.erro.codigo).toBe('grupo_duplicado');
    const ren = await amb.api(admin).patch(`/api/automacao-grupos/${g1.body.id}`).send({ nome: 'Comercial' });
    expect(ren.status).toBe(200);
    expect(ren.body).toMatchObject({ id: g1.body.id, nome: 'Comercial' });

    // Leitura pela RLS: membros da conta veem os grupos da conta.
    const { data: vistosAtendente } = await amb.clienteDe(atendente).from('automacao_grupos').select('nome').order('nome');
    expect(vistosAtendente).toEqual([{ nome: 'Comercial' }, { nome: 'Pós-venda' }]);

    // Criar fluxo num grupo; grupo de outra conta → 422.
    const outroGrupo = await amb.api(admin).post('/api/automacoes').send({ nome: 'F', gatilho: { tipo: 'manual' }, grupoId: gOutra.id });
    expect(outroGrupo.status).toBe(422);
    expect(outroGrupo.body.erro.codigo).toBe('grupo_invalido');
    const f = await criarFluxo(admin, { grupoId: g1.body.id });
    expect(f.grupo_id).toBe(g1.body.id);
    const semGrupo = await criarFluxo(admin);
    expect(semGrupo.grupo_id).toBeNull();

    // Mover entre grupos e para "Sem grupo".
    const mov = await amb.api(admin).patch(`/api/automacoes/${f.id}`).send({ grupoId: g2.body.id });
    expect(mov.status).toBe(200);
    expect(mov.body.grupo_id).toBe(g2.body.id);
    expect(mov.body.rascunho.atualizado_em).toBe(f.rascunho.atualizado_em); // mover não mexe no rascunho
    const movOutra = await amb.api(admin).patch(`/api/automacoes/${f.id}`).send({ grupoId: gOutra.id });
    expect(movOutra.status).toBe(422);
    expect(movOutra.body.erro.codigo).toBe('grupo_invalido');
    expect((await amb.api(atendente).patch(`/api/automacoes/${f.id}`).send({ grupoId: null })).status).toBe(403);
    expect((await amb.api(admin).patch(`/api/automacoes/${f.id}`).send({ grupoId: 'nao-e-uuid' })).status).toBe(422);
    expect((await amb.api(admin).patch(`/api/automacoes/${f.id}`).send({ grupoId: null })).body.grupo_id).toBeNull();
    expect((await amb.api(admin).patch(`/api/automacoes/${f.id}`).send({ grupoId: g2.body.id })).body.grupo_id).toBe(g2.body.id);

    // Duplicar mantém o grupo.
    const copia = await amb.api(admin).post(`/api/automacoes/${f.id}/duplicar`);
    expect(copia.status).toBe(201);
    const { data: linhaCopia } = await amb.admin.from('automacoes').select('grupo_id').eq('id', copia.body.id).single();
    expect(linhaCopia!.grupo_id).toBe(g2.body.id);

    // Apagar o grupo: os fluxos voltam para "Sem grupo" e continuam existindo.
    expect((await amb.api(atendente).delete(`/api/automacao-grupos/${g2.body.id}`)).status).toBe(403);
    expect((await amb.api(outra.admin).delete(`/api/automacao-grupos/${g2.body.id}`)).status).toBe(404);
    expect((await amb.api(admin).delete(`/api/automacao-grupos/${g2.body.id}`)).status).toBe(204);
    expect((await amb.api(admin).delete(`/api/automacao-grupos/${g2.body.id}`)).status).toBe(404);
    const { data: depois } = await amb.admin
      .from('automacoes')
      .select('id, grupo_id, excluido_em')
      .in('id', [f.id, copia.body.id])
      .order('criado_em');
    expect(depois).toEqual([
      { id: f.id, grupo_id: null, excluido_em: null },
      { id: copia.body.id, grupo_id: null, excluido_em: null },
    ]);
  });

  it('conflito: base antiga → 409 com quem alterou; forcar grava; sem base é compatível; sucesso devolve atualizadoEm', async () => {
    const { admin, contaId } = await amb.criarConta();
    // Segundo editor sem acesso total: cargo com automacoes.ver e automacoes.editar.
    const admin2 = await amb.criarMembro(contaId, await amb.criarCargo(contaId, 'Editor de fluxos', ['automacoes.ver', 'automacoes.editar']));
    const f = await criarFluxo(admin);
    const base0 = f.rascunho.atualizado_em;
    expect(f.rascunho.atualizado_por).toBe(admin.id);

    // Admin 1 salva com a base que carregou.
    const s1 = await amb.api(admin).patch(`/api/automacoes/${f.id}`).send({ reentrada: 'uma_vez', baseAtualizadoEm: base0 });
    expect(s1.status, JSON.stringify(s1.body)).toBe(200);
    const base1: string = s1.body.atualizadoEm;
    expect(base1).toBe(s1.body.rascunho.atualizado_em);
    expect(new Date(base1).getTime()).toBeGreaterThanOrEqual(new Date(base0).getTime());
    expect(base1).not.toBe(base0);

    // Admin 2 ainda está com a base antiga → 409, nada gravado (nem o nome).
    const c = await amb
      .api(admin2)
      .patch(`/api/automacoes/${f.id}`)
      .send({ reentrada: 'reiniciar', nome: 'Outro nome', baseAtualizadoEm: base0 });
    expect(c.status).toBe(409);
    expect(c.body).toEqual({
      erro: { codigo: 'rascunho_alterado', mensagem: 'Este fluxo foi alterado por outra pessoa depois que você o abriu.' },
      atualizadoEm: base1,
      atualizadoPor: { usuarioId: admin.id, nome: 'Admin Teste' },
    });
    const { data: nomeApos } = await amb.admin.from('automacoes').select('nome').eq('id', f.id).single();
    expect(nomeApos!.nome).toBe('Fluxo');
    const { data: rascApos } = await amb.admin.from('automacao_rascunhos').select('reentrada').eq('automacao_id', f.id).single();
    expect(rascApos!.reentrada).toBe('uma_vez');

    // Só o nome com base antiga também é recusado (a base vale para o pedido todo).
    expect((await amb.api(admin2).patch(`/api/automacoes/${f.id}`).send({ nome: 'X', baseAtualizadoEm: base0 })).status).toBe(409);

    // Forçar grava por cima.
    const forcado = await amb
      .api(admin2)
      .patch(`/api/automacoes/${f.id}`)
      .send({ reentrada: 'reiniciar', baseAtualizadoEm: base0, forcar: true });
    expect(forcado.status).toBe(200);
    expect(forcado.body.rascunho).toMatchObject({ reentrada: 'reiniciar', atualizado_por: admin2.id });
    const base2: string = forcado.body.atualizadoEm;

    // Sem base: comportamento antigo (salva sempre).
    const semBase = await amb.api(admin).patch(`/api/automacoes/${f.id}`).send({ reentrada: 'apos_terminar' });
    expect(semBase.status).toBe(200);
    expect(semBase.body.atualizadoEm).not.toBe(base2);

    // A base lida pelo front direto do Supabase (RLS) volta igual e é aceita.
    const { data: lido } = await amb.clienteDe(admin2).from('automacao_rascunhos').select('atualizado_em').eq('automacao_id', f.id).single();
    expect(lido!.atualizado_em).toBe(semBase.body.atualizadoEm);
    const comLido = await amb
      .api(admin2)
      .patch(`/api/automacoes/${f.id}`)
      .send({ grafo: grafoManual(), baseAtualizadoEm: lido!.atualizado_em });
    expect(comLido.status).toBe(200);

    // Conteúdo igual com a base certa: 200 e atualizadoEm não muda.
    const igual = await amb
      .api(admin2)
      .patch(`/api/automacoes/${f.id}`)
      .send({ grafo: grafoManual(), baseAtualizadoEm: comLido.body.atualizadoEm });
    expect(igual.status).toBe(200);
    expect(igual.body.atualizadoEm).toBe(comLido.body.atualizadoEm);

    // baseAtualizadoEm inválido → 422.
    expect((await amb.api(admin).patch(`/api/automacoes/${f.id}`).send({ baseAtualizadoEm: 'ontem' })).status).toBe(422);
  });

  it('publicar com base antiga → 409; publicada devolve a base nova; "alterações não publicadas" pela RLS', async () => {
    const { admin, contaId } = await amb.criarConta();
    const admin2 = await amb.criarMembro(contaId, 'Administrador');
    const f = await criarFluxo(admin);
    const etapa = (await amb.admin.from('etapas').select('id').eq('conta_id', contaId).limit(1).single()).data!.id;
    const s = await amb
      .api(admin)
      .patch(`/api/automacoes/${f.id}`)
      .send({ grafo: grafoManual([{ id: 'mov', tipo: 'mover_etapa', config: { etapaId: etapa } }]), baseAtualizadoEm: f.rascunho.atualizado_em });
    expect(s.status).toBe(200);
    // Admin 2 salva por cima: a base de admin 1 fica velha.
    const s2 = await amb.api(admin2).patch(`/api/automacoes/${f.id}`).send({ reentrada: 'uma_vez', baseAtualizadoEm: s.body.atualizadoEm });
    expect(s2.status).toBe(200);

    const velha = await amb.api(admin).post(`/api/automacoes/${f.id}/publicar`).send({ baseAtualizadoEm: s.body.atualizadoEm });
    expect(velha.status).toBe(409);
    expect(velha.body).toMatchObject({
      erro: { codigo: 'rascunho_alterado' },
      atualizadoEm: s2.body.atualizadoEm,
      atualizadoPor: { usuarioId: admin2.id, nome: 'Membro Teste' },
    });
    const { count } = await amb.admin.from('automacao_versoes').select('id', { count: 'exact', head: true }).eq('automacao_id', f.id);
    expect(count).toBe(0);

    // Com a base atual publica e devolve o rascunho como ficou, com a base nova.
    const pub = await amb.api(admin).post(`/api/automacoes/${f.id}/publicar`).send({ baseAtualizadoEm: s2.body.atualizadoEm });
    expect(pub.status, JSON.stringify(pub.body)).toBe(200);
    expect(pub.body.atualizadoEm).toBe(pub.body.rascunho.atualizado_em);
    expect(pub.body.rascunho).toMatchObject({ reentrada: 'uma_vez', atualizado_por: admin.id });
    const { data: rascBanco } = await amb.admin.from('automacao_rascunhos').select('*').eq('automacao_id', f.id).single();
    expect(pub.body.rascunho).toEqual(rascBanco);

    // O que o front lê para "Alterações não publicadas".
    const consulta = () =>
      amb
        .clienteDe(admin)
        .from('automacoes')
        .select('id, versao_publicada_id, rascunho:automacao_rascunhos(atualizado_em), versao:automacao_versoes!automacoes_versao_publicada_fk(publicado_em)')
        .eq('id', f.id)
        .single();
    const naoPublicadas = (l: { rascunho: unknown; versao: unknown }) => {
      const r = l.rascunho as { atualizado_em: string } | { atualizado_em: string }[];
      const em = Array.isArray(r) ? r[0]!.atualizado_em : r.atualizado_em;
      const v = l.versao as { publicado_em: string } | null;
      return v !== null && new Date(em).getTime() > new Date(v.publicado_em).getTime();
    };
    const logoDepois = await consulta();
    expect(logoDepois.error).toBeNull();
    expect(naoPublicadas(logoDepois.data!)).toBe(false);

    // Salvar com a base devolvida pela publicação funciona e marca "alterações não publicadas".
    const depois = await amb.api(admin).patch(`/api/automacoes/${f.id}`).send({ reentrada: 'reiniciar', baseAtualizadoEm: pub.body.atualizadoEm });
    expect(depois.status).toBe(200);
    expect(naoPublicadas((await consulta()).data!)).toBe(true);

    // Sem base no corpo: publica o rascunho atual (compatível).
    const semBase = await amb.api(admin).post(`/api/automacoes/${f.id}/publicar`);
    expect(semBase.status).toBe(200);
    expect(naoPublicadas((await consulta()).data!)).toBe(false);
  });
});
