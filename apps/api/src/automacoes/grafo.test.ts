import { describe, expect, it } from 'vitest';
import {
  MAX_BYTES_RASCUNHO,
  caminhoMidiaAutomacaoValido,
  proximoNo,
  tipoGatilhoDe,
  validarPublicacao,
  validarRascunho,
  type Aresta,
  type Grafo,
  type No,
} from './grafo.js';

const ETAPA = '11111111-1111-4111-8111-111111111111';
const TAG = '22222222-2222-4222-8222-222222222222';
const U1 = '33333333-3333-4333-8333-333333333333';
const U2 = '44444444-4444-4444-8444-444444444444';
const CONTA = '55555555-5555-4555-8555-555555555555';

const no = (id: string, tipo: No['tipo'], config: Record<string, unknown> = {}): No => ({
  id,
  tipo,
  config,
  posicao: { x: 0, y: 0 },
});
let seq = 0;
const ar = (origem: string, saida: Aresta['saida'], destino: string): Aresta => ({ id: `a${++seq}`, origem, saida, destino });

/** gatilho → enviar → esperar_resposta → (respondeu: tag) (nao_respondeu: condicao → sim: mover / nao: rodizio) */
function grafoValido(): Grafo {
  return {
    nos: [
      no('g', 'gatilho', { tipo: 'manual' }),
      no('env', 'enviar_mensagem', { tipo: 'texto', texto: 'Olá {{primeiro_nome}}' }),
      no('esp', 'esperar_resposta', { quantidade: 2, unidade: 'horas' }),
      no('tag', 'aplicar_tag', { tagId: TAG }),
      no('cond', 'condicao', { teste: 'esta_na_etapa', etapaId: ETAPA }),
      no('mov', 'mover_etapa', { etapaId: ETAPA }),
      no('rod', 'rodizio', { usuarioIds: [U1, U2] }),
    ],
    arestas: [
      ar('g', 'padrao', 'env'),
      ar('env', 'padrao', 'esp'),
      ar('esp', 'respondeu', 'tag'),
      ar('esp', 'nao_respondeu', 'cond'),
      ar('cond', 'sim', 'mov'),
      ar('cond', 'nao', 'rod'),
    ],
  };
}

function erros(g: unknown, saida: unknown = {}) {
  return validarPublicacao(g, saida).erros;
}

function com(g: Grafo, id: string, config: Record<string, unknown>): Grafo {
  return { ...g, nos: g.nos.map((n) => (n.id === id ? { ...n, config } : n)) };
}

describe('validarRascunho', () => {
  it('aceita rascunho com config incompleta e nós soltos', () => {
    const g: Grafo = { nos: [no('g', 'gatilho', {}), no('x', 'enviar_mensagem', {})], arestas: [] };
    expect(validarRascunho(g).erros).toEqual([]);
  });

  it('recusa forma inválida', () => {
    expect(validarRascunho({ nos: 'x', arestas: [] }).erros.length).toBeGreaterThan(0);
    expect(validarRascunho({ nos: [{ id: 'g', tipo: 'webhook', config: {} }], arestas: [] }).erros.length).toBeGreaterThan(0);
    expect(
      validarRascunho({ nos: [no('g', 'gatilho')], arestas: [{ id: 'a', origem: 'g', saida: 'talvez', destino: 'g' }] }).erros
        .length,
    ).toBeGreaterThan(0);
  });

  it('exige exatamente um gatilho', () => {
    expect(validarRascunho({ nos: [], arestas: [] }).erros[0]!.mensagem).toMatch(/exatamente um gatilho/);
    expect(validarRascunho({ nos: [no('a', 'gatilho'), no('b', 'gatilho')], arestas: [] }).erros[0]!.mensagem).toMatch(
      /exatamente um gatilho/,
    );
  });

  it('recusa ids de nó repetidos', () => {
    const r = validarRascunho({ nos: [no('g', 'gatilho'), no('x', 'mover_etapa'), no('x', 'aplicar_tag')], arestas: [] });
    expect(r.erros).toEqual([{ noId: 'x', mensagem: 'Há dois nós com o mesmo id.' }]);
  });

  it('teto de 256 KB', () => {
    const grande = 'x'.repeat(MAX_BYTES_RASCUNHO);
    const r = validarRascunho({ nos: [no('g', 'gatilho', { tipo: 'manual', lixo: grande })], arestas: [] });
    expect(r.erros[0]!.mensagem).toMatch(/256 KB/);
  });
});

describe('validarPublicacao', () => {
  it('grafo válido: devolve gatilho, grafo normalizado e referências', () => {
    const r = validarPublicacao(grafoValido(), { etapaFinal: true, tagId: TAG });
    expect(r.erros).toEqual([]);
    expect(r.gatilho).toEqual({ tipo: 'manual' });
    expect(r.grafo!.nos.find((n) => n.id === 'env')!.config).toMatchObject({ soHorarioComercial: true });
    expect(r.grafo!.nos.find((n) => n.id === 'rod')!.config).toMatchObject({ soSemResponsavel: true });
    expect([...r.referencias.etapas.keys()]).toEqual([ETAPA]);
    expect(r.referencias.etapas.get(ETAPA)).toEqual(['cond', 'mov']);
    expect(r.referencias.tags.get(TAG)).toEqual(['saida', 'tag']);
    expect([...r.referencias.membros.keys()]).toEqual([U1, U2]);
  });

  it('junção é permitida (dois ramos no mesmo nó)', () => {
    const g = grafoValido();
    g.arestas = g.arestas.filter((a) => !(a.origem === 'cond' && a.saida === 'nao'));
    g.arestas.push(ar('cond', 'nao', 'mov'));
    g.arestas.push(ar('rod', 'padrao', 'mov'));
    g.arestas.push(ar('tag', 'padrao', 'rod'));
    expect(erros(g)).toEqual([]);
  });

  it('ciclo', () => {
    const g = grafoValido();
    g.arestas.push(ar('mov', 'padrao', 'env'));
    expect(erros(g).map((e) => e.mensagem)).toContain('O fluxo tem um ciclo: um caminho volta para um nó anterior.');
  });

  it('nó não alcançável a partir do gatilho', () => {
    const g = grafoValido();
    g.nos.push(no('solto', 'aplicar_tag', { tagId: TAG }));
    expect(erros(g)).toContainEqual({ noId: 'solto', mensagem: 'Este nó não está ligado ao gatilho.' });
  });

  it('saída que não existe no tipo do nó', () => {
    const g = grafoValido();
    g.arestas.push(ar('cond', 'padrao', 'tag'));
    expect(erros(g)).toContainEqual({ noId: 'cond', mensagem: 'Saída "padrao" não existe neste tipo de nó.' });
  });

  it('saída com duas ligações', () => {
    const g = grafoValido();
    g.arestas.push(ar('env', 'padrao', 'tag'));
    expect(erros(g)).toContainEqual({ noId: 'env', mensagem: 'A saída "padrao" tem mais de uma ligação.' });
  });

  it('ligação com nó inexistente e ligação chegando ao gatilho', () => {
    const g = grafoValido();
    g.arestas.push(ar('tag', 'padrao', 'fantasma'));
    g.arestas.push(ar('rod', 'padrao', 'g'));
    const e = erros(g);
    expect(e).toContainEqual({ noId: 'tag', mensagem: 'Há uma ligação com um nó que não existe.' });
    expect(e).toContainEqual({ noId: 'rod', mensagem: 'Nenhuma ligação pode chegar ao gatilho.' });
  });

  it('config incompleta de cada tipo', () => {
    const base = grafoValido();
    expect(erros(com(base, 'env', { tipo: 'texto', texto: '   ' })).some((e) => e.noId === 'env')).toBe(true);
    expect(erros(com(base, 'env', { tipo: 'imagem', texto: 'legenda' })).some((e) => e.noId === 'env')).toBe(true);
    expect(erros(com(base, 'mov', {})).some((e) => e.noId === 'mov')).toBe(true);
    expect(erros(com(base, 'tag', { tagId: 'nao-uuid' })).some((e) => e.noId === 'tag')).toBe(true);
    expect(erros(com(base, 'cond', { teste: 'tem_tag' })).some((e) => e.noId === 'cond')).toBe(true);
    expect(erros(com(base, 'g', { tipo: 'lead_entrou_etapa' })).some((e) => e.noId === 'g')).toBe(true);
    expect(erros(com(base, 'g', { tipo: 'tag_aplicada', tagId: TAG }))).toEqual([]);
    expect(erros(com(base, 'g', { tipo: 'mensagem_recebida', palavraChave: 'preço' }))).toEqual([]);
  });

  it('esperas entre 1 minuto e 30 dias', () => {
    const base = grafoValido();
    const msg = 'A espera precisa ficar entre 1 minuto e 30 dias.';
    expect(erros(com(base, 'esp', { quantidade: 1, unidade: 'minutos' }))).toEqual([]);
    expect(erros(com(base, 'esp', { quantidade: 30, unidade: 'dias' }))).toEqual([]);
    expect(erros(com(base, 'esp', { quantidade: 31, unidade: 'dias' }))).toContainEqual({ noId: 'esp', mensagem: msg });
    expect(erros(com(base, 'esp', { quantidade: 721, unidade: 'horas' }))).toContainEqual({ noId: 'esp', mensagem: msg });
    expect(erros(com(base, 'esp', { quantidade: 0, unidade: 'minutos' })).some((e) => e.noId === 'esp')).toBe(true);
    expect(erros(com(base, 'esp', { quantidade: 1.5, unidade: 'horas' })).some((e) => e.noId === 'esp')).toBe(true);
  });

  it('texto até 4096 caracteres', () => {
    const base = grafoValido();
    expect(erros(com(base, 'env', { tipo: 'texto', texto: 'x'.repeat(4096) }))).toEqual([]);
    expect(erros(com(base, 'env', { tipo: 'texto', texto: 'x'.repeat(4097) })).some((e) => e.noId === 'env')).toBe(true);
  });

  it('rodízio com 1 a 50 pessoas, sem repetição', () => {
    const base = grafoValido();
    const ids = Array.from({ length: 51 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    expect(erros(com(base, 'rod', { usuarioIds: [] })).some((e) => e.noId === 'rod')).toBe(true);
    expect(erros(com(base, 'rod', { usuarioIds: ids.slice(0, 50) }))).toEqual([]);
    expect(erros(com(base, 'rod', { usuarioIds: ids })).some((e) => e.noId === 'rod')).toBe(true);
    expect(erros(com(base, 'rod', { usuarioIds: [U1, U1] }))).toContainEqual({
      noId: 'rod',
      mensagem: 'usuarioIds: Há pessoas repetidas.',
    });
  });

  it('no máximo 200 nós', () => {
    const g: Grafo = { nos: [no('g', 'gatilho', { tipo: 'manual' })], arestas: [] };
    let anterior = 'g';
    for (let i = 0; i < 200; i++) {
      g.nos.push(no(`n${i}`, 'esperar_horario_comercial'));
      g.arestas.push(ar(anterior, 'padrao', `n${i}`));
      anterior = `n${i}`;
    }
    expect(erros(g)).toContainEqual({ mensagem: 'O fluxo passa do limite de 200 nós.' });
    g.nos.pop();
    g.arestas.pop();
    expect(erros(g)).toEqual([]);
  });

  it('condições de saída inválidas', () => {
    expect(erros(grafoValido(), { etapaFinal: 'sim' }).length).toBeGreaterThan(0);
    expect(erros(grafoValido(), { outra: true }).length).toBeGreaterThan(0);
  });

  it('referências de mídia, conexão e membro', () => {
    const g = grafoValido();
    g.nos[0] = no('g', 'gatilho', { tipo: 'lead_novo', conexaoId: U2 });
    g.nos.push(no('img', 'enviar_mensagem', { tipo: 'imagem', midia: { path: `${CONTA}/automacoes/x.png`, mime: 'image/png', nome: 'x.png' } }));
    g.nos.push(no('resp', 'definir_responsavel', { usuarioId: U1 }));
    g.arestas.push(ar('tag', 'padrao', 'img'));
    g.arestas.push(ar('img', 'padrao', 'resp'));
    const r = validarPublicacao(g);
    expect(r.erros).toEqual([]);
    expect(r.referencias.conexoes.get(U2)).toEqual(['g']);
    expect(r.referencias.midias.get(`${CONTA}/automacoes/x.png`)).toEqual(['img']);
    expect(r.referencias.membros.get(U1)).toEqual(['rod', 'resp']);
  });
});

describe('nó finalizar_atendimento', () => {
  it('publica sem config (chaves soltas saem), só com a saída padrao', () => {
    const g = grafoValido();
    g.nos.push(no('fim', 'finalizar_atendimento', { lixo: 1 }));
    g.arestas.push(ar('tag', 'padrao', 'fim'));
    const r = validarPublicacao(g);
    expect(r.erros).toEqual([]);
    expect(r.grafo?.nos.find((n) => n.id === 'fim')?.config).toEqual({});

    const outra = grafoValido();
    outra.nos.push(no('fim', 'finalizar_atendimento'));
    outra.arestas.push(ar('tag', 'padrao', 'fim'), ar('fim', 'sim', 'env'));
    expect(validarPublicacao(outra).erros.some((e) => e.noId === 'fim' && /Saída "sim"/.test(e.mensagem))).toBe(true);
  });
});

describe('auxiliares', () => {
  it('caminho de mídia do fluxo precisa ser da conta', () => {
    const arquivo = '66666666-6666-4666-8666-666666666666.png';
    expect(caminhoMidiaAutomacaoValido(CONTA, `${CONTA}/automacoes/${arquivo}`)).toBe(true);
    expect(caminhoMidiaAutomacaoValido(CONTA, `${U1}/automacoes/${arquivo}`)).toBe(false);
    expect(caminhoMidiaAutomacaoValido(CONTA, `${CONTA}/${U1}/${arquivo}`)).toBe(false);
    expect(caminhoMidiaAutomacaoValido(CONTA, `${CONTA}/automacoes/../x/${arquivo}`)).toBe(false);
  });

  it('proximoNo e tipoGatilhoDe', () => {
    const g = grafoValido();
    expect(proximoNo(g, 'esp', 'respondeu')).toBe('tag');
    expect(proximoNo(g, 'tag', 'padrao')).toBeNull();
    expect(tipoGatilhoDe(g)).toBe('manual');
    expect(tipoGatilhoDe(com(g, 'g', { tipo: 'outro' }))).toBeNull();
  });
});

describe('nó menu', () => {
  const opcoes = [
    { id: 'o1', texto: 'Comprar' },
    { id: 'o2', texto: 'Vender' },
  ];
  const menuGrafo = (config: Record<string, unknown>, arestas: Aresta[]): Grafo => ({
    nos: [no('g', 'gatilho', { tipo: 'manual' }), no('m', 'menu', config), no('a', 'aplicar_tag', { tagId: TAG }), no('b', 'mover_etapa', { etapaId: ETAPA })],
    arestas: [ar('g', 'padrao', 'm'), ...arestas],
  });

  it('saídas dinâmicas por opção e "não entendeu"; padrões de tempo (1 dia) e horário comercial', () => {
    const r = validarPublicacao(menuGrafo({ texto: 'Escolha', opcoes }, [ar('m', 'opcao:o1', 'a'), ar('m', 'nao_entendeu', 'b')]));
    expect(r.erros).toEqual([]);
    expect(r.grafo!.nos[1]!.config).toEqual({ texto: 'Escolha', opcoes, quantidade: 1, unidade: 'dias', soHorarioComercial: true });
  });

  it('ligação de opção que não existe, saída fixa errada e formato de saída inválido', () => {
    const r = validarPublicacao(menuGrafo({ texto: 'Escolha', opcoes }, [ar('m', 'opcao:o9', 'a'), ar('m', 'padrao', 'b')]));
    expect(r.erros).toEqual([
      { noId: 'm', mensagem: 'Há uma ligação de uma opção que não existe mais.' },
      { noId: 'm', mensagem: 'Saída "padrao" não existe neste tipo de nó.' },
    ]);
    expect(validarRascunho(menuGrafo({}, [ar('m', 'opcao:com espaço' as Aresta['saida'], 'a')])).grafo).toBeNull();
  });

  it('config: texto, 1 a 10 opções, sem repetidas (sem acento e maiúsculas), tempo de 1 minuto a 30 dias', () => {
    const erros = (config: Record<string, unknown>) =>
      validarPublicacao(menuGrafo(config, [ar('m', 'nao_entendeu', 'a'), ar('a', 'padrao', 'b')])).erros.map((e) => e.mensagem);
    expect(erros({ texto: ' ', opcoes })).toEqual(['texto: Escreva o texto do menu.']);
    expect(erros({ texto: 'X', opcoes: [] })).toEqual(['opcoes: Crie ao menos 1 opção.']);
    const onze = Array.from({ length: 11 }, (_, i) => ({ id: `o${i}`, texto: `Opção ${i}` }));
    expect(erros({ texto: 'X', opcoes: onze })).toEqual(['opcoes: No máximo 10 opções.']);
    expect(erros({ texto: 'X', opcoes: [{ id: 'o1', texto: 'Assistência' }, { id: 'o2', texto: ' assistencia ' }] })).toEqual([
      'opcoes: Há opções repetidas.',
    ]);
    expect(erros({ texto: 'X', opcoes, quantidade: 31, unidade: 'dias' })).toEqual([
      'quantidade: A espera precisa ficar entre 1 minuto e 30 dias.',
    ]);
  });
});
