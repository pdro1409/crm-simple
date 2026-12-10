import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { lerArquivo } from '../src/rotas/automacoes-importacao.js';
import { Ambiente, mensagemTexto } from './ambiente.js';

const TELEFONE = '5511987654321';
const fixtureDataCrazy = JSON.parse(
  readFileSync(new URL('../src/automacoes/__fixtures__/datacrazy-anonimizado.json', import.meta.url), 'utf8'),
);

interface NoGrafo {
  id: string;
  tipo: string;
  config: Record<string, unknown>;
}

describe('exportar e importar automações', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  async function rascunho(automacaoId: string) {
    const { data } = await amb.admin.from('automacao_rascunhos').select('*').eq('automacao_id', automacaoId).single();
    return data! as unknown as { grafo: { nos: NoGrafo[]; arestas: { origem: string; saida: string; destino: string }[] }; reentrada: string; saida: Record<string, unknown> };
  }

  it('exportar → importar na mesma conta: mesmo grafo, como rascunho desligado; permissões', async () => {
    const { admin, contaId, funil } = await amb.criarConta();
    const atendente = await amb.criarMembro(contaId, 'Atendente');
    const { data: tag } = await amb.admin.from('tags').insert({ conta_id: contaId, nome: 'VIP', cor: 'verde' }).select('id').single();
    const etapa = funil.etapas.find((e) => e.tipo === 'normal')!;
    const grafo = {
      nos: [
        { id: 'gatilho', tipo: 'gatilho', config: { tipo: 'tag_aplicada', tagId: tag!.id }, posicao: { x: 0, y: 0 } },
        {
          id: 'menu',
          tipo: 'menu',
          config: { texto: 'Escolha', opcoes: [{ id: 'o1', texto: 'Comprar' }], quantidade: 1, unidade: 'dias', soHorarioComercial: true },
          posicao: { x: 0, y: 150 },
        },
        { id: 'mov', tipo: 'mover_etapa', config: { etapaId: etapa.id }, posicao: { x: 0, y: 300 } },
        { id: 'resp', tipo: 'definir_responsavel', config: { usuarioId: admin.id, soSemResponsavel: false }, posicao: { x: 0, y: 450 } },
      ],
      arestas: [
        { id: 'a1', origem: 'gatilho', saida: 'padrao', destino: 'menu' },
        { id: 'a2', origem: 'menu', saida: 'opcao:o1', destino: 'mov' },
        { id: 'a3', origem: 'menu', saida: 'nao_entendeu', destino: 'resp' },
      ],
    };
    const c = await amb.api(admin).post('/api/automacoes').send({ nome: 'Menu inicial', gatilho: { tipo: 'manual' } });
    await amb.api(admin).patch(`/api/automacoes/${c.body.id}`).send({ grafo, reentrada: 'uma_vez', saida: { tagId: tag!.id } });
    const pub0 = await amb.api(admin).post(`/api/automacoes/${c.body.id}/publicar`);
    expect(pub0.status, JSON.stringify(pub0.body)).toBe(200);

    expect((await amb.api(atendente).post('/api/automacoes/exportar').send({ ids: [c.body.id] })).status).toBe(403);
    const outra = await amb.criarConta();
    expect((await amb.api(outra.admin).post('/api/automacoes/exportar').send({ ids: [c.body.id] })).status).toBe(404);

    const exp = await amb.api(admin).post('/api/automacoes/exportar').send({ ids: [c.body.id] });
    expect(exp.status).toBe(200);
    expect(exp.body).toMatchObject({ formato: 'atendy-automacoes', versao: 1 });
    expect(JSON.stringify(exp.body)).not.toContain(tag!.id);

    expect((await amb.api(atendente).post('/api/automacoes/importar/analisar').send({ arquivo: exp.body })).status).toBe(403);
    const an = await amb.api(admin).post('/api/automacoes/importar/analisar').send({ arquivo: exp.body });
    expect(an.status, JSON.stringify(an.body)).toBe(200);
    expect(an.body.formato).toBe('atendy');
    expect(an.body.automacoes).toEqual([{ nome: 'Menu inicial', grupo: null, passos: 3 }]);
    expect(an.body.referencias).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ tipo: 'tag', nome: 'VIP', usos: 2, sugestao: tag!.id }),
        expect.objectContaining({ tipo: 'etapa', nome: etapa.nome, sugestao: etapa.id }),
        expect.objectContaining({ tipo: 'membro', nome: 'Admin Teste', sugestao: admin.id }),
      ]),
    );

    expect((await amb.api(atendente).post('/api/automacoes/importar').send({ arquivo: exp.body })).status).toBe(403);
    const imp = await amb.api(admin).post('/api/automacoes/importar').send({ arquivo: exp.body });
    expect(imp.status).toBe(201);
    expect(imp.body.ids).toHaveLength(1);
    const novaId = imp.body.ids[0];
    const { data: nova } = await amb.admin.from('automacoes').select('nome, status, versao_publicada_id').eq('id', novaId).single();
    expect(nova).toEqual({ nome: 'Menu inicial', status: 'rascunho', versao_publicada_id: null });
    const r = await rascunho(novaId);
    expect(r.grafo).toEqual((await rascunho(c.body.id)).grafo);
    expect(r).toMatchObject({ reentrada: 'uma_vez', saida: { tagId: tag!.id } });

    // Publica direto: tudo correspondeu.
    expect((await amb.api(admin).post(`/api/automacoes/${novaId}/publicar`)).status).toBe(200);
  });

  it('DataCrazy: analisa, cria funis/etapas/grupo na confirmação, deixa atendente vazio (erro até escolher)', async () => {
    const { admin, contaId } = await amb.criarConta();
    // Funil já existente com o mesmo nome (sem maiúsculas/acentos): a etapa entra nele, antes de Ganho/Perdido.
    const f = await amb.api(admin).post('/api/funis').send({ nome: 'Assistencia (equipe a)' });
    expect(f.status).toBe(201);

    const an = await amb.api(admin).post('/api/automacoes/importar/analisar').send({ arquivo: fixtureDataCrazy });
    expect(an.status).toBe(200);
    expect(an.body).toMatchObject({
      formato: 'datacrazy',
      automacoes: [{ nome: 'Loja Exemplo - boas-vindas', grupo: 'Loja Exemplo', passos: 17 }],
      avisos: ['Criar lead: sem equivalente, ignorado (6×)'],
      podeCriar: { etapa: true, tag: true },
    });
    const refs = an.body.referencias as { chave: string; tipo: string; sugestao: string | null }[];
    expect(refs.filter((x) => x.tipo === 'etapa').every((x) => x.sugestao === 'criar')).toBe(true);
    expect(refs.filter((x) => x.tipo !== 'etapa').map((x) => x.sugestao)).toEqual([null, null]);

    // Correspondência inválida → 422 sem gravar nada.
    const chaveMembro = refs.find((x) => x.tipo === 'membro')!.chave;
    const ruim = await amb
      .api(admin)
      .post('/api/automacoes/importar')
      .send({ arquivo: fixtureDataCrazy, correspondencias: { [chaveMembro]: 'criar' } });
    expect(ruim.status).toBe(422);
    expect(ruim.body.erro.codigo).toBe('correspondencia_invalida');
    const outra = await amb.criarConta();
    const deOutra = await amb
      .api(admin)
      .post('/api/automacoes/importar')
      .send({ arquivo: fixtureDataCrazy, correspondencias: { [chaveMembro]: outra.admin.id } });
    expect(deOutra.status).toBe(422);

    const imp = await amb.api(admin).post('/api/automacoes/importar').send({ arquivo: fixtureDataCrazy, correspondencias: {} });
    expect(imp.status, JSON.stringify(imp.body)).toBe(201);
    const id = imp.body.ids[0];

    const { data: funis } = await amb.admin
      .from('funis')
      .select('nome, etapas(nome, tipo, posicao)')
      .eq('conta_id', contaId)
      .order('posicao')
      .order('posicao', { referencedTable: 'etapas' });
    const nomes = funis!.map((x) => x.nome);
    expect(nomes).toEqual(
      expect.arrayContaining(['Assistencia (equipe a)', 'VENDAS (EQUIPE A)', 'VENDAS (EQUIPE B)', 'COMPRAS (EQUIPE A)', 'GARANTIA (EQUIPE A)']),
    );
    expect(nomes).toHaveLength(6);
    const assist = funis!.find((x) => x.nome === 'Assistencia (equipe a)')!;
    expect(assist.etapas.map((e) => e.nome)).toEqual(['Novo', 'Em atendimento', 'AG. ATENDIMENTO', 'Ganho', 'Perdido']);

    const { data: auto } = await amb.admin.from('automacoes').select('status, grupo:automacao_grupos(nome)').eq('id', id).single();
    expect(auto).toEqual({ status: 'rascunho', grupo: { nome: 'Loja Exemplo' } });

    const r = await rascunho(id);
    const movers = r.grafo.nos.filter((n) => n.tipo === 'mover_etapa');
    expect(movers).toHaveLength(5);
    const { data: etapasConta } = await amb.admin.from('etapas').select('id').eq('conta_id', contaId);
    const idsEtapas = new Set(etapasConta!.map((e) => e.id));
    expect(movers.every((n) => idsEtapas.has(n.config.etapaId as string))).toBe(true);
    const resp = r.grafo.nos.filter((n) => n.tipo === 'definir_responsavel');
    expect(resp.every((n) => n.config.importado === true && !('usuarioId' in n.config))).toBe(true);
    const menu = r.grafo.nos.find((n) => n.tipo === 'menu')!;
    expect(r.grafo.arestas.filter((a) => a.origem === menu.id).map((a) => a.saida).sort()).toEqual([
      'opcao:o1',
      'opcao:o2',
      'opcao:o3',
      'opcao:o4',
      'opcao:o5',
    ]);

    // Atendente vazio impede publicar, pela validação de publicação.
    const pub = await amb.api(admin).post(`/api/automacoes/${id}/publicar`);
    expect(pub.status).toBe(422);
    expect(pub.body.erros.some((e: { noId?: string }) => e.noId === resp[0]!.id)).toBe(true);

    // Importar de novo reaproveita funis, etapas e grupo pelo nome.
    expect((await amb.api(admin).post('/api/automacoes/importar').send({ arquivo: fixtureDataCrazy })).status).toBe(201);
    const { count } = await amb.admin.from('funis').select('id', { count: 'exact', head: true }).eq('conta_id', contaId);
    expect(count).toBe(6);
    const { count: grupos } = await amb.admin.from('automacao_grupos').select('id', { count: 'exact', head: true }).eq('conta_id', contaId);
    expect(grupos).toBe(1);
  });

  it('cargo sem funis.gerenciar: sugestão de etapa nova fica vazia e "criar" é recusado', async () => {
    const { contaId } = await amb.criarConta();
    const cargo = await amb.criarCargo(contaId, 'Editor de fluxos', ['automacoes.ver', 'automacoes.editar']);
    const editor = await amb.criarMembro(contaId, cargo);
    const an = await amb.api(editor).post('/api/automacoes/importar/analisar').send({ arquivo: fixtureDataCrazy });
    expect(an.status).toBe(200);
    expect(an.body.podeCriar).toEqual({ etapa: false, tag: false });
    const etapa = (an.body.referencias as { chave: string; tipo: string; sugestao: string | null }[]).find((x) => x.tipo === 'etapa')!;
    expect(etapa.sugestao).toBeNull();
    const r = await amb
      .api(editor)
      .post('/api/automacoes/importar')
      .send({ arquivo: fixtureDataCrazy, correspondencias: { [etapa.chave]: 'criar' } });
    expect(r.status).toBe(403);
    // Sem criar nada: importa com as etapas vazias.
    expect((await amb.api(editor).post('/api/automacoes/importar').send({ arquivo: fixtureDataCrazy })).status).toBe(201);
  });

  it('arquivo inválido → 422 com mensagem clara', async () => {
    const { admin } = await amb.criarConta();
    const casos: [unknown, RegExp][] = [
      [{ qualquer: 1 }, /Formato não reconhecido/],
      [{ formato: 'atendy-automacoes', versao: 9, automacoes: [{}] }, /versão mais nova/],
      [{ formato: 'atendy-automacoes', versao: 1, automacoes: [] }, /não tem automações/],
      [{ data: { automations: [{ name: 'X', blocks: [{ id: 1 }] }] } }, /DataCrazy inválido/],
      ['texto', /não é um JSON de automações/],
    ];
    for (const [arquivo, msg] of casos) {
      const r = await amb.api(admin).post('/api/automacoes/importar/analisar').send({ arquivo });
      expect(r.status, JSON.stringify(arquivo)).toBe(422);
      expect(r.body.erro.codigo).toBe('arquivo_invalido');
      expect(r.body.erro.mensagem).toMatch(msg);
    }
    const grande = { formato: 'atendy-automacoes', versao: 1, automacoes: [{ nome: 'x'.repeat(10), grafo: { nos: [], arestas: [] }, lixo: 'y'.repeat(950_000) }] };
    const r = await amb.api(admin).post('/api/automacoes/importar/analisar').send({ arquivo: grande });
    expect(r.status).toBe(422);
    expect(r.body.erro.mensagem).toMatch(/900 KB/);

    // JSON aninhado demais (estoura a pilha ao ser percorrido) também é arquivo inválido.
    let fundo: Record<string, unknown> = {};
    const raiz = fundo;
    for (let i = 0; i < 200_000; i++) fundo = (fundo.a = {}) as Record<string, unknown>;
    expect(() => lerArquivo(raiz)).toThrow(expect.objectContaining({ status: 422, codigo: 'arquivo_invalido' }));
  });

  /** Arquivo do Atendy com uma automação por lista de nomes de tag (um nó "aplicar tag" por nome). */
  function arquivoComTags(listas: string[][]) {
    return {
      formato: 'atendy-automacoes',
      versao: 1,
      automacoes: listas.map((nomes, i) => ({
        nome: `Tags ${i}`,
        grafo: {
          nos: [
            { id: 'gatilho', tipo: 'gatilho', config: { tipo: 'manual' } },
            ...nomes.map((_, j) => ({ id: `t${j}`, tipo: 'aplicar_tag', config: {} })),
          ],
          arestas: [],
        },
        referencias: nomes.map((nome, j) => ({ no: `t${j}`, campo: 'tagId', tipo: 'tag', nome })),
      })),
    };
  }

  it('limites de custo: até 300 referências por arquivo e até 100 registros criados por importação', async () => {
    const { admin, contaId } = await amb.criarConta();
    const nomes = (de: number, ate: number) => Array.from({ length: ate - de }, (_, i) => `Tag ${de + i}`);

    const muitas = arquivoComTags([nomes(0, 160), nomes(160, 320)]);
    const a = await amb.api(admin).post('/api/automacoes/importar/analisar').send({ arquivo: muitas });
    expect(a.status).toBe(422);
    expect(a.body.erro).toMatchObject({ codigo: 'arquivo_invalido' });
    expect(a.body.erro.mensagem).toMatch(/mais de 300/);

    // 101 tags novas (sugestão "criar" para o admin): recusa antes de gravar qualquer coisa.
    const criar = arquivoComTags([nomes(0, 101)]);
    const b = await amb.api(admin).post('/api/automacoes/importar').send({ arquivo: criar });
    expect(b.status).toBe(422);
    expect(b.body.erro.codigo).toBe('importacao_grande');
    expect(b.body.erro.mensagem).toMatch(/máximo 100/);
    const { count } = await amb.admin.from('tags').select('id', { count: 'exact', head: true }).eq('conta_id', contaId);
    expect(count).toBe(0);
    // Escolhendo vazio para uma delas, cabe.
    const c = await amb.api(admin).post('/api/automacoes/importar').send({ arquivo: criar, correspondencias: { 'tag:tag 0': null } });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
  });

  it('exportação maior que o limite da importação é recusada com mensagem clara', async () => {
    const { admin } = await amb.criarConta();
    // ~240 KB por automação (perto do teto de 256 KB do rascunho): 4 passam dos 900 KB.
    const grafo = {
      nos: [
        { id: 'gatilho', tipo: 'gatilho', config: { tipo: 'manual' } },
        ...Array.from({ length: 58 }, (_, i) => ({ id: `m${i}`, tipo: 'enviar_mensagem', config: { tipo: 'texto', texto: 'x'.repeat(4000) } })),
      ],
      arestas: [],
    };
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      const c = await amb.api(admin).post('/api/automacoes').send({ nome: `Grande ${i}`, gatilho: { tipo: 'manual' } });
      const p = await amb.api(admin).patch(`/api/automacoes/${c.body.id}`).send({ grafo });
      expect(p.status, JSON.stringify(p.body)).toBe(200);
      ids.push(c.body.id);
    }
    const r = await amb.api(admin).post('/api/automacoes/exportar').send({ ids });
    expect(r.status).toBe(422);
    expect(r.body.erro.codigo).toBe('exportacao_grande');
    expect(r.body.erro.mensagem).toMatch(/Exporte menos automações por vez/);
    // Três cabem.
    expect((await amb.api(admin).post('/api/automacoes/exportar').send({ ids: ids.slice(0, 3) })).status).toBe(200);
  });

  it('importar e analisar têm limite próprio por conta', async () => {
    const outro = new Ambiente({ limites: { importacaoPorMinuto: 1 } });
    try {
      const { admin } = await outro.criarConta();
      const arquivo = arquivoComTags([['VIP']]);
      expect((await outro.api(admin).post('/api/automacoes/importar/analisar').send({ arquivo })).status).toBe(200);
      const r = await outro.api(admin).post('/api/automacoes/importar').send({ arquivo });
      expect(r.status).toBe(429);
    } finally {
      await outro.limpar();
    }
  });
});

describe('nó menu no motor', () => {
  let amb: Ambiente;
  beforeEach(() => {
    amb = new Ambiente();
  });
  afterEach(async () => {
    await amb.limpar();
  });

  /** Menu "Comprar / Suporte" disparado por lead novo; opção 1 aplica a tag A, opção 2 a B, não entendeu a C. */
  async function cenario() {
    const base = await amb.criarConta();
    const { webhook } = await amb.criarConexao(base.admin, base.funil.id);
    const tags: Record<string, string> = {};
    for (const nome of ['A', 'B', 'C']) {
      const { data } = await amb.admin.from('tags').insert({ conta_id: base.contaId, nome, cor: 'azul' }).select('id').single();
      tags[nome] = data!.id;
    }
    const grafo = {
      nos: [
        { id: 'gatilho', tipo: 'gatilho', config: { tipo: 'lead_novo' } },
        {
          id: 'menu',
          tipo: 'menu',
          config: { texto: 'Oi! Escolha:', opcoes: [{ id: 'c', texto: 'Comprar' }, { id: 's', texto: 'Suporte técnico' }], quantidade: 1, unidade: 'dias' },
        },
        { id: 'ta', tipo: 'aplicar_tag', config: { tagId: tags.A } },
        { id: 'tb', tipo: 'aplicar_tag', config: { tagId: tags.B } },
        { id: 'tc', tipo: 'aplicar_tag', config: { tagId: tags.C } },
      ],
      arestas: [
        { id: 'a1', origem: 'gatilho', saida: 'padrao', destino: 'menu' },
        { id: 'a2', origem: 'menu', saida: 'opcao:c', destino: 'ta' },
        { id: 'a3', origem: 'menu', saida: 'opcao:s', destino: 'tb' },
        { id: 'a4', origem: 'menu', saida: 'nao_entendeu', destino: 'tc' },
      ],
    };
    const c = await amb.api(base.admin).post('/api/automacoes').send({ nome: 'Menu', gatilho: { tipo: 'lead_novo' } });
    await amb.api(base.admin).patch(`/api/automacoes/${c.body.id}`).send({ grafo });
    const pub = await amb.api(base.admin).post(`/api/automacoes/${c.body.id}/publicar`);
    expect(pub.status, JSON.stringify(pub.body)).toBe(200);

    await amb.webhook(webhook, mensagemTexto(TELEFONE, 'oi'));
    // Sem o ritmo por conexão (2 s entre envios), para o "Não entendi" sair na mesma volta.
    const worker = amb.worker({ intervaloEnvioMs: 0 });
    await worker.executarVolta();
    expect(amb.fake.enviosTexto.map((e) => e.texto)).toEqual(['Oi! Escolha:\n\n1 - Comprar\n2 - Suporte técnico']);
    const exec = await execucao(c.body.id);
    expect(exec).toMatchObject({ status: 'esperando', no_atual: 'menu' });
    expect(exec.esperando).toMatchObject({ tipo: 'resposta' });

    const responder = async (texto: string) => {
      await amb.webhook(webhook, mensagemTexto(TELEFONE, texto));
      await worker.executarVolta();
    };
    return { ...base, automacaoId: c.body.id as string, tags, responder, worker };
  }

  async function execucao(automacaoId: string) {
    const { data } = await amb.admin.from('automacao_execucoes').select('*').eq('automacao_id', automacaoId).single();
    return data!;
  }

  async function passos(execucaoId: string) {
    const { data } = await amb.admin
      .from('automacao_passos')
      .select('no_id, status, saida, detalhe')
      .eq('execucao_id', execucaoId)
      .order('iniciado_em');
    return data!.map((p) => [p.no_id, p.status, p.saida, p.detalhe]);
  }

  async function tagsDoLead(contaId: string) {
    const { data } = await amb.admin.from('lead_tags').select('tag_id').eq('conta_id', contaId);
    return data!.map((t) => t.tag_id);
  }

  it('responde com o número → segue pela opção', async () => {
    const { automacaoId, contaId, tags, responder } = await cenario();
    await responder('2');
    const exec = await execucao(automacaoId);
    expect(exec).toMatchObject({ status: 'concluida', no_atual: 'tb' });
    expect(await tagsDoLead(contaId)).toEqual([tags.B]);
    expect(await passos(exec.id)).toEqual([
      ['menu', 'ok', null, 'menu_enviado'],
      ['menu', 'ok', 'opcao:s', null],
      ['tb', 'ok', 'padrao', null],
    ]);
  });

  it('responde com o texto (sem maiúsculas e acentos) → segue pela opção', async () => {
    const { automacaoId, contaId, tags, responder } = await cenario();
    await responder('  COMPRAR ');
    expect((await execucao(automacaoId)).no_atual).toBe('ta');
    expect(await tagsDoLead(contaId)).toEqual([tags.A]);
  });

  it('erra uma vez → "Não entendi" e espera de novo; acerta depois', async () => {
    const { automacaoId, contaId, tags, responder } = await cenario();
    await responder('quero falar com alguém');
    expect(amb.fake.enviosTexto.map((e) => e.texto).at(-1)).toBe('Não entendi, responda com o número da opção.');
    const exec = await execucao(automacaoId);
    expect(exec).toMatchObject({ status: 'esperando', no_atual: 'menu' });
    await responder('suporte tecnico');
    expect((await execucao(automacaoId)).no_atual).toBe('tb');
    expect(await tagsDoLead(contaId)).toEqual([tags.B]);
    expect(await passos(exec.id)).toEqual([
      ['menu', 'ok', null, 'menu_enviado'],
      ['menu', 'ok', null, expect.stringMatching(/^menu_resposta_invalida:\d+$/)],
      ['menu', 'ok', null, 'menu_repetido'],
      ['menu', 'ok', 'opcao:s', null],
      ['tb', 'ok', 'padrao', null],
    ]);
  });

  it('erra duas vezes → "não entendeu" (o "Não entendi" vai uma vez só)', async () => {
    const { automacaoId, contaId, tags, responder } = await cenario();
    await responder('hã?');
    await responder('9');
    expect(amb.fake.enviosTexto.filter((e) => e.texto.startsWith('Não entendi'))).toHaveLength(1);
    const exec = await execucao(automacaoId);
    expect(exec).toMatchObject({ status: 'concluida', no_atual: 'tc' });
    expect(await tagsDoLead(contaId)).toEqual([tags.C]);
    expect((await passos(exec.id)).at(-2)).toEqual(['menu', 'ok', 'nao_entendeu', 'resposta_invalida']);
  });

  it('opção válida mandada enquanto o "Não entendi" espera o horário comercial → segue pela opção', async () => {
    const { admin, automacaoId, contaId, tags, responder, worker } = await cenario();
    // Fecha o horário comercial (uma faixa em outro dia): o "Não entendi" fica adiado.
    const hojeSp = new Date(Date.now() - 3 * 3_600_000).getUTCDay();
    const dia = (hojeSp + 2) % 7;
    expect((await amb.api(admin).put('/api/horario-comercial').send({ faixas: [{ diaSemana: dia, inicio: '09:00', fim: '10:00' }] })).status).toBe(200);

    await responder('hã?');
    let exec = await execucao(automacaoId);
    expect(exec).toMatchObject({ status: 'ativa', no_atual: 'menu' });
    expect(amb.fake.enviosTexto.filter((e) => e.texto.startsWith('Não entendi'))).toHaveLength(0);

    // O lead manda "2" antes do reenvio; depois o horário abre.
    await responder('2');
    expect((await amb.api(admin).put('/api/horario-comercial').send({ faixas: [] })).status).toBe(200);
    await amb.admin.from('automacao_execucoes').update({ proximo_em: new Date(Date.now() - 60_000).toISOString() }).eq('id', exec.id);
    await worker.executarVolta();

    exec = await execucao(automacaoId);
    expect(exec).toMatchObject({ status: 'concluida', no_atual: 'tb' });
    expect(await tagsDoLead(contaId)).toEqual([tags.B]);
    // A opção já tinha chegado: o "Não entendi" não vai.
    expect(amb.fake.enviosTexto.filter((e) => e.texto.startsWith('Não entendi'))).toHaveLength(0);
  });

  it('mais de 20 mensagens entre a primeira resposta e o aviso: a resposta depois do aviso ainda decide', async () => {
    const { admin, automacaoId, contaId, tags, responder, worker } = await cenario();
    const hojeSp = new Date(Date.now() - 3 * 3_600_000).getUTCDay();
    const dia = (hojeSp + 2) % 7;
    expect((await amb.api(admin).put('/api/horario-comercial').send({ faixas: [{ diaSemana: dia, inicio: '09:00', fim: '10:00' }] })).status).toBe(200);

    // Primeira resposta inválida: o "Não entendi" fica adiado; chegam mais 25 mensagens sem opção.
    await responder('hã?');
    for (let i = 0; i < 25; i++) await responder(`mensagem solta ${i}`);
    expect(amb.fake.enviosTexto.filter((e) => e.texto.startsWith('Não entendi'))).toHaveLength(0);

    // Abre o horário: sai o "Não entendi" e começa a espera nova.
    expect((await amb.api(admin).put('/api/horario-comercial').send({ faixas: [] })).status).toBe(200);
    let exec = await execucao(automacaoId);
    await amb.admin.from('automacao_execucoes').update({ proximo_em: new Date(Date.now() - 60_000).toISOString() }).eq('id', exec.id);
    await worker.executarVolta();
    expect(amb.fake.enviosTexto.filter((e) => e.texto.startsWith('Não entendi'))).toHaveLength(1);
    expect(await execucao(automacaoId)).toMatchObject({ status: 'esperando', no_atual: 'menu' });

    await responder('2');
    exec = await execucao(automacaoId);
    expect(exec).toMatchObject({ status: 'concluida', no_atual: 'tb' });
    expect(await tagsDoLead(contaId)).toEqual([tags.B]);
  });

  it('mais de 20 mensagens antes do aviso e uma inválida depois → "não entendeu" na hora', async () => {
    const { admin, automacaoId, contaId, tags, responder, worker } = await cenario();
    const hojeSp = new Date(Date.now() - 3 * 3_600_000).getUTCDay();
    expect(
      (await amb.api(admin).put('/api/horario-comercial').send({ faixas: [{ diaSemana: (hojeSp + 2) % 7, inicio: '09:00', fim: '10:00' }] })).status,
    ).toBe(200);
    await responder('hã?');
    for (let i = 0; i < 25; i++) await responder(`mensagem solta ${i}`);
    await amb.api(admin).put('/api/horario-comercial').send({ faixas: [] });
    const exec = await execucao(automacaoId);
    await amb.admin.from('automacao_execucoes').update({ proximo_em: new Date(Date.now() - 60_000).toISOString() }).eq('id', exec.id);
    await worker.executarVolta();

    await responder('ainda não sei');
    expect(await execucao(automacaoId)).toMatchObject({ status: 'concluida', no_atual: 'tc' });
    expect(await tagsDoLead(contaId)).toEqual([tags.C]);
  });

  it('passa o tempo limite sem resposta → "não entendeu"', async () => {
    const { automacaoId, contaId, tags, worker } = await cenario();
    const exec = await execucao(automacaoId);
    // Espera de 1 dia (padrão), gravada pelo relógio do banco.
    const esp = exec.esperando as { desde: string; ate: string };
    expect(new Date(esp.ate).getTime() - new Date(esp.desde).getTime()).toBe(86_400_000);
    const passado = new Date(Date.now() - 60_000).toISOString();
    await amb.admin
      .from('automacao_execucoes')
      .update({ proximo_em: passado, esperando: { ...(exec.esperando as object), ate: passado } })
      .eq('id', exec.id);
    await worker.executarVolta();
    expect((await execucao(automacaoId)).no_atual).toBe('tc');
    expect(await tagsDoLead(contaId)).toEqual([tags.C]);
    expect((await passos(exec.id)).at(-2)).toEqual(['menu', 'ok', 'nao_entendeu', 'sem_resposta']);
  });
});
