import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { encerrarEsperasVencidas, executarCicloAgendadas, processarAgendada } from '../src/agendadas.js';
import { Ambiente, mensagemTexto, type Usuario } from './ambiente.js';

const NUMERO = '5511987650099';
const MINUTO = 60_000;
const HORA = 60 * MINUTO;

describe('atendimentos: situação da conversa', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  async function cenario(numero = NUMERO) {
    const base = await amb.criarConta();
    const { webhook, conexao } = await amb.criarConexao(base.admin, base.funil.id);
    await amb.webhook(webhook, mensagemTexto(numero, 'oi'));
    const { data: conversa } = await amb.admin.from('conversas').select('*').eq('conta_id', base.contaId).single();
    return { ...base, webhook, conexao, conversa: conversa! };
  }

  async function situacao(conversaId: string) {
    const { data } = await amb.admin
      .from('conversas')
      .select('situacao, responsavel_id, espera_ate, nao_lidas, atendimento_id')
      .eq('id', conversaId)
      .single();
    return data!;
  }

  async function eventos(conversaId: string) {
    const { data } = await amb.admin
      .from('conversa_eventos')
      .select('tipo, usuario_id, dados')
      .eq('conversa_id', conversaId)
      .order('criado_em');
    return data!;
  }

  const post = (u: Usuario, caminho: string, corpo: object = {}) => amb.api(u).post(caminho).send(corpo);

  it('finalizar, desfazer, espera, retomar, reabrir, arquivar e desarquivar', async () => {
    const { admin, contaId, conexao, conversa } = await cenario();
    const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    const c = `/api/conversas/${conversa.id}`;

    expect((await post(atendente, `${c}/mensagens`, { texto: 'olá' })).status).toBe(201);
    expect(await situacao(conversa.id)).toMatchObject({ situacao: 'aberta', responsavel_id: atendente.id });

    const fin = await post(atendente, `${c}/finalizar`);
    expect(fin.status).toBe(200);
    expect(fin.body).toEqual({ atendimento_id: expect.any(String), numero: expect.any(Number), responsavel_anterior: atendente.id });
    expect(await situacao(conversa.id)).toMatchObject({ situacao: 'finalizada', responsavel_id: null, nao_lidas: 0 });

    // De novo: 409 situacao_invalida.
    const deNovo = await post(atendente, `${c}/finalizar`);
    expect(deNovo.status).toBe(409);
    expect(deNovo.body.erro).toEqual({ codigo: 'situacao_invalida', mensagem: 'A conversa não está numa situação que permita isso.' });

    // A conversa sem responsável continua visível ao atendente (número dele): desfaz. O responsável vem do banco:
    // responsavel_anterior no corpo é ignorado.
    const desf = await post(atendente, `${c}/desfazer-finalizacao`, {
      atendimento_id: fin.body.atendimento_id,
      responsavel_anterior: admin.id,
    });
    expect(desf.status).toBe(200);
    expect(desf.body).toEqual({ atendimento_id: fin.body.atendimento_id, numero: fin.body.numero });
    expect(await situacao(conversa.id)).toMatchObject({ situacao: 'aberta', responsavel_id: atendente.id });
    expect((await post(atendente, `${c}/desfazer-finalizacao`, { atendimento_id: 'x' })).status).toBe(422);

    // Espera: prazo no passado → 422; com prazo → em_espera; retomar → aberta.
    const passado = await post(atendente, `${c}/espera`, { ate: new Date(Date.now() - HORA).toISOString() });
    expect(passado.status).toBe(422);
    expect(passado.body.erro.codigo).toBe('prazo_invalido');
    expect((await post(atendente, `${c}/espera`, { ate: 'amanhã' })).status).toBe(422);
    const ate = new Date(Date.now() + HORA).toISOString();
    expect((await post(atendente, `${c}/espera`, { ate })).status).toBe(204);
    expect(await situacao(conversa.id)).toMatchObject({ situacao: 'em_espera', responsavel_id: atendente.id });
    expect((await post(atendente, `${c}/espera`, { ate: null })).status).toBe(204);
    expect(await situacao(conversa.id)).toMatchObject({ situacao: 'em_espera', espera_ate: null });
    expect((await post(atendente, `${c}/retomar`)).status).toBe(204);
    expect((await post(atendente, `${c}/retomar`)).status).toBe(409);
    expect((await post(atendente, `${c}/reabrir`)).status).toBe(409);

    // Finaliza e reabre: atendimento novo com quem reabriu.
    const fin2 = await post(atendente, `${c}/finalizar`);
    const reab = await post(admin, `${c}/reabrir`);
    expect(reab.status).toBe(200);
    expect(reab.body.numero).toBeGreaterThan(fin2.body.numero);
    expect(await situacao(conversa.id)).toMatchObject({ situacao: 'aberta', responsavel_id: admin.id, atendimento_id: reab.body.atendimento_id });

    // Arquivar → desarquivar volta como finalizada.
    const arq = await post(admin, `${c}/arquivar`);
    expect(arq.status).toBe(200);
    expect(arq.body).toEqual({ atendimento_id: reab.body.atendimento_id, numero: reab.body.numero, agendadas_canceladas: [] });
    expect(await situacao(conversa.id)).toMatchObject({ situacao: 'arquivada', responsavel_id: null });
    expect((await post(admin, `${c}/arquivar`)).status).toBe(409);
    expect((await post(admin, `${c}/desarquivar`)).status).toBe(204);
    expect(await situacao(conversa.id)).toMatchObject({ situacao: 'finalizada' });

    const tipos = (await eventos(conversa.id)).map((e) => e.tipo);
    expect(tipos).toEqual(
      expect.arrayContaining(['atendimento_finalizado', 'reaberto', 'espera_iniciada', 'retomada', 'arquivada', 'desarquivada']),
    );
  });

  it('desfazer depois do prazo do banco: 409 desfazer_expirado', async () => {
    const { admin, conversa } = await cenario();
    const fin = await post(admin, `/api/conversas/${conversa.id}/finalizar`);
    await amb.admin
      .from('atendimentos')
      .update({ finalizado_em: new Date(Date.now() - 2 * MINUTO).toISOString() })
      .eq('id', fin.body.atendimento_id);
    const r = await post(admin, `/api/conversas/${conversa.id}/desfazer-finalizacao`, {
      atendimento_id: fin.body.atendimento_id,
    });
    expect(r.status).toBe(409);
    expect(r.body.erro.codigo).toBe('desfazer_expirado');
  });

  it('permissões: sem mensagens.enviar → 403; conversa de outro número ou conta → 404; em massa só admin', async () => {
    const { admin, contaId, conexao, conversa } = await cenario();
    const semNumero = await amb.criarMembro(contaId, 'Atendente');
    const soVer = await amb.criarMembro(contaId, await amb.criarCargo(contaId, 'Só vê', ['mensagens.ver']), [conexao.id]);
    const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    const outra = await amb.criarConta();
    const c = `/api/conversas/${conversa.id}`;

    for (const acao of ['finalizar', 'espera', 'retomar', 'reabrir', 'arquivar', 'desarquivar']) {
      expect((await post(semNumero, `${c}/${acao}`)).status, acao).toBe(404);
      expect((await post(outra.admin, `${c}/${acao}`)).status, acao).toBe(404);
      expect((await post(soVer, `${c}/${acao}`)).status, acao).toBe(403);
    }
    expect((await post(soVer, `${c}/desfazer-finalizacao`, { atendimento_id: conversa.id })).status).toBe(403);

    // Em massa: atendente 403; admin finaliza só as da conta, abertas ou em espera.
    const ids = { conversa_ids: [conversa.id, outra.contaId] };
    expect((await post(atendente, '/api/conversas/finalizar-em-massa', ids)).status).toBe(403);
    expect((await post(admin, '/api/conversas/finalizar-em-massa', { conversa_ids: [] })).status).toBe(422);
    const muitos = Array.from({ length: 1001 }, () => conversa.id);
    expect((await post(admin, '/api/conversas/finalizar-em-massa', { conversa_ids: muitos })).status).toBe(422);
    const r = await post(admin, '/api/conversas/finalizar-em-massa', ids);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ finalizadas: 1 });
    expect((await post(admin, '/api/conversas/finalizar-em-massa', ids)).body).toEqual({ finalizadas: 0 });
    expect(await situacao(conversa.id)).toMatchObject({ situacao: 'finalizada' });
  });

  it('arquivada: envio, mídia, figurinha, agendar e reenviar dão 409; agendadas pendentes são canceladas e a mídia sai do bucket', async () => {
    const { admin, contaId, conversa } = await cenario();
    const c = `/api/conversas/${conversa.id}`;
    amb.fake.falharEnvio = true;
    const falhou = await post(admin, `${c}/mensagens`, { texto: 'vai falhar' });
    amb.fake.falharEnvio = false;

    const futuro = new Date(Date.now() + HORA).toISOString();
    const texto = await post(admin, `${c}/agendadas`, { texto: 'depois', agendadaPara: futuro });
    expect(texto.status).toBe(201);
    const midia = await amb
      .api(admin)
      .post(`${c}/agendadas`)
      .field('tipo', 'imagem')
      .field('agendadaPara', futuro)
      .attach('arquivo', Buffer.from('png-falso'), { filename: 'f.png', contentType: 'image/png' });
    expect(midia.status).toBe(201);
    const caminho = midia.body.midia_path as string;

    const arq = await post(admin, `${c}/arquivar`);
    expect(arq.status).toBe(200);
    expect([...arq.body.agendadas_canceladas].sort()).toEqual([texto.body.id, midia.body.id].sort());
    const { data: agendadas } = await amb.admin.from('mensagens_agendadas').select('status, erro').eq('conta_id', contaId);
    expect(agendadas).toEqual([
      { status: 'cancelada', erro: 'conversa_arquivada' },
      { status: 'cancelada', erro: 'conversa_arquivada' },
    ]);
    const { data: existe } = await amb.admin.storage.from('midias').exists(caminho);
    expect(existe).toBe(false);

    const envio = await post(admin, `${c}/mensagens`, { texto: 'oi' });
    expect(envio.status).toBe(409);
    expect(envio.body.erro).toEqual({ codigo: 'conversa_arquivada', mensagem: 'Conversa arquivada. Desarquive para enviar mensagens.' });
    const img = await amb
      .api(admin)
      .post(`${c}/midia`)
      .field('tipo', 'imagem')
      .attach('arquivo', Buffer.from('png-falso'), { filename: 'f.png', contentType: 'image/png' });
    expect(img.status).toBe(409);
    expect(img.body.erro.codigo).toBe('conversa_arquivada');
    expect((await post(admin, `${c}/figurinha`, { midiaPath: `${contaId}/figurinhas/x.webp` })).status).toBe(409);
    expect((await post(admin, `${c}/agendadas`, { texto: 'x', agendadaPara: futuro })).status).toBe(409);
    expect((await post(admin, `/api/mensagens/${falhou.body.id}/reenviar`)).status).toBe(409);
    expect(amb.fake.enviosTexto).toEqual([]);
  });

  it('agendada que vence: não reabre finalizada; com a conversa arquivada no meio, é cancelada', async () => {
    const { admin, contaId, conversa } = await cenario();
    const c = `/api/conversas/${conversa.id}`;
    await post(admin, `${c}/mensagens`, { texto: 'olá' });
    await post(admin, `${c}/finalizar`);
    const quando = new Date(Date.now() + 2 * MINUTO).toISOString();
    const a1 = await post(admin, `${c}/agendadas`, { texto: 'lembrete', agendadaPara: quando });
    expect(a1.status).toBe(201);

    const relogio = () => new Date(Date.now() + 5 * MINUTO);
    expect(await executarCicloAgendadas(amb.deps, { contaId, agora: relogio })).toEqual({ enviadas: 1, falhas: 0, recuperadas: 0 });
    expect(amb.fake.enviosTexto.map((e) => e.texto)).toEqual(['olá', 'lembrete']);
    expect(await situacao(conversa.id)).toMatchObject({ situacao: 'finalizada', responsavel_id: null });

    // Arquivada depois de reservada (o arquivamento só cancela as pendentes): o agendador cancela.
    const a2 = await post(admin, `${c}/agendadas`, { texto: 'outro', agendadaPara: quando });
    await amb.admin
      .from('mensagens_agendadas')
      .update({ status: 'enviando', tentado_em: new Date().toISOString() })
      .eq('id', a2.body.id);
    await post(admin, `${c}/arquivar`);
    const { data: reservada } = await amb.admin.from('mensagens_agendadas').select('*').eq('id', a2.body.id).single();
    const r = await processarAgendada(amb.deps, reservada!);
    expect(r.mensagem).toBeNull();
    expect(r.agendada).toMatchObject({ status: 'cancelada', erro: 'conversa_arquivada' });
    expect(amb.fake.enviosTexto).toHaveLength(2);
  });

  it('agendador de esperas: prazo vencido volta para aberta com o evento espera_encerrada', async () => {
    const { admin, conversa } = await cenario();
    const c = `/api/conversas/${conversa.id}`;
    await post(admin, `${c}/mensagens`, { texto: 'olá' });
    expect((await post(admin, `${c}/espera`, { ate: new Date(Date.now() + HORA).toISOString() })).status).toBe(204);

    await encerrarEsperasVencidas(amb.deps);
    expect(await situacao(conversa.id)).toMatchObject({ situacao: 'em_espera' });

    expect(await encerrarEsperasVencidas(amb.deps, { agora: () => new Date(Date.now() + 2 * HORA) })).toBeGreaterThanOrEqual(1);
    expect(await situacao(conversa.id)).toMatchObject({ situacao: 'aberta', espera_ate: null, responsavel_id: admin.id });
    expect((await eventos(conversa.id)).at(-1)).toMatchObject({ tipo: 'espera_encerrada', usuario_id: null, dados: { motivo: 'prazo' } });
  });

  it('assumir e transferir gravam quem fez no evento atendente_alterado', async () => {
    const { admin, contaId, conexao, conversa } = await cenario();
    const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    expect((await post(atendente, `/api/conversas/${conversa.id}/assumir`)).status).toBe(200);
    expect((await post(atendente, `/api/conversas/${conversa.id}/assumir`)).status).toBe(409);
    expect((await post(admin, `/api/conversas/${conversa.id}/transferir`, { usuarioId: admin.id })).status).toBe(200);
    const alterados = (await eventos(conversa.id)).filter((e) => e.tipo === 'atendente_alterado');
    expect(alterados.map((e) => e.usuario_id)).toEqual([atendente.id, admin.id]);
  });

  it('finalizada ou arquivada: assumir, transferir e POST /leads/:id/atendente dão 409; em espera troca', async () => {
    const { admin, contaId, conexao, conversa } = await cenario();
    const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    const c = `/api/conversas/${conversa.id}`;
    const lead = `/api/leads/${conversa.lead_id}/atendente`;
    const reabra = { codigo: 'situacao_invalida', mensagem: 'Reabra a conversa para trocar o atendente.' };

    expect((await post(admin, `${c}/finalizar`)).status).toBe(200);
    // Finalizada da fila (sem último responsável): o atendente do número já não a vê.
    expect((await post(atendente, `${c}/assumir`)).status).toBe(404);
    for (const r of [
      await post(admin, `${c}/assumir`),
      await post(admin, `${c}/transferir`, { usuarioId: atendente.id }),
      await post(admin, lead, { usuario_id: atendente.id }),
    ]) {
      expect(r.status).toBe(409);
      expect(r.body.erro).toEqual(reabra);
    }
    expect((await post(admin, `${c}/arquivar`)).status).toBe(200);
    const arq = await post(admin, `${c}/transferir`, { usuarioId: atendente.id });
    expect(arq.status).toBe(409);
    expect(arq.body.erro).toEqual(reabra);
    expect(await situacao(conversa.id)).toMatchObject({ situacao: 'arquivada', responsavel_id: null });

    expect((await post(admin, `${c}/desarquivar`)).status).toBe(204);
    expect((await post(admin, `${c}/reabrir`)).status).toBe(200);
    expect((await post(admin, `${c}/espera`, { ate: null })).status).toBe(204);
    expect((await post(admin, `${c}/transferir`, { usuarioId: atendente.id })).status).toBe(200);
    expect(await situacao(conversa.id)).toMatchObject({ situacao: 'em_espera', responsavel_id: atendente.id });
  });

  it('desfazer: só quem finalizou ou acesso total (403 sem_permissao)', async () => {
    const { admin, contaId, conexao, conversa } = await cenario();
    const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    // Colega que ainda vê a conversa finalizada (ver_todas): o 403 é do desfazer, não da visibilidade.
    const colega = await amb.criarMembro(contaId, 'Supervisor', [conexao.id]);
    const c = `/api/conversas/${conversa.id}`;
    expect((await post(atendente, `${c}/assumir`)).status).toBe(200);
    const fin = await post(atendente, `${c}/finalizar`);
    expect(fin.status).toBe(200);
    const corpo = { atendimento_id: fin.body.atendimento_id };

    const alheio = await post(colega, `${c}/desfazer-finalizacao`, corpo);
    expect(alheio.status).toBe(403);
    expect(alheio.body.erro.codigo).toBe('sem_permissao');
    expect(await situacao(conversa.id)).toMatchObject({ situacao: 'finalizada' });

    expect((await post(admin, `${c}/desfazer-finalizacao`, corpo)).status).toBe(200);
    expect((await post(atendente, `${c}/finalizar`)).status).toBe(200);
    expect((await post(atendente, `${c}/desfazer-finalizacao`, corpo)).status).toBe(200);
    expect(await situacao(conversa.id)).toMatchObject({ situacao: 'aberta' });
  });

  it('finalizada ou arquivada sem responsável: só o último responsável, quem vê todas e admin (item 9b)', async () => {
    const { admin, contaId, conexao, conversa } = await cenario();
    const a = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    const b = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    const supervisor = await amb.criarMembro(contaId, 'Supervisor', [conexao.id]);
    const c = `/api/conversas/${conversa.id}`;
    const ultimo = async () =>
      (await amb.admin.from('conversas').select('ultimo_responsavel_id').eq('id', conversa.id).single()).data!
        .ultimo_responsavel_id;

    // Na fila, B vê (regra de sempre).
    expect((await amb.api(b).get(`${c}/mencionaveis`)).status).toBe(200);
    expect((await post(a, `${c}/assumir`)).status).toBe(200);
    expect((await post(a, `${c}/finalizar`)).status).toBe(200);
    expect(await ultimo()).toBe(a.id);

    expect((await post(b, `${c}/reabrir`)).status).toBe(404);
    expect((await amb.api(b).get(`${c}/mencionaveis`)).status).toBe(404);
    // Menção em nota segue a mesma regra: B não é mencionável.
    const mencionaveis = (await amb.api(a).get(`${c}/mencionaveis`)).body.usuarioIds as string[];
    expect(mencionaveis).toEqual(expect.arrayContaining([a.id, supervisor.id, admin.id]));
    expect(mencionaveis).not.toContain(b.id);
    const { data: viaRls } = await amb.clienteDe(b).from('conversas').select('id').eq('id', conversa.id);
    expect(viaRls).toEqual([]);

    expect((await post(supervisor, `${c}/arquivar`)).status).toBe(200);
    expect(await ultimo()).toBe(a.id);
    expect((await post(b, `${c}/desarquivar`)).status).toBe(404);
    expect((await post(a, `${c}/desarquivar`)).status).toBe(204);
    expect((await post(b, `${c}/reabrir`)).status).toBe(404);
    expect((await post(a, `${c}/reabrir`)).status).toBe(200);
    expect(await situacao(conversa.id)).toMatchObject({ situacao: 'aberta', responsavel_id: a.id });

    // Arquivar com responsável grava o último responsável; admin vê.
    expect((await post(a, `${c}/arquivar`)).status).toBe(200);
    expect(await ultimo()).toBe(a.id);
    expect((await post(b, `${c}/desarquivar`)).status).toBe(404);
    expect((await post(admin, `${c}/desarquivar`)).status).toBe(204);
  });

  it('arquivada: reagir dá 409 conversa_arquivada', async () => {
    const { admin, conversa } = await cenario();
    const { data: msg } = await amb.admin.from('mensagens').select('id').eq('conversa_id', conversa.id).limit(1).single();
    expect((await post(admin, `/api/conversas/${conversa.id}/arquivar`)).status).toBe(200);
    const r = await post(admin, `/api/mensagens/${msg!.id}/reacao`, { emoji: '👍' });
    expect(r.status).toBe(409);
    expect(r.body.erro.codigo).toBe('conversa_arquivada');
    expect(amb.fake.reacoes).toHaveLength(0);
  });

  it('POST /leads/:id/atendente: escolhe a conversa aberta ou em espera mais recente, não a finalizada', async () => {
    const { admin, contaId, funil, conexao, conversa } = await cenario();
    const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    // Segunda conversa do mesmo lead, por outro número, mais recente que a primeira; depois finalizada.
    const outro = await amb.criarConexao(admin, funil.id);
    await amb.webhook(outro.webhook, mensagemTexto(NUMERO, 'oi de novo'));
    const { data: recente } = await amb.admin
      .from('conversas')
      .select('id, lead_id')
      .eq('conexao_id', outro.conexao.id)
      .single();
    expect(recente!.lead_id).toBe(conversa.lead_id);
    expect((await post(admin, `/api/conversas/${recente!.id}/finalizar`)).status).toBe(200);

    const lead = `/api/leads/${conversa.lead_id}/atendente`;
    const r = await post(admin, lead, { usuario_id: atendente.id });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ conversa_id: conversa.id });
    expect(await situacao(conversa.id)).toMatchObject({ situacao: 'aberta', responsavel_id: atendente.id });
    expect(await situacao(recente!.id)).toMatchObject({ situacao: 'finalizada', responsavel_id: null });

    // Todas finalizadas: 409 com a dica de reabrir.
    expect((await post(admin, `/api/conversas/${conversa.id}/finalizar`)).status).toBe(200);
    const todas = await post(admin, lead, { usuario_id: atendente.id });
    expect(todas.status).toBe(409);
    expect(todas.body.erro).toEqual({ codigo: 'situacao_invalida', mensagem: 'Reabra a conversa para trocar o atendente.' });
  });

  it('POST /leads/:id/atendente: assumir, transferir, 403 sem transferir e 404 sem conversa visível', async () => {
    const { admin, contaId, conexao, conversa } = await cenario();
    const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    const colega = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    const semNumero = await amb.criarMembro(contaId, 'Atendente');
    const lead = `/api/leads/${conversa.lead_id}/atendente`;

    expect((await post(semNumero, lead, { usuario_id: semNumero.id })).status).toBe(404);
    expect((await post(atendente, lead, { usuario_id: 'x' })).status).toBe(422);

    // Assumir (conversa na fila).
    const assumiu = await post(atendente, lead, { usuario_id: atendente.id });
    expect(assumiu.status).toBe(200);
    expect(assumiu.body).toEqual({ conversa_id: conversa.id });
    expect(await situacao(conversa.id)).toMatchObject({ responsavel_id: atendente.id });
    // De novo: nada muda.
    expect((await post(atendente, lead, { usuario_id: atendente.id })).status).toBe(200);

    // Responsável transfere (podeTransferir); colega sem conversas.transferir não tira dele.
    expect((await post(colega, lead, { usuario_id: colega.id })).status).toBe(404); // não vê a conversa do outro
    expect((await post(atendente, lead, { usuario_id: semNumero.id })).status).toBe(422);
    expect((await post(atendente, lead, { usuario_id: colega.id })).status).toBe(200);
    expect(await situacao(conversa.id)).toMatchObject({ responsavel_id: colega.id });
    expect((await post(atendente, lead, { usuario_id: atendente.id })).status).toBe(404);

    // Admin transfere de volta.
    expect((await post(admin, lead, { usuario_id: atendente.id })).status).toBe(200);
    const ultimo = (await eventos(conversa.id)).filter((e) => e.tipo === 'atendente_alterado').at(-1);
    expect(ultimo).toMatchObject({ usuario_id: admin.id, dados: { responsavel_de: colega.id, responsavel_para: atendente.id } });

    // Supervisor sem o número não vê; com acesso, mas sem ser responsável e sem transferir: 403.
    const soVer = await amb.criarMembro(
      contaId,
      await amb.criarCargo(contaId, 'Vê todas', ['mensagens.ver', 'conversas.ver_todas']),
      [conexao.id],
    );
    expect((await post(soVer, lead, { usuario_id: soVer.id })).status).toBe(403);
  });

  // -------------------------------------------------------------------------
  // Automações
  // -------------------------------------------------------------------------

  async function publicar(
    admin: Usuario,
    nos: { id: string; tipo: string; config: Record<string, unknown> }[],
    nome = 'Fluxo',
    gatilho: Record<string, unknown> = { tipo: 'manual' },
  ) {
    const c = await amb.api(admin).post('/api/automacoes').send({ nome, gatilho });
    const todos = [{ id: 'gatilho', tipo: 'gatilho', config: gatilho }, ...nos].map((n) => ({ ...n, posicao: { x: 0, y: 0 } }));
    const ids = todos.map((n) => n.id);
    const arestas = ids.slice(1).map((destino, i) => ({ id: `a${i}`, origem: ids[i]!, saida: 'padrao', destino }));
    expect((await amb.api(admin).patch(`/api/automacoes/${c.body.id}`).send({ grafo: { nos: todos, arestas } })).status).toBe(200);
    const pub = await amb.api(admin).post(`/api/automacoes/${c.body.id}/publicar`);
    expect(pub.status, JSON.stringify(pub.body)).toBe(200);
    return c.body.id as string;
  }

  async function passos(automacaoId: string) {
    const { data } = await amb.admin
      .from('automacao_passos')
      .select('no_id, no_tipo, status, detalhe')
      .eq('automacao_id', automacaoId)
      .order('iniciado_em');
    return data!;
  }

  it('nó finalizar_atendimento: finaliza (ok) e, de novo, é pulado', async () => {
    const { admin, conversa } = await cenario();
    const id = await publicar(admin, [{ id: 'fim', tipo: 'finalizar_atendimento', config: {} }]);
    const disparar = () => amb.api(admin).post(`/api/leads/${conversa.lead_id}/automacoes/${id}/disparar`).send({ conversaId: conversa.id });

    expect((await disparar()).status).toBe(202);
    await amb.worker().executarVolta();
    expect(await situacao(conversa.id)).toMatchObject({ situacao: 'finalizada' });
    const [p1] = await passos(id);
    expect(p1).toMatchObject({ no_id: 'fim', no_tipo: 'finalizar_atendimento', status: 'ok' });
    expect(p1!.detalhe).toMatch(/^\d+$/);
    const fim = (await eventos(conversa.id)).find((e) => e.tipo === 'atendimento_finalizado');
    expect(fim?.usuario_id).toBeNull();

    expect((await disparar()).status).toBe(202);
    await amb.worker().executarVolta();
    expect((await passos(id)).at(-1)).toMatchObject({ status: 'pulado', detalhe: 'atendimento_nao_aberto' });
  });

  it('enviar mensagem em conversa arquivada: passo pulado com motivo conversa_arquivada', async () => {
    const { admin, conversa } = await cenario();
    const id = await publicar(admin, [{ id: 'env', tipo: 'enviar_mensagem', config: { tipo: 'texto', texto: 'oi', soHorarioComercial: false } }]);
    expect((await post(admin, `/api/conversas/${conversa.id}/arquivar`)).status).toBe(200);
    expect(
      (await amb.api(admin).post(`/api/leads/${conversa.lead_id}/automacoes/${id}/disparar`).send({ conversaId: conversa.id })).status,
    ).toBe(202);
    await amb.worker().executarVolta();
    expect(await passos(id)).toEqual([{ no_id: 'env', no_tipo: 'enviar_mensagem', status: 'pulado', detalhe: 'conversa_arquivada' }]);
    expect(amb.fake.enviosTexto).toEqual([]);
  });

  it('GET /automacoes/manuais: atendente sem automacoes.ver vê as ativas de gatilho manual', async () => {
    const { admin, contaId, conexao } = await cenario();
    const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
    const soVer = await amb.criarMembro(contaId, await amb.criarCargo(contaId, 'Só vê', ['mensagens.ver']), [conexao.id]);
    const manual = await publicar(admin, [{ id: 'fim', tipo: 'finalizar_atendimento', config: {} }], 'B manual');
    const pausada = await publicar(admin, [{ id: 'fim', tipo: 'finalizar_atendimento', config: {} }], 'A pausada');
    await amb.api(admin).post(`/api/automacoes/${pausada}/pausar`);
    await publicar(admin, [{ id: 'fim', tipo: 'finalizar_atendimento', config: {} }], 'C lead novo', { tipo: 'lead_novo' });
    const outro = await amb.api(admin).post('/api/automacoes').send({ nome: 'Rascunho', gatilho: { tipo: 'manual' } });
    expect(outro.status).toBe(201);

    const r = await amb.api(atendente).get('/api/automacoes/manuais');
    expect(r.status).toBe(200);
    expect(r.body).toEqual([{ id: manual, nome: 'B manual' }]);
    expect((await amb.api(soVer).get('/api/automacoes/manuais')).status).toBe(403);
    const outra = await amb.criarConta();
    expect((await amb.api(outra.admin).get('/api/automacoes/manuais')).body).toEqual([]);
  });
});
