import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DepsApp } from '../src/app.js';
import { ErroIa, type PedidoTexto, type ServicosIa } from '../src/ia/provedores.js';
import type { Logger } from '../src/log.js';
import { Ambiente, mensagemTexto } from './ambiente.js';

const NUMERO = '5511987654321';

/** Gemini e Groq simulados: registram os pedidos e devolvem o que o teste mandar. Nenhuma chamada real. */
class IaFalsa {
  pedidos: PedidoTexto[] = [];
  audios: { bytes: string; mime: string }[] = [];
  resposta: string | (() => never) = 'Olá! Tudo bem?';
  transcricao: string | (() => never) = 'quero saber o preço do plano';
  servicos(): ServicosIa {
    return {
      texto: async (p) => {
        this.pedidos.push(p);
        return typeof this.resposta === 'function' ? this.resposta() : this.resposta;
      },
      transcricao: async (audio, mime) => {
        this.audios.push({ bytes: audio.toString(), mime });
        return typeof this.transcricao === 'function' ? this.transcricao() : this.transcricao;
      },
    };
  }
}

/** Logger que guarda tudo, para provar que o conteúdo da conversa não vai para o log. */
function logEspiao() {
  const linhas: string[] = [];
  const guardar = (m: string, e?: Record<string, unknown>) => {
    linhas.push(JSON.stringify({ m, ...e }));
  };
  const log: Logger = { info: guardar, warn: guardar, error: guardar };
  return { linhas, log };
}

const audio = (id: string, fromMe = false) => ({
  event: 'messages.upsert',
  data: {
    key: { remoteJid: `${NUMERO}@s.whatsapp.net`, fromMe, id },
    message: { audioMessage: { mimetype: 'audio/ogg; codecs=opus' } },
    messageType: 'audioMessage',
  },
});

describe('IA no atendimento', () => {
  let amb: Ambiente;
  afterEach(async () => {
    await amb?.limpar();
  });

  async function cenario(extra: Partial<DepsApp> = {}, configurada = true) {
    const ia = new IaFalsa();
    const espiao = logEspiao();
    amb = new Ambiente({ log: espiao.log, ...(configurada ? { ia: ia.servicos() } : {}), ...extra });
    const base = await amb.criarConta();
    const { webhook } = await amb.criarConexao(base.admin, base.funil.id);
    await amb.webhook(webhook, mensagemTexto(NUMERO, 'Oi, vocês têm o plano anual?', { id: 'MSG-1' }));
    const { data: conversa } = await amb.admin.from('conversas').select('id').eq('conta_id', base.contaId).single();
    return { ...base, ia, webhook, conversaId: conversa!.id, logs: espiao.linhas };
  }

  describe('sem chave', () => {
    it('GET /api/ia diz que nada está configurado; Melhorar e Copiloto respondem 503', async () => {
      const { admin, contaId, conversaId } = await cenario({}, false);
      const status = await amb.api(admin).get('/api/ia');
      expect(status.status).toBe(200);
      expect(status.body).toEqual({ texto: false, transcricao: false, usosMelhorar: 0 });

      const m = await amb.api(admin).post('/api/ia/melhorar').send({ texto: 'oi', modo: 'corrigir' });
      expect(m.status).toBe(503);
      expect(m.body.erro).toEqual({ codigo: 'ia_nao_configurada', mensagem: 'IA não configurada.' });
      const s = await amb.api(admin).post(`/api/conversas/${conversaId}/sugestoes`);
      expect(s.status).toBe(503);
      // Nada foi contado.
      const { count } = await amb.admin.from('ia_usos').select('id', { count: 'exact', head: true }).eq('conta_id', contaId);
      expect(count).toBe(0);
    });

    it('áudio recebido não é transcrito e fica sem status', async () => {
      const { contaId, webhook } = await cenario({}, false);
      await amb.webhook(webhook, audio('AUD-SEM'));
      const { data } = await amb.admin.from('mensagens').select('transcricao, transcricao_status').eq('conta_id', contaId).eq('externo_id', 'AUD-SEM').single();
      expect(data).toEqual({ transcricao: null, transcricao_status: null });
    });
  });

  describe('Melhorar texto', () => {
    it('devolve o texto reescrito e limpo; o pedido leva o modo e o texto delimitado', async () => {
      const { admin, ia } = await cenario();
      ia.resposta = '"Olá, **Maria**! Tudo bem?"';
      const r = await amb.api(admin).post('/api/ia/melhorar').send({ texto: 'ola maria tudo bem', modo: 'simpatico' });
      expect(r.status).toBe(200);
      expect(r.body).toEqual({ texto: 'Olá, *Maria*! Tudo bem?' });
      expect(ia.pedidos[0]!.usuario).toBe('<texto>\nola maria tudo bem\n</texto>');
      expect(ia.pedidos[0]!.sistema).toMatch(/simpático/);

      const status = await amb.api(admin).get('/api/ia');
      expect(status.body).toMatchObject({ texto: true, transcricao: true, usosMelhorar: 1 });
    });

    it('original que começa com "Segue …:" não perde a primeira linha', async () => {
      const { admin, ia } = await cenario();
      ia.resposta = 'Segue o orçamento:\nR$ 1.200,00 em até 3x.';
      const r = await amb.api(admin).post('/api/ia/melhorar').send({ texto: 'segue o orçamento:\n1200 em 3x', modo: 'claro' });
      expect(r.status).toBe(200);
      expect(r.body.texto).toBe('Segue o orçamento:\nR$ 1.200,00 em até 3x.');
    });

    it('modo inválido e texto vazio: 422', async () => {
      const { admin } = await cenario();
      expect((await amb.api(admin).post('/api/ia/melhorar').send({ texto: 'oi', modo: 'poetico' })).status).toBe(422);
      expect((await amb.api(admin).post('/api/ia/melhorar').send({ texto: '  ', modo: 'claro' })).status).toBe(422);
    });

    it('reescrita que perde uma variável {{...}} é recusada', async () => {
      const { admin, ia } = await cenario();
      ia.resposta = 'Olá, Maria!';
      const r = await amb.api(admin).post('/api/ia/melhorar').send({ texto: 'oi {{nome}}', modo: 'claro' });
      expect(r.status).toBe(502);
      expect(r.body.erro.codigo).toBe('ia_resposta_invalida');
    });

    it('falha do provedor: 502 genérico, sem o texto no log', async () => {
      const { admin, ia, logs } = await cenario();
      ia.resposta = () => {
        throw new ErroIa('timeout', 'O provedor de IA não respondeu a tempo.');
      };
      const r = await amb.api(admin).post('/api/ia/melhorar').send({ texto: 'texto sigiloso do cliente', modo: 'corrigir' });
      expect(r.status).toBe(502);
      expect(r.body.erro.mensagem).toBe('A IA não respondeu agora. Tente de novo.');
      expect(logs.join('\n')).not.toContain('sigiloso');
      expect(logs.join('\n')).toContain('falha no provedor de IA');
    });

    it('cargo sem mensagens.enviar não usa: 403', async () => {
      const { contaId } = await cenario();
      const soVer = await amb.criarMembro(contaId, await amb.criarCargo(contaId, 'Só ver', ['mensagens.ver']));
      const r = await amb.api(soVer).post('/api/ia/melhorar').send({ texto: 'oi', modo: 'corrigir' });
      expect(r.status).toBe(403);
    });
  });

  describe('limites', () => {
    it('por minuto, por usuário: 429 com mensagem clara; outro usuário continua', async () => {
      const { admin, contaId, conversaId } = await cenario({ limitesIa: { porMinuto: 2 } });
      expect((await amb.api(admin).post('/api/ia/melhorar').send({ texto: 'oi', modo: 'corrigir' })).status).toBe(200);
      expect((await amb.api(admin).post(`/api/conversas/${conversaId}/sugestoes`)).status).not.toBe(429);
      const r = await amb.api(admin).post('/api/ia/melhorar').send({ texto: 'oi', modo: 'corrigir' });
      expect(r.status).toBe(429);
      expect(r.body.erro.codigo).toBe('ia_limite_minuto');

      const outro = await amb.criarMembro(contaId, 'Administrador');
      expect((await amb.api(outro).post('/api/ia/melhorar').send({ texto: 'oi', modo: 'corrigir' })).status).toBe(200);
    });

    it('por dia, por empresa, somando Melhorar e Copiloto', async () => {
      const { admin, conversaId, ia } = await cenario({ limitesIa: { porDia: 2 } });
      ia.resposta = '{"sugestoes": ["Temos sim!"]}';
      expect((await amb.api(admin).post(`/api/conversas/${conversaId}/sugestoes`)).status).toBe(200);
      ia.resposta = 'Oi';
      expect((await amb.api(admin).post('/api/ia/melhorar').send({ texto: 'oi', modo: 'corrigir' })).status).toBe(200);

      const r = await amb.api(admin).post('/api/ia/melhorar').send({ texto: 'oi', modo: 'corrigir' });
      expect(r.status).toBe(429);
      expect(r.body.erro).toEqual({ codigo: 'ia_limite_diario', mensagem: 'Limite diário de IA atingido, volta amanhã.' });
    });

    it('500 transcrições no dia não bloqueiam o Melhorar (cotas separadas)', async () => {
      const { admin, contaId, conversaId } = await cenario();
      // 500 transcrições de hoje, direto no banco (cota cheia da transcrição).
      const linhas = Array.from({ length: 500 }, () => ({ conta_id: contaId, conversa_id: conversaId, tipo: 'transcricao' as const }));
      const { error } = await amb.admin.from('ia_usos').insert(linhas);
      expect(error).toBeNull();
      const r = await amb.api(admin).post('/api/ia/melhorar').send({ texto: 'oi', modo: 'corrigir' });
      expect(r.status).toBe(200);
    });

    it('transcrição: cota diária da empresa estourada → status limite, sem chamar o provedor', async () => {
      const { contaId, webhook, ia } = await cenario({ limitesIa: { transcricaoPorDia: 1 } });
      await amb.webhook(webhook, audio('AUD-LIM-1'));
      await amb.webhook(webhook, mensagemTexto('5511900001111', 'oi', { id: 'OUTRO-1' }));
      await amb.webhook(webhook, {
        ...audio('AUD-LIM-2'),
        data: { ...audio('AUD-LIM-2').data, key: { remoteJid: '5511900001111@s.whatsapp.net', fromMe: false, id: 'AUD-LIM-2' } },
      });
      expect(ia.audios).toHaveLength(1);
      const { data } = await amb.admin.from('mensagens').select('externo_id, transcricao_status').eq('conta_id', contaId).in('externo_id', ['AUD-LIM-1', 'AUD-LIM-2']).order('externo_id');
      expect(data).toEqual([
        { externo_id: 'AUD-LIM-1', transcricao_status: 'pronta' },
        { externo_id: 'AUD-LIM-2', transcricao_status: 'limite' },
      ]);
    });

    it('transcrição: cota por conversa estourada → status limite; a cota dos atendentes não é tocada', async () => {
      const { admin, contaId, webhook, ia } = await cenario({ limitesIa: { transcricaoPorConversa: 2, porDia: 1 } });
      for (const id of ['AUD-C-1', 'AUD-C-2', 'AUD-C-3']) await amb.webhook(webhook, audio(id));
      expect(ia.audios).toHaveLength(2);
      const { data } = await amb.admin.from('mensagens').select('transcricao_status').eq('conta_id', contaId).eq('externo_id', 'AUD-C-3').single();
      expect(data!.transcricao_status).toBe('limite');
      expect((await amb.api(admin).post('/api/ia/melhorar').send({ texto: 'oi', modo: 'corrigir' })).status).toBe(200);
    });
  });

  describe('Copiloto', () => {
    it('3 sugestões a partir das últimas mensagens, com mídia como rótulo e a transcrição do áudio', async () => {
      const { admin, conversaId, webhook, ia, logs } = await cenario();
      await amb.webhook(webhook, audio('AUD-COP'));
      await amb.webhook(webhook, {
        event: 'messages.upsert',
        data: {
          key: { remoteJid: `${NUMERO}@s.whatsapp.net`, fromMe: false, id: 'IMG-COP' },
          message: { imageMessage: { mimetype: 'image/png', caption: 'esse modelo' } },
          messageType: 'imageMessage',
        },
      });
      ia.resposta = '```json\n{"sugestoes": ["Temos sim! **Quer** os valores?", "Um momento, vou verificar.", "Qual modelo te interessa?", "Extra"]}\n```';
      const r = await amb.api(admin).post(`/api/conversas/${conversaId}/sugestoes`);
      expect(r.status).toBe(200);
      expect(r.body).toEqual({
        sugestoes: ['Temos sim! *Quer* os valores?', 'Um momento, vou verificar.', 'Qual modelo te interessa?'],
      });
      const pedido = ia.pedidos.at(-1)!;
      expect(pedido.json).toBe(true);
      expect(pedido.usuario).toBe(
        [
          '<conversa>',
          'Cliente: Oi, vocês têm o plano anual?',
          'Cliente: [áudio] quero saber o preço do plano',
          'Cliente: [imagem] esse modelo',
          '</conversa>',
        ].join('\n'),
      );
      // Nada da conversa vai para o log.
      expect(logs.join('\n')).not.toMatch(/plano anual|preço do plano|esse modelo/);
    });

    it('lê só as 20 mensagens mais recentes', async () => {
      const { admin, conversaId, webhook, ia } = await cenario();
      for (let i = 1; i <= 21; i++) await amb.webhook(webhook, mensagemTexto(NUMERO, `mensagem ${i}`, { id: `M-${i}` }));
      ia.resposta = '["ok"]';
      await amb.api(admin).post(`/api/conversas/${conversaId}/sugestoes`);
      const linhas = ia.pedidos.at(-1)!.usuario.split('\n').slice(1, -1);
      expect(linhas).toHaveLength(20);
      expect(linhas[0]).toBe('Cliente: mensagem 2');
      expect(linhas.at(-1)).toBe('Cliente: mensagem 21');
    });

    it('resposta sem sugestão válida: 502; conversa que o membro não vê: 404', async () => {
      const { admin, contaId, conversaId, ia } = await cenario();
      ia.resposta = 'desculpe, não sei';
      expect((await amb.api(admin).post(`/api/conversas/${conversaId}/sugestoes`)).status).toBe(502);

      const atendente = await amb.criarMembro(contaId, 'Atendente');
      expect((await amb.api(atendente).post(`/api/conversas/${conversaId}/sugestoes`)).status).toBe(404);
    });
  });

  describe('transcrição', () => {
    it('áudio recebido é transcrito em segundo plano e gravado na mensagem', async () => {
      const { contaId, webhook, ia, logs } = await cenario();
      ia.transcricao = '  quero saber o preço do plano  ';
      const r = await amb.webhook(webhook, audio('AUD-OK'));
      expect(r.status).toBe(200);
      expect(ia.audios).toEqual([{ bytes: 'audio-falso', mime: 'audio/ogg' }]);
      const { data } = await amb.admin.from('mensagens').select('transcricao, transcricao_status').eq('conta_id', contaId).eq('externo_id', 'AUD-OK').single();
      expect(data).toEqual({ transcricao: 'quero saber o preço do plano', transcricao_status: 'pronta' });
      expect(logs.join('\n')).not.toContain('preço');
      const { data: usos } = await amb.admin.from('ia_usos').select('tipo, usuario_id, conversa_id').eq('conta_id', contaId);
      expect(usos).toEqual([{ tipo: 'transcricao', usuario_id: null, conversa_id: expect.any(String) }]);
    });

    it('o webhook responde antes da transcrição terminar', async () => {
      let liberar!: () => void;
      const { webhook, ia } = await cenario();
      const servicos = ia.servicos();
      amb.deps.ia.transcricao = async (a, m) => {
        await new Promise<void>((r) => (liberar = r));
        return servicos.transcricao!(a, m);
      };
      const { default: request } = await import('supertest');
      const r = await request(amb.app).post(webhook).send(audio('AUD-FUNDO'));
      expect(r.status).toBe(200);
      // Mídia e transcrição ainda na fila de fundo.
      const ate = Date.now() + 5000;
      while (!liberar && Date.now() < ate) await new Promise((res) => setTimeout(res, 20));
      liberar();
      await amb.aguardarTarefas();
      expect(ia.audios).toHaveLength(1);
    });

    it('falha do provedor: status erro, sem conteúdo no log', async () => {
      const { contaId, webhook, ia } = await cenario();
      ia.transcricao = () => {
        throw new ErroIa('http', 'O provedor de transcrição respondeu 500.', 500);
      };
      await amb.webhook(webhook, audio('AUD-ERRO'));
      const { data } = await amb.admin.from('mensagens').select('transcricao, transcricao_status').eq('conta_id', contaId).eq('externo_id', 'AUD-ERRO').single();
      expect(data).toEqual({ transcricao: null, transcricao_status: 'erro' });
    });

    it('falha da RPC do limite: status erro (não fica preso em pendente) e não chama o provedor', async () => {
      const { contaId, webhook, ia } = await cenario();
      const rpcOriginal = amb.admin.rpc.bind(amb.admin);
      const espiao = vi.spyOn(amb.admin, 'rpc').mockImplementation(((nome: string, ...resto: unknown[]) =>
        nome === 'consumir_uso_transcricao'
          ? Promise.resolve({ data: null, error: { code: 'XX000', message: 'falha simulada' } })
          : (rpcOriginal as (...a: unknown[]) => unknown)(nome, ...resto)) as never);
      try {
        await amb.webhook(webhook, audio('AUD-RPC'));
      } finally {
        espiao.mockRestore();
      }
      expect(ia.audios).toHaveLength(0);
      const { data } = await amb.admin.from('mensagens').select('transcricao, transcricao_status').eq('conta_id', contaId).eq('externo_id', 'AUD-RPC').single();
      expect(data).toEqual({ transcricao: null, transcricao_status: 'erro' });
    });

    it('transcrição guarda o texto como veio (sem tirar "Segue …:" nem mexer em formatação)', async () => {
      const { contaId, webhook, ia } = await cenario();
      ia.transcricao = 'Segue o orçamento: **mil** reais';
      await amb.webhook(webhook, audio('AUD-TXT'));
      const { data } = await amb.admin.from('mensagens').select('transcricao').eq('conta_id', contaId).eq('externo_id', 'AUD-TXT').single();
      expect(data!.transcricao).toBe('Segue o orçamento: **mil** reais');
    });

    it('áudio enviado pelo celular (fromMe) não é transcrito', async () => {
      const { contaId, webhook, ia } = await cenario();
      await amb.webhook(webhook, audio('AUD-MEU', true));
      expect(ia.audios).toHaveLength(0);
      const { data } = await amb.admin.from('mensagens').select('transcricao_status').eq('conta_id', contaId).eq('externo_id', 'AUD-MEU').single();
      expect(data!.transcricao_status).toBeNull();
    });
  });
});
