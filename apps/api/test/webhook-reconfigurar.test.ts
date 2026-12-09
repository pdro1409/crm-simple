import { afterEach, describe, expect, it } from 'vitest';
import { sha256 } from '../src/cripto.js';
import { reaplicarWebhooks } from '../src/reaplicar-webhooks.js';
import { criarProvedorEvolution, type FetchEvolution } from '../src/whatsapp/evolution.js';
import { Ambiente, mensagemTexto, resolverTeste } from './ambiente.js';

const EVENTOS = ['MESSAGES_UPSERT', 'MESSAGES_UPDATE', 'MESSAGES_EDITED', 'MESSAGES_DELETE', 'CONNECTION_UPDATE', 'CALL'];

/** Evolution falsa no nível do fetch: o provedor real monta o corpo do /webhook/set. */
function evolutionFalsa() {
  const chamadas: { metodo: string; caminho: string; apikey: string | undefined; corpo: Record<string, unknown> | undefined }[] = [];
  let falharWebhook = false;
  const f: FetchEvolution = async (url, init) => {
    const caminho = new URL(url).pathname;
    chamadas.push({ metodo: init.method, caminho, apikey: init.headers.apikey, corpo: init.body ? JSON.parse(init.body) : undefined });
    if (caminho.startsWith('/webhook/set') && falharWebhook) return new Response('{}', { status: 500 });
    const corpo = caminho.startsWith('/instance/connectionState') ? { instance: { state: 'open' } } : {};
    return new Response(JSON.stringify(corpo), { status: 200 });
  };
  return {
    chamadas,
    falhar: (v: boolean) => {
      falharWebhook = v;
    },
    webhooks: () => chamadas.filter((c) => c.caminho.startsWith('/webhook/set')),
    fabrica: (dados: Parameters<typeof criarProvedorEvolution>[0]) => criarProvedorEvolution(dados, { fetchImpl: f, resolver: resolverTeste }),
  };
}

const webhookDe = (corpo: Record<string, unknown> | undefined) => (corpo?.webhook ?? {}) as { url: string; events: string[]; headers: Record<string, string> };

describe('reconfiguração do webhook (eventos novos em conexões existentes)', () => {
  let amb: Ambiente;
  afterEach(async () => {
    await amb.limpar();
  });

  async function criar(evo: ReturnType<typeof evolutionFalsa>) {
    const { admin, contaId, funil } = await amb.criarConta();
    const r = await amb.api(admin).post('/api/conexoes').send({
      nome: 'WhatsApp Loja',
      evolutionUrl: 'https://evolution.example.test',
      instancia: `loja-${contaId.slice(0, 8)}`,
      token: 'token-de-teste-1234',
      funilEntradaId: funil.id,
    });
    expect(r.status).toBe(201);
    return { admin, contaId, conexaoId: r.body.id as string, webhookCriacao: webhookDe(evo.webhooks().at(-1)!.corpo) };
  }

  async function hash(conexaoId: string) {
    const { data } = await amb.admin.from('conexao_segredos').select('webhook_token_hash').eq('conexao_id', conexaoId).single();
    return data!.webhook_token_hash;
  }

  it('PATCH sem token reaplica o webhook com o token guardado e a lista nova de eventos', async () => {
    const evo = evolutionFalsa();
    amb = new Ambiente({ provedor: evo.fabrica });
    const { admin, conexaoId, webhookCriacao } = await criar(evo);
    const antes = evo.webhooks().length;

    const r = await amb.api(admin).patch(`/api/conexoes/${conexaoId}`).send({ nome: 'Novo nome' });
    expect(r.status).toBe(200);
    expect(r.body.nome).toBe('Novo nome');
    const novas = evo.webhooks().slice(antes);
    expect(novas).toHaveLength(1);
    // O token da Evolution guardado (decifrado no servidor) e a lista de eventos atual.
    expect(novas[0]!.apikey).toBe('token-de-teste-1234');
    const cfg = webhookDe(novas[0]!.corpo);
    expect(cfg.events).toEqual(EVENTOS);
    expect(cfg.events).toEqual(expect.arrayContaining(['CALL', 'MESSAGES_EDITED', 'MESSAGES_DELETE']));

    // Token do webhook novo: o hash gravado é o dele; o velho deixa de valer.
    const tokenNovo = new URL(cfg.url).searchParams.get('token')!;
    expect(cfg.headers['x-webhook-token']).toBe(tokenNovo);
    expect(await hash(conexaoId)).toBe(sha256(tokenNovo));
    const caminhoVelho = new URL(webhookCriacao.url);
    expect((await amb.webhook(`${caminhoVelho.pathname}${caminhoVelho.search}`, mensagemTexto('5511987654321', 'oi'))).status).toBe(401);
    const caminhoNovo = new URL(cfg.url);
    expect((await amb.webhook(`${caminhoNovo.pathname}${caminhoNovo.search}`, mensagemTexto('5511987654321', 'oi'))).status).toBe(200);

    // Corpo vazio também reaplica (sem mudar nada além do token do webhook).
    expect((await amb.api(admin).patch(`/api/conexoes/${conexaoId}`).send({})).status).toBe(200);
    expect(evo.webhooks().length).toBe(antes + 2);
  });

  it('PATCH sem token com a Evolution recusando: 422 e nada gravado', async () => {
    const evo = evolutionFalsa();
    amb = new Ambiente({ provedor: evo.fabrica });
    const { admin, conexaoId } = await criar(evo);
    const hashAntes = await hash(conexaoId);
    evo.falhar(true);
    const r = await amb.api(admin).patch(`/api/conexoes/${conexaoId}`).send({ nome: 'Não grava' });
    expect(r.status).toBe(422);
    expect(r.body.erro.codigo).toBe('webhook_nao_configurado');
    const { data } = await amb.admin.from('conexoes').select('nome').eq('id', conexaoId).single();
    expect(data!.nome).toBe('WhatsApp Loja');
    expect(await hash(conexaoId)).toBe(hashAntes);
  });

  it('reaplicarWebhooks: reconfigura as conexões de todas as contas; rodar de novo também funciona', async () => {
    const evo = evolutionFalsa();
    amb = new Ambiente({ provedor: evo.fabrica });
    const a = await criar(evo);
    const b = await criar(evo);
    const hashes = [await hash(a.conexaoId), await hash(b.conexaoId)];

    for (let rodada = 0; rodada < 2; rodada++) {
      const antes = evo.webhooks().length;
      const r = await reaplicarWebhooks(amb.deps);
      // Conexões de outros testes (com outra chave de cifra) podem falhar; as destas contas não.
      expect(r.falhas.map((f) => f.conexaoId)).not.toContain(a.conexaoId);
      expect(r.falhas.map((f) => f.conexaoId)).not.toContain(b.conexaoId);
      const novas = evo.webhooks().slice(antes);
      for (const c of [a, b]) {
        const daConexao = novas.filter((w) => webhookDe(w.corpo).url.includes(c.conexaoId));
        expect(daConexao).toHaveLength(1);
        expect(webhookDe(daConexao[0]!.corpo).events).toEqual(EVENTOS);
        const token = new URL(webhookDe(daConexao[0]!.corpo).url).searchParams.get('token')!;
        expect(await hash(c.conexaoId)).toBe(sha256(token));
      }
    }
    expect(await hash(a.conexaoId)).not.toBe(hashes[0]);
    expect(await hash(b.conexaoId)).not.toBe(hashes[1]);
  });
});
