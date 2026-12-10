import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ERRO_DESCONECTADO, executarCicloAgendadas, processarAgendada } from '../src/agendadas.js';
import { Ambiente, mensagemTexto, type Usuario } from './ambiente.js';

const NUMERO = '5511987654321';
const MINUTO = 60_000;

function reacao(alvoId: string, emoji: string, fromMe = false, numero = NUMERO) {
  return {
    event: 'messages.upsert',
    data: {
      key: { remoteJid: `${numero}@s.whatsapp.net`, fromMe, id: `REACAO-${Math.random()}` },
      message: { reactionMessage: { text: emoji, key: { id: alvoId } } },
      messageType: 'reactionMessage',
    },
  };
}

describe('envio avançado', () => {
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
    await amb.webhook(webhook, mensagemTexto(NUMERO, 'oi', { id: 'LEAD-1' }));
    const { data: conversa } = await amb.admin.from('conversas').select('*').eq('conta_id', base.contaId).single();
    return { ...base, webhook, conexao, conversa: conversa! };
  }

  /** Liga a regra de assinatura da conta (o que o cargo com acesso total faz em Configurações › Empresa). */
  async function ligarAssinatura(contaId: string) {
    const { error } = await amb.admin.from('contas').update({ assinatura_padrao: true }).eq('id', contaId);
    if (error) throw error;
  }

  describe('assinatura', () => {
    it('perfil, assinatura padrão da conta (só admin) e nome de assinatura do membro', async () => {
      const { admin, contaId, conexao } = await cenario();
      const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);

      const perfil = await amb.api(atendente).get('/api/eu/perfil');
      expect(perfil.status).toBe(200);
      expect(perfil.body).toMatchObject({
        usuarioId: atendente.id,
        contaId,
        cargo: { nome: 'Atendente', acessoTotal: false },
        nome: 'Membro Teste',
        nomeAssinatura: null,
        assinatura: 'Membro Teste',
        assinaturaPadrao: false,
      });

      const mudou = await amb.api(atendente).patch('/api/eu/perfil').send({ nomeAssinatura: '  Ana  ' });
      expect(mudou.status).toBe(200);
      expect(mudou.body).toMatchObject({ nomeAssinatura: 'Ana', assinatura: 'Ana' });
      expect((await amb.api(atendente).patch('/api/eu/perfil').send({ nomeAssinatura: 'A*na' })).status).toBe(422);
      expect((await amb.api(atendente).patch('/api/eu/perfil').send({ nomeAssinatura: '' })).body.nomeAssinatura).toBeNull();

      expect((await amb.api(atendente).patch('/api/conta').send({ assinaturaPadrao: true })).status).toBe(403);
      const conta = await amb.api(admin).patch('/api/conta').send({ assinaturaPadrao: true });
      expect(conta.status).toBe(200);
      expect(conta.body).toMatchObject({ id: contaId, assinaturaPadrao: true });
      expect((await amb.api(admin).patch('/api/conta').send({ assinaturaPadrao: 'sim' })).status).toBe(422);

      // O front lê os dois campos pela RLS.
      const { data: contaRls } = await amb.clienteDe(atendente).from('contas').select('assinatura_padrao').single();
      expect(contaRls).toEqual({ assinatura_padrao: true });
      const { data: eu } = await amb
        .clienteDe(atendente)
        .from('membros')
        .select('nome_assinatura')
        .eq('usuario_id', atendente.id)
        .single();
      expect(eu).toEqual({ nome_assinatura: null });
    });

    it('texto assinado pela regra da conta: prefixo vai ao WhatsApp, o banco guarda o texto sem ele', async () => {
      const { admin, contaId, conversa, conexao } = await cenario();
      const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
      await amb.api(atendente).patch('/api/eu/perfil').send({ nomeAssinatura: 'Ana' });

      // Regra desligada: nada sai assinado, nem pedindo `assinar: true` (campo do cliente ignorado).
      const desligada = await amb
        .api(atendente)
        .post(`/api/conversas/${conversa.id}/mensagens`)
        .send({ texto: 'Bom dia!', assinar: true });
      expect(desligada.status).toBe(201);
      expect(desligada.body).toMatchObject({ texto: 'Bom dia!', assinatura: null, status: 'enviada' });
      expect(amb.fake.enviosTexto.at(-1)).toEqual({ numero: NUMERO, texto: 'Bom dia!' });

      // Regra ligada: tudo sai assinado, nem pedindo `assinar: false`.
      await amb.api(admin).patch('/api/conta').send({ assinaturaPadrao: true });
      const ligada = await amb.api(atendente).post(`/api/conversas/${conversa.id}/mensagens`).send({ texto: 'b', assinar: false });
      expect(ligada.body).toMatchObject({ texto: 'b', assinatura: 'Ana' });
      expect(amb.fake.enviosTexto.at(-1)!.texto).toBe('*Ana:*\nb');
      const semCampo = await amb.api(atendente).post(`/api/conversas/${conversa.id}/mensagens`).send({ texto: 'c' });
      expect(semCampo.body.assinatura).toBe('Ana');
      expect(amb.fake.enviosTexto.at(-1)!.texto).toBe('*Ana:*\nc');
    });

    it('mídia: assinatura na legenda (legenda vazia fica só o prefixo); áudio não assina', async () => {
      const { admin, contaId, conversa } = await cenario();
      await ligarAssinatura(contaId);
      const img = await amb
        .api(admin)
        .post(`/api/conversas/${conversa.id}/midia`)
        .field('tipo', 'imagem')
        .field('legenda', 'veja')
        .field('assinar', 'true')
        .attach('arquivo', Buffer.from('png-falso'), { filename: 'foto.png', contentType: 'image/png' });
      expect(img.status).toBe(201);
      expect(img.body).toMatchObject({ texto: 'veja', assinatura: 'Admin Teste' });
      expect(amb.fake.enviosMidia.at(-1)!.midia.legenda).toBe('*Admin Teste:*\nveja');

      const video = await amb
        .api(admin)
        .post(`/api/conversas/${conversa.id}/midia`)
        .field('tipo', 'video')
        .field('assinar', 'true')
        .attach('arquivo', Buffer.from('mp4-falso'), { filename: 'v.mp4', contentType: 'video/mp4' });
      expect(video.status).toBe(201);
      expect(video.body).toMatchObject({ tipo: 'video', texto: null, assinatura: 'Admin Teste' });
      expect(amb.fake.enviosMidia.at(-1)!.midia).toMatchObject({ tipo: 'video', legenda: '*Admin Teste:*' });

      const audio = await amb
        .api(admin)
        .post(`/api/conversas/${conversa.id}/midia`)
        .field('tipo', 'audio')
        .field('assinar', 'true')
        .attach('arquivo', Buffer.from('ogg'), { filename: 'a.ogg', contentType: 'audio/ogg' });
      expect(audio.body).toMatchObject({ tipo: 'audio', assinatura: null });
    });

    it('eco assinado de envio que ficou pendente (timeout) é conciliado, sem duplicar', async () => {
      const { admin, contaId, conversa, webhook } = await cenario();
      await ligarAssinatura(contaId);
      amb.fake.falharEnvio = true;
      amb.fake.tipoFalha = 'timeout';
      const r = await amb.api(admin).post(`/api/conversas/${conversa.id}/mensagens`).send({ texto: 'linha 1', assinar: true });
      expect(r.body).toMatchObject({ status: 'pendente', externo_id: null, texto: 'linha 1' });

      await amb.webhook(webhook, mensagemTexto(NUMERO, '*Admin Teste:*\nlinha 1', { id: 'ECO-ASSINADO', fromMe: true }));
      const { data: msgs } = await amb.admin
        .from('mensagens')
        .select('id, origem, status, externo_id, texto, assinatura')
        .eq('conversa_id', conversa.id)
        .eq('direcao', 'saida');
      expect(msgs).toEqual([
        { id: r.body.id, origem: 'crm', status: 'enviada', externo_id: 'ECO-ASSINADO', texto: 'linha 1', assinatura: 'Admin Teste' },
      ]);
    });

    it('eco assinado que chega antes da confirmação: fica uma mensagem só', async () => {
      const { admin, contaId, conversa, webhook } = await cenario();
      await ligarAssinatura(contaId);
      amb.fake.antesDeConfirmar = async (externoId, numero, texto) => {
        await amb.webhook(webhook, mensagemTexto(numero, texto, { id: externoId, fromMe: true }));
      };
      const r = await amb.api(admin).post(`/api/conversas/${conversa.id}/mensagens`).send({ texto: 'rápido', assinar: true });
      expect(amb.fake.enviosTexto.at(-1)!.texto).toBe('*Admin Teste:*\nrápido');
      const { data: msgs } = await amb.admin
        .from('mensagens')
        .select('origem, texto, externo_id')
        .eq('conversa_id', conversa.id)
        .eq('direcao', 'saida');
      expect(msgs).toEqual([{ origem: 'crm', texto: 'rápido', externo_id: r.body.externo_id }]);
    });
  });

  describe('reações', () => {
    it('recebida: grava, troca e remove; não mexe em não lidas, prévia, funil nem movimentos', async () => {
      const { admin, contaId, conversa, webhook, funil } = await cenario();
      const enviada = await amb.api(admin).post(`/api/conversas/${conversa.id}/mensagens`).send({ texto: 'proposta' });
      const { data: lead } = await amb.admin.from('leads').select('id').eq('conta_id', contaId).single();
      const ganho = funil.etapas.find((e) => e.tipo === 'ganho')!;
      await amb.api(admin).post(`/api/leads/${lead!.id}/mover`).send({ etapaId: ganho.id });

      const antesConversa = (await amb.admin.from('conversas').select('*').eq('id', conversa.id).single()).data!;
      const contar = async (t: 'mensagens' | 'lead_movimentos') =>
        (await amb.admin.from(t).select('id', { count: 'exact', head: true }).eq('conta_id', contaId)).count;
      const antesMsgs = await contar('mensagens');
      const antesMovs = await contar('lead_movimentos');
      const contarEventos = async () =>
        (await amb.admin.from('automacao_eventos').select('id', { count: 'exact', head: true }).eq('conta_id', contaId)).count;
      const antesEventos = await contarEventos();

      expect((await amb.webhook(webhook, reacao(enviada.body.externo_id, '👍'))).status).toBe(200);
      await amb.webhook(webhook, reacao(enviada.body.externo_id, '❤️'));
      const { data: reacoes } = await amb.admin.from('mensagem_reacoes').select('*').eq('mensagem_id', enviada.body.id);
      expect(reacoes).toEqual([
        expect.objectContaining({ autor: 'lead', usuario_id: null, emoji: '❤️', conversa_id: conversa.id, conta_id: contaId }),
      ]);

      const depoisConversa = (await amb.admin.from('conversas').select('*').eq('id', conversa.id).single()).data!;
      expect(depoisConversa).toEqual(antesConversa);
      expect(await contar('mensagens')).toBe(antesMsgs);
      expect(await contar('lead_movimentos')).toBe(antesMovs);
      expect((await amb.admin.from('leads').select('etapa_id').eq('id', lead!.id).single()).data!.etapa_id).toBe(ganho.id);

      await amb.webhook(webhook, reacao(enviada.body.externo_id, ''));
      const { count } = await amb.admin
        .from('mensagem_reacoes')
        .select('id', { count: 'exact', head: true })
        .eq('mensagem_id', enviada.body.id);
      expect(count).toBe(0);
      // Reação não é mensagem: não gera evento de automação (nem mensagem_recebida, nem movimento).
      expect(await contarEventos()).toBe(antesEventos);
    });

    it('recebida do celular (fromMe) vira autor usuario sem usuario_id; mensagem desconhecida é ignorada', async () => {
      const { contaId, webhook } = await cenario();
      const { data: msg } = await amb.admin.from('mensagens').select('id').eq('externo_id', 'LEAD-1').eq('conta_id', contaId).single();
      await amb.webhook(webhook, reacao('LEAD-1', '😂', true));
      const { data: r } = await amb.admin.from('mensagem_reacoes').select('autor, usuario_id, emoji').eq('mensagem_id', msg!.id);
      expect(r).toEqual([{ autor: 'usuario', usuario_id: null, emoji: '😂' }]);

      const desconhecida = await amb.webhook(webhook, reacao('NAO-EXISTE', '👍'));
      expect(desconhecida.status).toBe(200);
      const { count } = await amb.admin.from('mensagem_reacoes').select('id', { count: 'exact', head: true }).eq('conta_id', contaId);
      expect(count).toBe(1);
    });

    it('enviada: chama a Evolution, grava a do usuário, o eco mantém quem reagiu e emoji vazio remove', async () => {
      const { contaId, conexao, webhook } = await cenario();
      const atendente = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
      const { data: msg } = await amb.admin.from('mensagens').select('id').eq('externo_id', 'LEAD-1').eq('conta_id', contaId).single();

      const r = await amb.api(atendente).post(`/api/mensagens/${msg!.id}/reacao`).send({ emoji: '👍🏽' });
      expect(r.status).toBe(200);
      expect(r.body.reacao).toMatchObject({ autor: 'usuario', usuario_id: atendente.id, emoji: '👍🏽' });
      expect(amb.fake.reacoes).toEqual([{ alvo: { numero: NUMERO, fromMe: false, externoId: 'LEAD-1' }, emoji: '👍🏽' }]);

      await amb.webhook(webhook, reacao('LEAD-1', '👍🏽', true));
      const { data: depoisEco } = await amb.admin.from('mensagem_reacoes').select('autor, usuario_id').eq('mensagem_id', msg!.id);
      expect(depoisEco).toEqual([{ autor: 'usuario', usuario_id: atendente.id }]);

      // A RLS deixa o atendente ver a reação da conversa que ele vê.
      const { data: rls } = await amb.clienteDe(atendente).from('mensagem_reacoes').select('emoji');
      expect(rls).toEqual([{ emoji: '👍🏽' }]);

      const remover = await amb.api(atendente).post(`/api/mensagens/${msg!.id}/reacao`).send({ emoji: '' });
      expect(remover.status).toBe(200);
      expect(remover.body).toEqual({ reacao: null });
      expect(amb.fake.reacoes.at(-1)).toMatchObject({ emoji: '' });
      const { count } = await amb.admin.from('mensagem_reacoes').select('id', { count: 'exact', head: true }).eq('mensagem_id', msg!.id);
      expect(count).toBe(0);
    });

    it('enviada: 404 sem ver a conversa ou de outra conta, 409 sem externo_id, 422 se não é emoji', async () => {
      const { admin, contaId, conversa } = await cenario();
      const { data: msg } = await amb.admin.from('mensagens').select('id').eq('externo_id', 'LEAD-1').eq('conta_id', contaId).single();
      const semAcesso = await amb.criarMembro(contaId, 'Atendente');
      expect((await amb.api(semAcesso).post(`/api/mensagens/${msg!.id}/reacao`).send({ emoji: '👍' })).status).toBe(404);

      const outra = await amb.criarConta();
      expect((await amb.api(outra.admin).post(`/api/mensagens/${msg!.id}/reacao`).send({ emoji: '👍' })).status).toBe(404);
      const { data: rlsOutra } = await amb.clienteDe(outra.admin).from('mensagem_reacoes').select('id');
      expect(rlsOutra).toEqual([]);

      expect((await amb.api(admin).post(`/api/mensagens/${msg!.id}/reacao`).send({ emoji: 'oi' })).status).toBe(422);

      amb.fake.falharEnvio = true;
      amb.fake.tipoFalha = 'timeout';
      const pendente = await amb.api(admin).post(`/api/conversas/${conversa.id}/mensagens`).send({ texto: 'sem id' });
      amb.fake.falharEnvio = false;
      const r = await amb.api(admin).post(`/api/mensagens/${pendente.body.id}/reacao`).send({ emoji: '👍' });
      expect(r.status).toBe(409);
      expect(r.body.erro.codigo).toBe('mensagem_sem_id');
      expect(amb.fake.reacoes).toHaveLength(0);
    });
  });

  describe('responder com citação', () => {
    function respostaDoLead(texto: string, citadoId: string, previa: string, id = `CIT-${Math.random()}`) {
      const corpo = mensagemTexto(NUMERO, texto, { id });
      return {
        ...corpo,
        data: {
          ...corpo.data,
          message: {
            extendedTextMessage: {
              text: texto,
              contextInfo: { stanzaId: citadoId, participant: `${NUMERO}@s.whatsapp.net`, quotedMessage: { conversation: previa } },
            },
          },
          messageType: 'extendedTextMessage',
        },
      };
    }

    it('texto e mídia com respondeA mandam a citação ao provedor e gravam a referência; reenvio mantém', async () => {
      const { admin, contaId, conversa } = await cenario();
      const { data: original } = await amb.admin
        .from('mensagens')
        .select('id')
        .eq('conversa_id', conversa.id)
        .eq('externo_id', 'LEAD-1')
        .single();

      const r = await amb
        .api(admin)
        .post(`/api/conversas/${conversa.id}/mensagens`)
        .send({ texto: 'respondendo', respondeA: original!.id });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ responde_a_id: original!.id, citacao_externo_id: 'LEAD-1', citacao_previa: 'oi' });
      expect(amb.fake.enviosTexto.at(-1)).toEqual({
        numero: NUMERO,
        texto: 'respondendo',
        citacao: { externoId: 'LEAD-1', fromMe: false, texto: 'oi' },
      });

      // Citar a própria mensagem enviada (assinada): fromMe e o texto com o prefixo, como o lead recebeu.
      await ligarAssinatura(contaId);
      const assinada = await amb.api(admin).post(`/api/conversas/${conversa.id}/mensagens`).send({ texto: 'primeira' });
      const img = await amb
        .api(admin)
        .post(`/api/conversas/${conversa.id}/midia`)
        .field('tipo', 'imagem')
        .field('legenda', 'veja')
        .field('respondeA', assinada.body.id)
        .attach('arquivo', Buffer.from('png-falso'), { filename: 'foto.png', contentType: 'image/png' });
      expect(img.status).toBe(201);
      expect(img.body.responde_a_id).toBe(assinada.body.id);
      expect(amb.fake.enviosMidia.at(-1)!.citacao).toEqual({
        externoId: assinada.body.externo_id,
        fromMe: true,
        texto: '*Admin Teste:*\nprimeira',
      });

      // Falha e "Tentar de novo": a citação vai de novo.
      amb.fake.falharEnvio = true;
      const falhou = await amb
        .api(admin)
        .post(`/api/conversas/${conversa.id}/mensagens`)
        .send({ texto: 'de novo', respondeA: original!.id });
      expect(falhou.body.status).toBe('falhou');
      amb.fake.falharEnvio = false;
      const reenvio = await amb.api(admin).post(`/api/mensagens/${falhou.body.id}/reenviar`);
      expect(reenvio.status).toBe(200);
      expect(reenvio.body).toMatchObject({ status: 'enviada', responde_a_id: original!.id });
      expect(amb.fake.enviosTexto.at(-1)!.citacao).toEqual({ externoId: 'LEAD-1', fromMe: false, texto: 'oi' });
    });

    it('422 citacao_invalida: outra conversa, outra conta, sem externo_id ou inexistente', async () => {
      const { admin, conversa, webhook } = await cenario();
      await amb.webhook(webhook, mensagemTexto('5511900001111', 'outro lead', { id: 'OUTRO-1' }));
      const { data: deOutra } = await amb.admin.from('mensagens').select('id').eq('externo_id', 'OUTRO-1').single();

      const outraConta = await amb.criarConta();
      const { webhook: webhookB } = await amb.criarConexao(outraConta.admin, outraConta.funil.id);
      await amb.webhook(webhookB, mensagemTexto(NUMERO, 'conta B', { id: 'B-1' }));
      const { data: daOutraConta } = await amb.admin.from('mensagens').select('id').eq('externo_id', 'B-1').single();

      amb.fake.tipoFalha = 'timeout';
      amb.fake.falharEnvio = true;
      const pendente = await amb.api(admin).post(`/api/conversas/${conversa.id}/mensagens`).send({ texto: 'sem id' });
      expect(pendente.body.externo_id).toBeNull();
      amb.fake.falharEnvio = false;

      const enviosAntes = amb.fake.enviosTexto.length;
      for (const respondeA of [deOutra!.id, daOutraConta!.id, pendente.body.id, '00000000-0000-4000-8000-000000000000']) {
        const r = await amb.api(admin).post(`/api/conversas/${conversa.id}/mensagens`).send({ texto: 'x', respondeA });
        expect(r.status).toBe(422);
        expect(r.body.erro.codigo).toBe('citacao_invalida');
        const m = await amb
          .api(admin)
          .post(`/api/conversas/${conversa.id}/midia`)
          .field('tipo', 'documento')
          .field('respondeA', respondeA)
          .attach('arquivo', Buffer.from('%PDF'), { filename: 'a.pdf', contentType: 'application/pdf' });
        expect(m.status).toBe(422);
        expect(m.body.erro.codigo).toBe('citacao_invalida');
      }
      expect(amb.fake.enviosTexto.length).toBe(enviosAntes);
    });

    it('webhook com contextInfo resolve responde_a_id; citação de fora do CRM guarda só a prévia', async () => {
      const { conversa, webhook } = await cenario();
      await amb.webhook(webhook, respostaDoLead('sim, esse', 'LEAD-1', 'oi', 'RESP-1'));
      const { data: resp } = await amb.admin
        .from('mensagens')
        .select('texto, responde_a_id, citacao_externo_id, citacao_previa')
        .eq('externo_id', 'RESP-1')
        .single();
      const { data: original } = await amb.admin.from('mensagens').select('id').eq('externo_id', 'LEAD-1').single();
      expect(resp).toEqual({ texto: 'sim, esse', responde_a_id: original!.id, citacao_externo_id: 'LEAD-1', citacao_previa: 'oi' });

      await amb.webhook(webhook, respostaDoLead('e aquela?', 'ANTIGA-FORA-DO-CRM', 'mensagem de antes', 'RESP-2'));
      const { data: fora } = await amb.admin
        .from('mensagens')
        .select('responde_a_id, citacao_externo_id, citacao_previa, conversa_id')
        .eq('externo_id', 'RESP-2')
        .single();
      expect(fora).toEqual({
        responde_a_id: null,
        citacao_externo_id: 'ANTIGA-FORA-DO-CRM',
        citacao_previa: 'mensagem de antes',
        conversa_id: conversa.id,
      });
    });
  });

  describe('agendamento', () => {
    const daqui = (ms: number) => new Date(Date.now() + ms).toISOString();

    async function agendarTexto(u: Usuario, conversaId: string, corpo: Record<string, unknown> = {}) {
      return amb
        .api(u)
        .post(`/api/conversas/${conversaId}/agendadas`)
        .send({ texto: 'lembrete', agendadaPara: daqui(5 * MINUTO), ...corpo });
    }

    it('cria texto e mídia; valida horário, arquivo e visibilidade', async () => {
      const { admin, contaId, conversa } = await cenario();
      // `assinar` do cliente é ignorado: a coluna registra a regra da conta (desligada).
      const r = await agendarTexto(admin, conversa.id, { assinar: true });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({
        conversa_id: conversa.id,
        usuario_id: admin.id,
        tipo: 'texto',
        texto: 'lembrete',
        assinar: false,
        status: 'pendente',
        mensagem_id: null,
      });
      await ligarAssinatura(contaId);
      expect((await agendarTexto(admin, conversa.id, { assinar: false })).body.assinar).toBe(true);

      expect((await agendarTexto(admin, conversa.id, { agendadaPara: daqui(-2 * MINUTO) })).status).toBe(422);
      expect((await agendarTexto(admin, conversa.id, { agendadaPara: daqui(-30_000) })).status).toBe(201);
      expect((await agendarTexto(admin, conversa.id, { agendadaPara: daqui(366 * 24 * 60 * MINUTO) })).status).toBe(422);
      expect((await agendarTexto(admin, conversa.id, { agendadaPara: 'amanhã' })).status).toBe(422);
      expect((await agendarTexto(admin, conversa.id, { texto: '' })).status).toBe(422);

      const img = await amb
        .api(admin)
        .post(`/api/conversas/${conversa.id}/agendadas`)
        .field('tipo', 'imagem')
        .field('legenda', 'promo')
        .field('agendadaPara', daqui(10 * MINUTO))
        .field('assinar', 'true')
        .attach('arquivo', Buffer.from('png-falso'), { filename: 'promo.png', contentType: 'image/png' });
      expect(img.status).toBe(201);
      expect(img.body).toMatchObject({ tipo: 'imagem', texto: 'promo', midia_mime: 'image/png', midia_nome: 'promo.png', assinar: true });
      const audio = await amb
        .api(admin)
        .post(`/api/conversas/${conversa.id}/agendadas`)
        .field('tipo', 'audio')
        .field('agendadaPara', daqui(10 * MINUTO))
        .attach('arquivo', Buffer.from('ogg'), { filename: 'a.ogg', contentType: 'audio/ogg' });
      expect(audio.body).toMatchObject({ tipo: 'audio', assinar: false });
      expect(img.body.midia_path).toMatch(new RegExp(`^${contaId}/${conversa.id}/.+\\.png$`));
      const { data: arquivo } = await amb.admin.storage.from('midias').download(img.body.midia_path);
      expect(Buffer.from(await arquivo!.arrayBuffer()).toString()).toBe('png-falso');

      const semArquivo = await amb
        .api(admin)
        .post(`/api/conversas/${conversa.id}/agendadas`)
        .send({ tipo: 'imagem', agendadaPara: daqui(MINUTO * 5) });
      expect(semArquivo.status).toBe(422);
      const svg = await amb
        .api(admin)
        .post(`/api/conversas/${conversa.id}/agendadas`)
        .field('tipo', 'imagem')
        .field('agendadaPara', daqui(10 * MINUTO))
        .attach('arquivo', Buffer.from('<svg/>'), { filename: 'x.svg', contentType: 'image/svg+xml' });
      expect(svg.status).toBe(422);

      const semAcesso = await amb.criarMembro(contaId, 'Atendente');
      expect((await agendarTexto(semAcesso, conversa.id)).status).toBe(404);
      const outra = await amb.criarConta();
      expect((await agendarTexto(outra.admin, conversa.id)).status).toBe(404);
      const { data: rlsOutra } = await amb.clienteDe(outra.admin).from('mensagens_agendadas').select('id');
      expect(rlsOutra).toEqual([]);
      const { data: rlsSemAcesso } = await amb.clienteDe(semAcesso).from('mensagens_agendadas').select('id');
      expect(rlsSemAcesso).toEqual([]);
    });

    it('editar só o autor; cancelar e enviar agora: autor ou admin (403), só pendente (409), 404 de outra conta', async () => {
      const { admin, contaId, conexao, conversa } = await cenario();
      const autor = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
      const colega = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
      const a = (await agendarTexto(autor, conversa.id)).body;

      // O colega vê a conversa (e a agendada), mas não muda o que não é dele.
      const { data: rlsColega } = await amb.clienteDe(colega).from('mensagens_agendadas').select('id');
      expect(rlsColega).toEqual([{ id: a.id }]);
      const editaColega = await amb.api(colega).patch(`/api/agendadas/${a.id}`).send({ texto: 'x' });
      expect(editaColega.status).toBe(403);
      expect(editaColega.body.erro.codigo).toBe('agendada_de_outro');
      expect((await amb.api(colega).delete(`/api/agendadas/${a.id}`)).status).toBe(403);
      expect((await amb.api(colega).post(`/api/agendadas/${a.id}/enviar-agora`)).status).toBe(403);

      const outra = await amb.criarConta();
      expect((await amb.api(outra.admin).patch(`/api/agendadas/${a.id}`).send({ texto: 'x' })).status).toBe(404);

      const novoHorario = daqui(2 * 60 * MINUTO);
      const editada = await amb
        .api(autor)
        .patch(`/api/agendadas/${a.id}`)
        .send({ texto: 'lembrete novo', agendadaPara: novoHorario, assinar: true });
      expect(editada.status).toBe(200);
      // `assinar` do cliente é ignorado na edição também.
      expect(editada.body).toMatchObject({ texto: 'lembrete novo', assinar: false });
      const soAssinar = await amb.api(autor).patch(`/api/agendadas/${a.id}`).send({ assinar: true });
      expect(soAssinar.status).toBe(200);
      expect(soAssinar.body).toMatchObject({ texto: 'lembrete novo', assinar: false });
      expect(new Date(editada.body.agendada_para).toISOString()).toBe(novoHorario);
      expect((await amb.api(autor).patch(`/api/agendadas/${a.id}`).send({ texto: null })).status).toBe(422);
      expect((await amb.api(autor).patch(`/api/agendadas/${a.id}`).send({})).status).toBe(422);
      expect((await amb.api(autor).patch(`/api/agendadas/${a.id}`).send({ agendadaPara: daqui(-5 * MINUTO) })).status).toBe(422);

      // Admin cancela e envia agora a agendada de outro, mas não edita texto, assinatura nem horário.
      for (const corpo of [{ texto: 'do admin' }, { assinar: false }, { agendadaPara: daqui(3 * 60 * MINUTO) }]) {
        const r = await amb.api(admin).patch(`/api/agendadas/${a.id}`).send(corpo);
        expect(r.status).toBe(403);
        expect(r.body.erro.codigo).toBe('agendada_de_outro');
      }
      const { data: intacta } = await amb.admin.from('mensagens_agendadas').select('texto, assinar').eq('id', a.id).single();
      expect(intacta).toEqual({ texto: 'lembrete novo', assinar: false });

      const cancelada = await amb.api(admin).delete(`/api/agendadas/${a.id}`);
      expect(cancelada.status).toBe(200);
      expect(cancelada.body.status).toBe('cancelada');
      expect((await amb.api(autor).patch(`/api/agendadas/${a.id}`).send({ texto: 'x' })).status).toBe(409);
      expect((await amb.api(autor).delete(`/api/agendadas/${a.id}`)).status).toBe(409);
      expect((await amb.api(autor).post(`/api/agendadas/${a.id}/enviar-agora`)).status).toBe(409);
      expect(amb.fake.enviosTexto).toHaveLength(0);
    });

    it('cancelar remove a mídia do bucket', async () => {
      const { admin, conversa } = await cenario();
      const doc = await amb
        .api(admin)
        .post(`/api/conversas/${conversa.id}/agendadas`)
        .field('tipo', 'documento')
        .field('agendadaPara', daqui(10 * MINUTO))
        .attach('arquivo', Buffer.from('pdf-falso'), { filename: 'contrato.pdf', contentType: 'application/pdf' });
      expect(doc.status).toBe(201);
      expect((await amb.api(admin).delete(`/api/agendadas/${doc.body.id}`)).status).toBe(200);
      const { error } = await amb.admin.storage.from('midias').download(doc.body.midia_path);
      expect(error).toBeTruthy();
    });

    it('enviar agora: envia com quem agendou e a assinatura dele', async () => {
      const { admin, contaId, conexao, conversa } = await cenario();
      const autor = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
      await amb.api(autor).patch('/api/eu/perfil').send({ nomeAssinatura: 'Bia' });
      // Agendada com a regra desligada; ligada antes do envio: vale a regra da hora do envio.
      const a = (await agendarTexto(autor, conversa.id, { texto: 'agora vai' })).body;
      expect(a.assinar).toBe(false);
      await ligarAssinatura(contaId);

      const r = await amb.api(admin).post(`/api/agendadas/${a.id}/enviar-agora`);
      expect(r.status).toBe(200);
      expect(r.body.agendada).toMatchObject({ id: a.id, status: 'enviada', erro: null, mensagem_id: r.body.mensagem.id });
      expect(r.body.mensagem).toMatchObject({
        status: 'enviada',
        enviado_por: autor.id,
        texto: 'agora vai',
        assinatura: 'Bia',
      });
      expect(amb.fake.enviosTexto.at(-1)).toEqual({ numero: NUMERO, texto: '*Bia:*\nagora vai' });
      expect((await amb.api(admin).post(`/api/agendadas/${a.id}/enviar-agora`)).status).toBe(409);
    });
  });

  describe('agendador', () => {
    it('envia só as vencidas no relógio informado (mídia baixada do storage) e não pega de novo', async () => {
      const { admin, contaId, conversa } = await cenario();
      const deps = depsDe(amb);
      const daqui5 = new Date(Date.now() + 5 * MINUTO).toISOString();
      const t = (await amb.api(admin).post(`/api/conversas/${conversa.id}/agendadas`).send({ texto: 'vencida', agendadaPara: daqui5 }))
        .body;
      const img = (
        await amb
          .api(admin)
          .post(`/api/conversas/${conversa.id}/agendadas`)
          .field('tipo', 'imagem')
          .field('agendadaPara', daqui5)
          .field('assinar', 'true')
          .attach('arquivo', Buffer.from('png-agendado'), { filename: 'p.png', contentType: 'image/png' })
      ).body;
      const futura = (
        await amb
          .api(admin)
          .post(`/api/conversas/${conversa.id}/agendadas`)
          .send({ texto: 'futura', agendadaPara: new Date(Date.now() + 60 * MINUTO).toISOString() })
      ).body;

      // Agora: nada venceu.
      expect(await executarCicloAgendadas(deps, { contaId })).toEqual({ enviadas: 0, falhas: 0, recuperadas: 0 });

      const relogio = () => new Date(Date.now() + 6 * MINUTO);
      expect(await executarCicloAgendadas(deps, { contaId, agora: relogio })).toEqual({ enviadas: 2, falhas: 0, recuperadas: 0 });
      expect(amb.fake.enviosTexto.map((e) => e.texto)).toEqual(['vencida']);
      // Regra da conta desligada: nada assinado, nem a imagem que pediu `assinar` (campo ignorado).
      expect(amb.fake.enviosMidia[0]!.midia).toMatchObject({ tipo: 'imagem', legenda: null });
      expect(Buffer.from(amb.fake.enviosMidia[0]!.midia.base64, 'base64').toString()).toBe('png-agendado');

      const { data: linhas } = await amb.admin
        .from('mensagens_agendadas')
        .select('id, status, mensagem_id')
        .eq('conta_id', contaId)
        .order('agendada_para');
      const porId = new Map(linhas!.map((l) => [l.id, l]));
      expect(porId.get(t.id)).toMatchObject({ status: 'enviada', mensagem_id: expect.any(String) });
      expect(porId.get(img.id)).toMatchObject({ status: 'enviada', mensagem_id: expect.any(String) });
      expect(porId.get(futura.id)).toMatchObject({ status: 'pendente', mensagem_id: null });
      const { data: msg } = await amb.admin.from('mensagens').select('*').eq('id', porId.get(t.id)!.mensagem_id!).single();
      expect(msg).toMatchObject({ origem: 'crm', status: 'enviada', enviado_por: admin.id, texto: 'vencida' });
      // Agendada enviada é um envio do CRM como outro qualquer: saída não gera evento de automação; só a
      // mensagem do lead (LEAD-1) gerou mensagem_recebida.
      const { data: eventos } = await amb.admin
        .from('automacao_eventos')
        .select('tipo, dados')
        .eq('conta_id', contaId)
        .eq('tipo', 'mensagem_recebida');
      expect(eventos).toHaveLength(1);
      expect((eventos![0]!.dados as { mensagem_id: string }).mensagem_id).not.toBe(msg!.id);

      expect(await executarCicloAgendadas(deps, { contaId, agora: relogio })).toEqual({ enviadas: 0, falhas: 0, recuperadas: 0 });
      expect(amb.fake.enviosTexto).toHaveLength(1);
    });

    it('falha da Evolution: agendada e mensagem falham, sem nova tentativa automática', async () => {
      const { admin, contaId, conversa } = await cenario();
      const deps = depsDe(amb);
      const a = (
        await amb
          .api(admin)
          .post(`/api/conversas/${conversa.id}/agendadas`)
          .send({ texto: 'vai falhar', agendadaPara: new Date(Date.now() + 2 * MINUTO).toISOString() })
      ).body;
      amb.fake.falharEnvio = true;
      const relogio = () => new Date(Date.now() + 3 * MINUTO);
      expect(await executarCicloAgendadas(deps, { contaId, agora: relogio })).toEqual({ enviadas: 0, falhas: 1, recuperadas: 0 });

      const { data: ag } = await amb.admin.from('mensagens_agendadas').select('*').eq('id', a.id).single();
      expect(ag).toMatchObject({ status: 'falhou', erro: 'A Evolution respondeu 500.' });
      const { data: msg } = await amb.admin.from('mensagens').select('*').eq('id', ag!.mensagem_id!).single();
      expect(msg).toMatchObject({ status: 'falhou', origem: 'crm', texto: 'vai falhar' });

      amb.fake.falharEnvio = false;
      await executarCicloAgendadas(deps, { contaId, agora: () => new Date(Date.now() + 10 * MINUTO) });
      expect(amb.fake.enviosTexto).toHaveLength(0);
      // O "Tentar de novo" de sempre funciona na mensagem criada.
      expect((await amb.api(admin).post(`/api/mensagens/${msg!.id}/reenviar`)).body.status).toBe('enviada');
    });

    it('número desconectado: falha sem chamar a Evolution', async () => {
      const { admin, contaId, conversa, conexao } = await cenario();
      const deps = depsDe(amb);
      const a = (
        await amb
          .api(admin)
          .post(`/api/conversas/${conversa.id}/agendadas`)
          .send({ texto: 'desconectado', agendadaPara: new Date(Date.now() + 2 * MINUTO).toISOString() })
      ).body;
      await amb.admin.from('conexoes').update({ status: 'desconectado' }).eq('id', conexao.id);
      await executarCicloAgendadas(deps, { contaId, agora: () => new Date(Date.now() + 3 * MINUTO) });
      const { data: ag } = await amb.admin.from('mensagens_agendadas').select('status, erro, mensagem_id').eq('id', a.id).single();
      expect(ag).toMatchObject({ status: 'falhou', erro: ERRO_DESCONECTADO });
      const { data: msg } = await amb.admin.from('mensagens').select('status, erro').eq('id', ag!.mensagem_id!).single();
      expect(msg).toEqual({ status: 'falhou', erro: ERRO_DESCONECTADO });
      expect(amb.fake.enviosTexto).toHaveLength(0);
    });

    /** Agendada criada pela API e já reservada (status 'enviando'), como o ciclo a entrega ao processarAgendada. */
    async function reservar(id: string) {
      const { data, error } = await amb.admin
        .from('mensagens_agendadas')
        .update({ status: 'enviando', tentado_em: new Date().toISOString() })
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw error;
      return data;
    }

    async function contarMensagens(contaId: string) {
      const { count } = await amb.admin.from('mensagens').select('id', { count: 'exact', head: true }).eq('conta_id', contaId);
      return count ?? 0;
    }

    it('processarAgendada: autor perdeu mensagens.enviar depois de agendar → falhou, sem mensagem criada', async () => {
      const { contaId, conexao, conversa } = await cenario();
      const autor = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
      const r = await amb
        .api(autor)
        .post(`/api/conversas/${conversa.id}/agendadas`)
        .send({ texto: 'sem permissão', agendadaPara: new Date(Date.now() + 5 * MINUTO).toISOString() });
      expect(r.status).toBe(201);
      const soVer = await amb.criarCargo(contaId, 'Só ver', ['mensagens.ver']);
      await amb.admin.from('membros').update({ cargo_id: soVer }).eq('usuario_id', autor.id);
      const antes = await contarMensagens(contaId);

      const resultado = await processarAgendada(depsDe(amb), await reservar(r.body.id));
      expect(resultado.mensagem).toBeNull();
      expect(resultado.agendada).toMatchObject({
        id: r.body.id,
        status: 'falhou',
        erro: 'Quem agendou não tem mais acesso a esta conversa.',
        mensagem_id: null,
      });
      expect(await contarMensagens(contaId)).toBe(antes);
      expect(amb.fake.enviosTexto).toHaveLength(0);
    });

    it('falhou sem criar mensagem: a mídia da agendada sai do bucket', async () => {
      const { contaId, conexao, conversa } = await cenario();
      const autor = await amb.criarMembro(contaId, 'Atendente', [conexao.id]);
      const doc = await amb
        .api(autor)
        .post(`/api/conversas/${conversa.id}/agendadas`)
        .field('tipo', 'documento')
        .field('agendadaPara', new Date(Date.now() + 5 * MINUTO).toISOString())
        .attach('arquivo', Buffer.from('pdf-orfao'), { filename: 'orfao.pdf', contentType: 'application/pdf' });
      expect(doc.status).toBe(201);
      expect((await amb.admin.storage.from('midias').download(doc.body.midia_path)).error).toBeNull();
      // O autor deixou de ver a conversa (perdeu a conexão).
      await amb.admin.from('usuario_conexoes').delete().eq('usuario_id', autor.id);

      const resultado = await processarAgendada(depsDe(amb), await reservar(doc.body.id));
      expect(resultado).toMatchObject({ mensagem: null, agendada: { status: 'falhou', mensagem_id: null } });
      expect((await amb.admin.storage.from('midias').download(doc.body.midia_path)).error).toBeTruthy();
      expect(amb.fake.enviosMidia).toHaveLength(0);
    });

    it('presa em enviando há mais de 10 min vira falhou; com menos, fica', async () => {
      const { admin, contaId, conversa } = await cenario();
      const deps = depsDe(amb);
      const criar = async () =>
        (
          await amb
            .api(admin)
            .post(`/api/conversas/${conversa.id}/agendadas`)
            .send({ texto: 'presa', agendadaPara: new Date(Date.now() + 2 * MINUTO).toISOString() })
        ).body as { id: string };
      const velha = await criar();
      const recente = await criar();
      const agora = Date.now();
      await amb.admin
        .from('mensagens_agendadas')
        .update({ status: 'enviando', tentado_em: new Date(agora - 11 * MINUTO).toISOString() })
        .eq('id', velha.id);
      await amb.admin
        .from('mensagens_agendadas')
        .update({ status: 'enviando', tentado_em: new Date(agora - 5 * MINUTO).toISOString() })
        .eq('id', recente.id);

      expect(await executarCicloAgendadas(deps, { contaId, agora: () => new Date(agora) })).toEqual({
        enviadas: 0,
        falhas: 0,
        recuperadas: 1,
      });
      const { data } = await amb.admin.from('mensagens_agendadas').select('id, status, erro').in('id', [velha.id, recente.id]);
      const porId = new Map(data!.map((l) => [l.id, l]));
      expect(porId.get(velha.id)).toMatchObject({ status: 'falhou', erro: expect.stringContaining('interrompido') });
      expect(porId.get(recente.id)).toMatchObject({ status: 'enviando' });
      expect(amb.fake.enviosTexto).toHaveLength(0);
    });

    it('desligando: as reservadas que faltam voltam para pendente', async () => {
      const { admin, contaId, conversa } = await cenario();
      const deps = depsDe(amb);
      for (const texto of ['um', 'dois']) {
        await amb
          .api(admin)
          .post(`/api/conversas/${conversa.id}/agendadas`)
          .send({ texto, agendadaPara: new Date(Date.now() + 2 * MINUTO).toISOString() });
      }
      let enviadas = 0;
      const r = await executarCicloAgendadas(deps, {
        contaId,
        agora: () => new Date(Date.now() + 3 * MINUTO),
        parando: () => enviadas++ > 0,
      });
      expect(r.enviadas).toBe(1);
      const { data } = await amb.admin.from('mensagens_agendadas').select('status, tentado_em').eq('conversa_id', conversa.id);
      expect(data!.map((l) => l.status).sort()).toEqual(['enviada', 'pendente']);
      expect(data!.find((l) => l.status === 'pendente')!.tentado_em).toBeNull();
    });
  });
});

/** Deps do agendador com o mesmo banco, provedor falso e cripto do app do Ambiente. */
function depsDe(amb: Ambiente) {
  return amb.deps;
}
