import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Ambiente, mensagemTexto, type Usuario } from './ambiente.js';

const TELEFONE = '5511987654321';
const OUTRO_TELEFONE = '5511912345678';
const PDF = Buffer.from('%PDF-1.4 arquivo de teste');

describe('negócios', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  async function cenario() {
    const base = await amb.criarConta();
    const { webhook, conexao } = await amb.criarConexao(base.admin, base.funil.id);
    await amb.webhook(webhook, mensagemTexto(TELEFONE, 'oi'));
    const { data: lead } = await amb.admin.from('leads').select('id').eq('conta_id', base.contaId).single();
    const etapas = [...base.funil.etapas].sort((a, b) => a.posicao - b.posicao);
    const ganho = etapas.find((e) => e.tipo === 'ganho')!;
    const negocio = await amb.negocioDoLead(lead!.id);
    return { ...base, webhook, conexao, etapas, ganho, leadId: lead!.id, negocioId: negocio.id };
  }

  async function objetoExiste(path: string) {
    const { data } = await amb.admin.storage.from('negocios').exists(path);
    return !!data;
  }

  function enviarArquivo(u: Usuario, negocioId: string, dados: Buffer, nome: string, mime: string) {
    return amb.api(u).post(`/api/negocios/${negocioId}/arquivos`).attach('arquivo', dados, { filename: nome, contentType: mime });
  }

  it('criar, editar, mover e excluir negócio', async () => {
    const { admin, leadId, etapas, ganho, funil } = await cenario();
    const outra = await amb.criarConta();

    const criado = await amb.api(admin).post('/api/negocios').send({ leadId, etapaId: etapas[1]!.id, titulo: '  Proposta  ', valor: 1500.5 });
    expect(criado.status, JSON.stringify(criado.body)).toBe(201);
    expect(criado.body).toMatchObject({
      lead_id: leadId,
      etapa_id: etapas[1]!.id,
      funil_id: funil.id,
      titulo: 'Proposta',
      valor: 1500.5,
      criado_por: admin.id,
      fechado_em: null,
    });
    const id: string = criado.body.id;
    const { data: mov } = await amb.admin.from('lead_movimentos').select('motivo, de_etapa_id, para_etapa_id').eq('negocio_id', id);
    expect(mov).toEqual([{ motivo: 'manual', de_etapa_id: null, para_etapa_id: etapas[1]!.id }]);

    // Sem título nem valor.
    const simples = await amb.api(admin).post('/api/negocios').send({ leadId, etapaId: etapas[0]!.id });
    expect(simples.status).toBe(201);
    expect(simples.body).toMatchObject({ titulo: null, valor: null });

    // Validação.
    for (const corpo of [
      { leadId, etapaId: etapas[0]!.id, valor: -1 },
      { leadId, etapaId: etapas[0]!.id, valor: 1.234 },
      { leadId, etapaId: etapas[0]!.id, titulo: 'x'.repeat(121) },
      { leadId },
    ]) {
      const r = await amb.api(admin).post('/api/negocios').send(corpo);
      expect(r.status, JSON.stringify(corpo)).toBe(422);
      expect(r.body.erro.codigo).toBe('corpo_invalido');
    }
    const etapaDeOutra = await amb.api(admin).post('/api/negocios').send({ leadId, etapaId: outra.funil.etapas[0]!.id });
    expect([etapaDeOutra.status, etapaDeOutra.body.erro.codigo]).toEqual([422, 'etapa_invalida']);
    const leadInexistente = await amb.api(admin).post('/api/negocios').send({ leadId: randomUUID(), etapaId: etapas[0]!.id });
    expect(leadInexistente.status).toBe(404);

    // Editar: "" apaga o título; null apaga o valor; corpo vazio → 422.
    const editado = await amb.api(admin).patch(`/api/negocios/${id}`).send({ titulo: '', valor: null });
    expect(editado.status).toBe(200);
    expect(editado.body).toMatchObject({ id, titulo: null, valor: null });
    expect((await amb.api(admin).patch(`/api/negocios/${id}`).send({ valor: 99.9 })).body.valor).toBe(99.9);
    expect((await amb.api(admin).patch(`/api/negocios/${id}`).send({})).status).toBe(422);
    expect((await amb.api(outra.admin).patch(`/api/negocios/${id}`).send({ valor: 1 })).status).toBe(404);

    // Mover para ganho: fechado_em e ganho_por; reabrir limpa os dois.
    const ganhou = await amb.api(admin).post(`/api/negocios/${id}/mover`).send({ etapaId: ganho.id });
    expect(ganhou.status).toBe(200);
    expect(ganhou.body).toMatchObject({ id, etapa_id: ganho.id, ganho_por: admin.id });
    expect(ganhou.body.fechado_em).not.toBeNull();
    const reaberto = await amb.api(admin).post(`/api/negocios/${id}/mover`).send({ etapaId: etapas[0]!.id });
    expect(reaberto.body).toMatchObject({ etapa_id: etapas[0]!.id, ganho_por: null, fechado_em: null });
    // Já está na etapa: 200 sem movimento novo.
    const antes = (await amb.admin.from('lead_movimentos').select('id').eq('negocio_id', id)).data!.length;
    expect((await amb.api(admin).post(`/api/negocios/${id}/mover`).send({ etapaId: etapas[0]!.id })).status).toBe(200);
    expect((await amb.admin.from('lead_movimentos').select('id').eq('negocio_id', id)).data!.length).toBe(antes);
    const moverInvalido = await amb.api(admin).post(`/api/negocios/${id}/mover`).send({ etapaId: outra.funil.etapas[0]!.id });
    expect([moverInvalido.status, moverInvalido.body.erro.codigo]).toEqual([422, 'etapa_invalida']);

    // Excluir.
    expect((await amb.api(admin).delete(`/api/negocios/${id}`)).status).toBe(204);
    expect((await amb.admin.from('negocios').select('id').eq('id', id)).data).toEqual([]);
    expect((await amb.api(admin).delete(`/api/negocios/${id}`)).status).toBe(404);
  });

  it('permissões: lead não visível → 404; sem a chave → 403', async () => {
    const { contaId, conexao, leadId, negocioId, etapas } = await cenario();
    // Atendente sem o número: não vê o lead.
    const semNumero = await amb.criarMembro(contaId, 'Atendente');
    const api = amb.api(semNumero);
    expect((await api.post('/api/negocios').send({ leadId, etapaId: etapas[0]!.id })).status).toBe(404);
    expect((await api.patch(`/api/negocios/${negocioId}`).send({ valor: 1 })).status).toBe(404);
    expect((await api.post(`/api/negocios/${negocioId}/mover`).send({ etapaId: etapas[1]!.id })).status).toBe(404);
    expect((await enviarArquivo(semNumero, negocioId, PDF, 'a.pdf', 'application/pdf')).status).toBe(404);

    // Atendente com o número: edita e move (negocios.editar, funil.mover), mas não exclui (sem negocios.excluir).
    const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    expect((await amb.api(atendente).patch(`/api/negocios/${negocioId}`).send({ valor: 10 })).status).toBe(200);
    expect((await amb.api(atendente).post(`/api/negocios/${negocioId}/mover`).send({ etapaId: etapas[1]!.id })).status).toBe(200);
    const exc = await amb.api(atendente).delete(`/api/negocios/${negocioId}`);
    expect([exc.status, exc.body.erro.codigo]).toEqual([403, 'proibido']);
    // Excluir com a chave, mas sem ver o lead → 404.
    const excluidor = await amb.criarCargo(contaId, 'Excluidor', ['funil.ver', 'negocios.excluir']);
    expect((await amb.api(await amb.criarMembro(contaId, excluidor)).delete(`/api/negocios/${negocioId}`)).status).toBe(404);
  });

  it('arquivos: upload, tipo e tamanho inválidos, renomear e apagar (o objeto some do Storage)', async () => {
    const { admin, contaId, negocioId } = await cenario();

    const up = await enviarArquivo(admin, negocioId, PDF, 'Proposta comercial.pdf', 'application/pdf');
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    expect(up.body).toMatchObject({
      negocio_id: negocioId,
      conta_id: contaId,
      nome: 'Proposta comercial.pdf',
      mime: 'application/pdf',
      tamanho: PDF.length,
      enviado_por: admin.id,
    });
    expect(up.body.path).toMatch(new RegExp(`^${contaId}/${negocioId}/[0-9a-f-]{36}\\.pdf$`));
    expect(await objetoExiste(up.body.path)).toBe(true);

    const gif = await enviarArquivo(admin, negocioId, Buffer.from('GIF89a'), 'a.gif', 'image/gif');
    expect([gif.status, gif.body.erro.codigo]).toEqual([422, 'formato_invalido']);
    const html = await enviarArquivo(admin, negocioId, Buffer.from('<p>'), 'a.html', 'text/html');
    expect([html.status, html.body.erro.codigo]).toEqual([422, 'formato_invalido']);
    const grande = await enviarArquivo(admin, negocioId, Buffer.alloc(20 * 1024 * 1024 + 1, 1), 'g.pdf', 'application/pdf');
    expect([grande.status, grande.body.erro.codigo]).toEqual([413, 'arquivo_grande']);
    const vazio = await amb.api(admin).post(`/api/negocios/${negocioId}/arquivos`).send({});
    expect([vazio.status, vazio.body.erro.codigo]).toEqual([422, 'arquivo_ausente']);
    expect((await amb.admin.from('negocio_arquivos').select('id').eq('negocio_id', negocioId)).data).toHaveLength(1);

    const ren = await amb.api(admin).patch(`/api/negocio-arquivos/${up.body.id}`).send({ nome: '  Contrato final.pdf ' });
    expect(ren.status).toBe(200);
    expect(ren.body).toMatchObject({ id: up.body.id, nome: 'Contrato final.pdf', path: up.body.path });
    // A extensão segue o mime guardado: renomear para outra extensão volta a ser .pdf.
    const trocada = await amb.api(admin).patch(`/api/negocio-arquivos/${up.body.id}`).send({ nome: 'Contrato.html' });
    expect(trocada.body.nome).toBe('Contrato.pdf');
    expect((await amb.api(admin).patch(`/api/negocio-arquivos/${up.body.id}`).send({ nome: '   ' })).status).toBe(422);
    const outra = await amb.criarConta();
    expect((await amb.api(outra.admin).patch(`/api/negocio-arquivos/${up.body.id}`).send({ nome: 'x' })).status).toBe(404);

    expect((await amb.api(admin).delete(`/api/negocio-arquivos/${up.body.id}`)).status).toBe(204);
    expect(await objetoExiste(up.body.path)).toBe(false);
    expect((await amb.admin.from('negocio_arquivos').select('id').eq('id', up.body.id)).data).toEqual([]);
    expect((await amb.api(admin).delete(`/api/negocio-arquivos/${up.body.id}`)).status).toBe(404);

    // Excluir o negócio apaga os arquivos dele.
    const outro = await enviarArquivo(admin, negocioId, Buffer.from('texto'), 'nota.txt', 'text/plain');
    expect(outro.status).toBe(201);
    expect((await amb.api(admin).delete(`/api/negocios/${negocioId}`)).status).toBe(204);
    expect(await objetoExiste(outro.body.path)).toBe(false);
  });

  it('salvar no negócio a mídia de uma mensagem: só do mesmo lead, documento/imagem de tipo aceito', async () => {
    const { admin, contaId, conexao, webhook, negocioId } = await cenario();
    amb.fake.midiaBaixada = { base64: PDF.toString('base64'), mime: 'application/pdf' };
    const doc = (numero: string, id: string, mimetype = 'application/pdf', fileName = 'orcamento.pdf') => ({
      event: 'messages.upsert',
      data: {
        key: { remoteJid: `${numero}@s.whatsapp.net`, fromMe: false, id },
        message: { documentMessage: { mimetype, fileName } },
        messageType: 'documentMessage',
      },
    });
    await amb.webhook(webhook, doc(TELEFONE, 'DOC-1'));
    await amb.webhook(webhook, doc(OUTRO_TELEFONE, 'DOC-2'));
    const { data: msgs } = await amb.admin.from('mensagens').select('id, externo_id, midia_path').eq('conta_id', contaId).eq('tipo', 'documento');
    const doLead = msgs!.find((m) => m.externo_id === 'DOC-1')!;
    const deOutro = msgs!.find((m) => m.externo_id === 'DOC-2')!;
    expect(doLead.midia_path).toBeTruthy();
    const { data: texto } = await amb.admin.from('mensagens').select('id').eq('conta_id', contaId).eq('tipo', 'texto').limit(1).single();

    const salvo = await amb.api(admin).post(`/api/negocios/${negocioId}/arquivos/da-mensagem`).send({ mensagemId: doLead.id });
    expect(salvo.status, JSON.stringify(salvo.body)).toBe(201);
    expect(salvo.body).toMatchObject({ negocio_id: negocioId, nome: 'orcamento.pdf', mime: 'application/pdf', tamanho: PDF.length });
    expect(salvo.body.path).toMatch(new RegExp(`^${contaId}/${negocioId}/`));
    const { data: copia } = await amb.admin.storage.from('negocios').download(salvo.body.path);
    expect(Buffer.from(await copia!.arrayBuffer())).toEqual(PDF);
    // A mídia original continua no bucket de mídias.
    expect((await amb.admin.storage.from('midias').exists(doLead.midia_path!)).data).toBe(true);

    const deOutroLead = await amb.api(admin).post(`/api/negocios/${negocioId}/arquivos/da-mensagem`).send({ mensagemId: deOutro.id });
    expect([deOutroLead.status, deOutroLead.body.erro.codigo]).toEqual([422, 'mensagem_de_outro_lead']);
    const deTexto = await amb.api(admin).post(`/api/negocios/${negocioId}/arquivos/da-mensagem`).send({ mensagemId: texto!.id });
    expect([deTexto.status, deTexto.body.erro.codigo]).toEqual([422, 'sem_midia']);
    expect((await amb.api(admin).post(`/api/negocios/${negocioId}/arquivos/da-mensagem`).send({ mensagemId: randomUUID() })).status).toBe(404);

    // Documento de mime fora da lista do negócio (zip).
    amb.fake.midiaBaixada = { base64: Buffer.from('PK').toString('base64'), mime: 'application/zip' };
    await amb.webhook(webhook, doc(TELEFONE, 'DOC-3', 'application/zip', 'pacote.zip'));
    const { data: zip } = await amb.admin.from('mensagens').select('id').eq('externo_id', 'DOC-3').single();
    const recusado = await amb.api(admin).post(`/api/negocios/${negocioId}/arquivos/da-mensagem`).send({ mensagemId: zip!.id });
    expect([recusado.status, recusado.body.erro.codigo]).toEqual([422, 'formato_invalido']);

    // Precisa de negocios.editar e mensagens.ver.
    const soEditar = await amb.criarCargo(contaId, 'Só editar', ['funil.ver', 'negocios.editar']);
    const semMensagens = await amb.criarMembro(contaId, soEditar, [conexao.id]);
    const negado = await amb.api(semMensagens).post(`/api/negocios/${negocioId}/arquivos/da-mensagem`).send({ mensagemId: doLead.id });
    expect(negado.status).toBe(403);
    const soVer = await amb.criarCargo(contaId, 'Só ver', ['mensagens.ver', 'funil.ver']);
    const semEditar = await amb.criarMembro(contaId, soVer, [conexao.id]);
    expect((await amb.api(semEditar).post(`/api/negocios/${negocioId}/arquivos/da-mensagem`).send({ mensagemId: doLead.id })).status).toBe(403);
    // Com as duas, mas sem ver a conversa (sem o número) → 404.
    const semNumero = await amb.criarMembro(contaId, 'Atendente');
    expect((await amb.api(semNumero).post(`/api/negocios/${negocioId}/arquivos/da-mensagem`).send({ mensagemId: doLead.id })).status).toBe(404);
  });

  it('excluir lead apaga os arquivos dos negócios no Storage', async () => {
    const { admin, leadId, negocioId, etapas } = await cenario();
    const outro = await amb.api(admin).post('/api/negocios').send({ leadId, etapaId: etapas[1]!.id });
    const a = await enviarArquivo(admin, negocioId, PDF, 'a.pdf', 'application/pdf');
    const b = await enviarArquivo(admin, outro.body.id, Buffer.from('oi'), 'b.txt', 'text/plain');
    expect([a.status, b.status]).toEqual([201, 201]);
    expect((await amb.api(admin).delete(`/api/leads/${leadId}`)).status).toBe(204);
    expect(await objetoExiste(a.body.path)).toBe(false);
    expect(await objetoExiste(b.body.path)).toBe(false);
    expect((await amb.admin.from('negocios').select('id').eq('lead_id', leadId)).data).toEqual([]);
  });

  it('dashboard: exige dashboard.ver; formato; período e funil inválidos', async () => {
    const { admin, contaId, conexao, funil } = await cenario();
    const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    const fim = new Date(Date.now() + 60_000).toISOString();
    const inicio = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const q = (params: Record<string, string>) => `/api/dashboard?${new URLSearchParams(params).toString()}`;

    const negado = await amb.api(atendente).get(q({ inicio, fim }));
    expect([negado.status, negado.body.erro.codigo]).toEqual([403, 'proibido']);

    const r = await amb.api(admin).get(q({ inicio, fim }));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.numeros).toMatchObject({
      leads_novos: 1,
      atendimentos: 1,
      ganhos: { quantidade: 0, valor: 0 },
      perdidos: 0,
      ticket_medio: null,
      conversao: null,
      em_aberto: { quantidade: 1 },
    });
    expect(Array.isArray(r.body.atendentes)).toBe(true);
    expect(r.body.primeira_resposta).toHaveProperty('mediana_segundos');
    expect(Array.isArray(r.body.por_dia)).toBe(true);
    expect(r.body.funil_agora.funil_id).toBe(funil.id);
    expect(r.body.funil_agora.etapas[0]).toMatchObject({ quantidade: 1 });
    // Com funil.
    expect((await amb.api(admin).get(q({ inicio, fim, funilId: funil.id }))).status).toBe(200);

    const outra = await amb.criarConta();
    for (const [params, status, codigo] of [
      [{ inicio: fim, fim: inicio }, 422, 'periodo_invalido'],
      [{ inicio, fim: inicio }, 422, 'periodo_invalido'],
      [{ inicio: '2025-01-01T00:00:00Z', fim: '2026-01-03T00:00:00Z' }, 422, 'periodo_longo'],
      [{ inicio: 'ontem', fim }, 422, 'corpo_invalido'],
      [{ fim }, 422, 'corpo_invalido'],
      [{ inicio, fim, funilId: 'x' }, 422, 'corpo_invalido'],
      [{ inicio, fim, funilId: outra.funil.id }, 422, 'funil_invalido'],
    ] as const) {
      const e = await amb.api(admin).get(q(params as Record<string, string>));
      expect([e.status, e.body.erro?.codigo], JSON.stringify(params)).toEqual([status, codigo]);
    }
    // 366 dias exatos passa.
    expect((await amb.api(admin).get(q({ inicio: '2025-01-01T00:00:00Z', fim: '2026-01-02T00:00:00Z' }))).status).toBe(200);
  });

  it('dashboard: limite próprio por usuário → 429', async () => {
    const outro = new Ambiente({ limites: { dashboardPorMinuto: 1 } });
    try {
      const { admin } = await outro.criarConta();
      const fim = new Date().toISOString();
      const inicio = new Date(Date.now() - 86_400_000).toISOString();
      const url = `/api/dashboard?${new URLSearchParams({ inicio, fim }).toString()}`;
      expect((await outro.api(admin).get(url)).status).toBe(200);
      const r = await outro.api(admin).get(url);
      expect([r.status, r.body.erro?.codigo]).toEqual([429, 'muitas_requisicoes']);
    } finally {
      await outro.limpar();
    }
  });
});
