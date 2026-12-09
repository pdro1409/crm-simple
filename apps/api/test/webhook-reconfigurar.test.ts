import { afterEach, describe, expect, it } from 'vitest';
import { sha256 } from '../src/cripto.js';
import type { Supabase } from '../src/db/cliente.js';
import type { Logger } from '../src/log.js';
import { reaplicarWebhooks } from '../src/reaplicar-webhooks.js';
import { reconfigurarWebhook } from '../src/whatsapp/conexao.js';
import { criarProvedorEvolution, type FetchEvolution } from '../src/whatsapp/evolution.js';
import { Ambiente, mensagemTexto, resolverTeste } from './ambiente.js';

const EVENTOS = ['MESSAGES_UPSERT', 'MESSAGES_UPDATE', 'MESSAGES_EDITED', 'MESSAGES_DELETE', 'CONNECTION_UPDATE', 'CALL'];

/** Evolution falsa no nível do fetch: o provedor real monta o corpo do /webhook/set. */
function evolutionFalsa() {
  const chamadas: { metodo: string; caminho: string; apikey: string | undefined; corpo: Record<string, unknown> | undefined }[] = [];
  let falharWebhook = false;
  let fora = false;
  let aoWebhook: (() => Promise<void>) | undefined;
  const f: FetchEvolution = async (url, init) => {
    const caminho = new URL(url).pathname;
    chamadas.push({ metodo: init.method, caminho, apikey: init.headers.apikey, corpo: init.body ? JSON.parse(init.body) : undefined });
    if (fora) throw new TypeError('fetch failed');
    if (caminho.startsWith('/webhook/set') && falharWebhook) return new Response('{}', { status: 500 });
    if (caminho.startsWith('/webhook/set') && aoWebhook) await aoWebhook();
    const corpo = caminho.startsWith('/instance/connectionState') ? { instance: { state: 'open' } } : {};
    return new Response(JSON.stringify(corpo), { status: 200 });
  };
  return {
    chamadas,
    falhar: (v: boolean) => {
      falharWebhook = v;
    },
    /** Evolution inacessível: toda chamada falha na rede. */
    foraDoAr: (v: boolean) => {
      fora = v;
    },
    /** Roda durante o /webhook/set, antes de a Evolution responder (simula outra reconfiguração no meio). */
    duranteWebhook: (f: (() => Promise<void>) | undefined) => {
      aoWebhook = f;
    },
    webhooks: () => chamadas.filter((c) => c.caminho.startsWith('/webhook/set')),
    fabrica: (dados: Parameters<typeof criarProvedorEvolution>[0]) => criarProvedorEvolution(dados, { fetchImpl: f, resolver: resolverTeste }),
  };
}

function logEspiao() {
  const linhas: { nivel: string; msg: string }[] = [];
  const log: Logger = {
    info: (msg) => linhas.push({ nivel: 'info', msg }),
    warn: (msg) => linhas.push({ nivel: 'warn', msg }),
    error: (msg) => linhas.push({ nivel: 'error', msg }),
  };
  return { log, linhas };
}

/** Cliente em que o update do hash do webhook em conexao_segredos falha (o resto passa direto). */
function comFalhaAoGravarHash(real: Supabase): Supabase {
  const falha = {
    eq: () => falha,
    select: () => falha,
    then(resolver: (r: unknown) => void) {
      resolver({ data: null, error: { code: 'XX000', message: 'falha simulada' } });
    },
  };
  return new Proxy(real, {
    get(alvo, prop, receptor) {
      if (prop !== 'from') {
        const v = Reflect.get(alvo, prop, receptor);
        return typeof v === 'function' ? v.bind(alvo) : v;
      }
      return (tabela: string) => {
        const q = alvo.from(tabela as never);
        if (tabela !== 'conexao_segredos') return q;
        return new Proxy(q, {
          get(t, p, r) {
            if (p === 'update') {
              return (valores: Record<string, unknown>) =>
                'webhook_token_hash' in valores ? falha : (t as { update: (v: unknown) => unknown }).update(valores);
            }
            const v = Reflect.get(t, p, r);
            return typeof v === 'function' ? v.bind(t) : v;
          },
        });
      };
    },
  });
}

const webhookDe = (corpo: Record<string, unknown> | undefined) => (corpo?.webhook ?? {}) as { url: string; events: string[]; headers: Record<string, string> };

describe('reconfiguração do webhook (eventos novos em conexões existentes, pelo script)', () => {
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

  it('PATCH só com nome ou funil não fala com a Evolution e grava, mesmo com ela fora do ar', async () => {
    const evo = evolutionFalsa();
    amb = new Ambiente({ provedor: evo.fabrica });
    const { admin, contaId, conexaoId } = await criar(evo);
    const hashAntes = await hash(conexaoId);
    const chamadasAntes = evo.chamadas.length;
    evo.foraDoAr(true);

    const r = await amb.api(admin).patch(`/api/conexoes/${conexaoId}`).send({ nome: 'Novo nome' });
    expect(r.status).toBe(200);
    expect(r.body.nome).toBe('Novo nome');
    const { data } = await amb.admin.from('conexoes').select('nome').eq('id', conexaoId).single();
    expect(data!.nome).toBe('Novo nome');

    const { data: outro } = await amb.admin.from('funis').insert({ conta_id: contaId, nome: 'Outro funil', posicao: 2 }).select('id').single();
    const f = await amb.api(admin).patch(`/api/conexoes/${conexaoId}`).send({ funilEntradaId: outro!.id });
    expect(f.status).toBe(200);
    expect(f.body.funil_entrada_id).toBe(outro!.id);
    expect((await amb.api(admin).patch(`/api/conexoes/${conexaoId}`).send({})).status).toBe(200);

    // Nenhuma chamada à Evolution (nem /webhook/set) e o token do webhook continua o mesmo.
    expect(evo.chamadas.length).toBe(chamadasAntes);
    expect(await hash(conexaoId)).toBe(hashAntes);
  });

  it('PATCH com token: Evolution recusando → 422 webhook_nao_configurado; fora do ar → 422 evolution_inacessivel', async () => {
    const evo = evolutionFalsa();
    amb = new Ambiente({ provedor: evo.fabrica });
    const { admin, conexaoId } = await criar(evo);
    const hashAntes = await hash(conexaoId);

    evo.falhar(true);
    const recusou = await amb.api(admin).patch(`/api/conexoes/${conexaoId}`).send({ nome: 'Não grava', token: 'token-de-teste-5678' });
    expect(recusou.status).toBe(422);
    expect(recusou.body.erro).toMatchObject({ codigo: 'webhook_nao_configurado', mensagem: 'A Evolution recusou a configuração do webhook.' });
    evo.falhar(false);

    // Fora do ar já no teste de estado (antes do /webhook/set): também é "inacessível", não "recusou".
    evo.foraDoAr(true);
    const fora = await amb.api(admin).patch(`/api/conexoes/${conexaoId}`).send({ nome: 'Não grava', token: 'token-de-teste-5678' });
    expect(fora.status).toBe(422);
    expect(fora.body.erro.codigo).toBe('evolution_inacessivel');
    expect(fora.body.erro.mensagem).not.toMatch(/recusou/);

    const { data } = await amb.admin.from('conexoes').select('nome').eq('id', conexaoId).single();
    expect(data!.nome).toBe('WhatsApp Loja');
    expect(await hash(conexaoId)).toBe(hashAntes);
  });

  it('PATCH com token concorrente: outra atualização gravou o hash no meio → 409 conexao_em_atualizacao, nada sobrescrito', async () => {
    const evo = evolutionFalsa();
    const { log, linhas } = logEspiao();
    amb = new Ambiente({ provedor: evo.fabrica, log });
    const { admin, conexaoId } = await criar(evo);
    const { data: antes } = await amb.admin.from('conexao_segredos').select('token_cifrado').eq('conexao_id', conexaoId).single();

    const hashDaOutra = sha256('token-da-outra-atualizacao');
    evo.duranteWebhook(async () => {
      await amb.admin.from('conexao_segredos').update({ webhook_token_hash: hashDaOutra }).eq('conexao_id', conexaoId);
    });
    const r = await amb.api(admin).patch(`/api/conexoes/${conexaoId}`).send({ nome: 'Não grava', token: 'token-de-teste-5678' });
    expect(r.status).toBe(409);
    expect(r.body.erro).toMatchObject({
      codigo: 'conexao_em_atualizacao',
      mensagem: 'Outra atualização desta conexão está em andamento. Tente de novo.',
    });

    expect(await hash(conexaoId)).toBe(hashDaOutra);
    const { data: depois } = await amb.admin.from('conexao_segredos').select('token_cifrado').eq('conexao_id', conexaoId).single();
    expect(depois!.token_cifrado).toBe(antes!.token_cifrado);
    const { data } = await amb.admin.from('conexoes').select('nome, token_final4').eq('id', conexaoId).single();
    expect(data).toMatchObject({ nome: 'WhatsApp Loja', token_final4: '1234' });
    expect(linhas).toContainEqual({
      nivel: 'warn',
      msg: 'atualização da conexão concorrente: outra gravou o token do webhook antes; nada sobrescrito',
    });
  });

  it('reconfigurarWebhook: token guardado, eventos atuais e token de webhook novo; o velho deixa de valer', async () => {
    const evo = evolutionFalsa();
    amb = new Ambiente({ provedor: evo.fabrica });
    const { contaId, conexaoId, webhookCriacao } = await criar(evo);
    const { data: conexao } = await amb.admin.from('conexoes').select('*').eq('id', conexaoId).eq('conta_id', contaId).single();
    const antes = evo.webhooks().length;

    expect(await reconfigurarWebhook(amb.deps, conexao!)).toBe('aplicado');
    const novas = evo.webhooks().slice(antes);
    expect(novas).toHaveLength(1);
    expect(novas[0]!.apikey).toBe('token-de-teste-1234');
    const cfg = webhookDe(novas[0]!.corpo);
    expect(cfg.events).toEqual(EVENTOS);
    const tokenNovo = new URL(cfg.url).searchParams.get('token')!;
    expect(cfg.headers['x-webhook-token']).toBe(tokenNovo);
    expect(await hash(conexaoId)).toBe(sha256(tokenNovo));
    const caminhoVelho = new URL(webhookCriacao.url);
    expect((await amb.webhook(`${caminhoVelho.pathname}${caminhoVelho.search}`, mensagemTexto('5511987654321', 'oi'))).status).toBe(401);
    const caminhoNovo = new URL(cfg.url);
    expect((await amb.webhook(`${caminhoNovo.pathname}${caminhoNovo.search}`, mensagemTexto('5511987654321', 'oi'))).status).toBe(200);
  });

  it('reconfigurarWebhook: separa Evolution que recusou de Evolution inacessível; nada é gravado', async () => {
    const evo = evolutionFalsa();
    amb = new Ambiente({ provedor: evo.fabrica });
    const { contaId, conexaoId } = await criar(evo);
    const { data: conexao } = await amb.admin.from('conexoes').select('*').eq('id', conexaoId).eq('conta_id', contaId).single();
    const hashAntes = await hash(conexaoId);

    evo.falhar(true);
    await expect(reconfigurarWebhook(amb.deps, conexao!)).rejects.toMatchObject({
      name: 'ErroReconfiguracao',
      tipo: 'evolution_recusou',
      message: 'A Evolution recusou a configuração do webhook.',
    });
    evo.falhar(false);
    evo.foraDoAr(true);
    await expect(reconfigurarWebhook(amb.deps, conexao!)).rejects.toMatchObject({
      tipo: 'evolution_inacessivel',
      message: 'Não foi possível falar com a Evolution para configurar o webhook.',
    });
    expect(await hash(conexaoId)).toBe(hashAntes);
  });

  it('reconfigurarWebhook concorrente: quem grava depois não sobrescreve o hash da outra e registra em log', async () => {
    const evo = evolutionFalsa();
    const { log, linhas } = logEspiao();
    amb = new Ambiente({ provedor: evo.fabrica, log });
    const { contaId, conexaoId } = await criar(evo);
    const { data: conexao } = await amb.admin.from('conexoes').select('*').eq('id', conexaoId).eq('conta_id', contaId).single();

    // Outra reconfiguração grava o hash dela enquanto esta espera a Evolution.
    const hashDaOutra = sha256('token-da-outra-reconfiguracao');
    evo.duranteWebhook(async () => {
      await amb.admin.from('conexao_segredos').update({ webhook_token_hash: hashDaOutra }).eq('conexao_id', conexaoId);
    });
    expect(await reconfigurarWebhook(amb.deps, conexao!)).toBe('concorrente');
    expect(await hash(conexaoId)).toBe(hashDaOutra);
    expect(linhas).toContainEqual({
      nivel: 'warn',
      msg: 'reconfiguração do webhook concorrente: outra gravou o token antes; nada sobrescrito',
    });
  });

  it('reconfigurarWebhook: Evolution aceitou e a gravação do hash falhou → erro claro em log, sem dizer que a Evolution recusou', async () => {
    const evo = evolutionFalsa();
    const { log, linhas } = logEspiao();
    amb = new Ambiente({ provedor: evo.fabrica, log });
    const { contaId, conexaoId } = await criar(evo);
    const { data: conexao } = await amb.admin.from('conexoes').select('*').eq('id', conexaoId).eq('conta_id', contaId).single();
    const hashAntes = await hash(conexaoId);
    const antes = evo.webhooks().length;

    const deps = { ...amb.deps, supabase: comFalhaAoGravarHash(amb.admin) };
    const erro = (await reconfigurarWebhook(deps, conexao!).then(
      () => new Error('deveria falhar'),
      (e: unknown) => e as Error,
    )) as Error & { tipo?: string };
    expect(evo.webhooks().length).toBe(antes + 1);
    expect(erro).toMatchObject({ tipo: 'hash_nao_gravado' });
    expect(erro.message).toMatch(/aceitou o webhook novo, mas o hash do token não foi gravado/);
    expect(erro.message).not.toMatch(/recusou/);
    expect(linhas.filter((l) => l.nivel === 'error').map((l) => l.msg)).toEqual([erro.message]);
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
