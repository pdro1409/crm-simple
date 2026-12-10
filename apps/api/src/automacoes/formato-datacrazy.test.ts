import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { lerDataCrazy, pareceDataCrazy } from './formato-datacrazy.js';
import { validarPublicacao, type Grafo } from './grafo.js';
import { ErroArquivo, aplicarRefs, chaveEtapa } from './importacao.js';

/** Exportação real do DataCrazy com nomes, textos e ids trocados por valores falsos (mesma estrutura). */
const fixture = JSON.parse(readFileSync(new URL('./__fixtures__/datacrazy-anonimizado.json', import.meta.url), 'utf8'));

const destinoDe = (g: Grafo, origem: string, saida: string) => g.arestas.find((a) => a.origem === origem && a.saida === saida)?.destino;
const no = (g: Grafo, id: string | undefined) => g.nos.find((n) => n.id === id)!;

describe('conversor do DataCrazy (fixture anonimizada)', () => {
  const pacote = lerDataCrazy(fixture);
  const a = pacote.automacoes[0]!;
  const g = a.grafo;

  it('reconhece o formato e lê nome, grupo e reentrada', () => {
    expect(pareceDataCrazy(fixture)).toBe(true);
    expect(pareceDataCrazy({ formato: 'atendy-automacoes' })).toBe(false);
    expect(pacote.formato).toBe('datacrazy');
    expect(pacote.automacoes).toHaveLength(1);
    expect(a).toMatchObject({ nome: 'Loja Exemplo - boas-vindas', grupo: 'Loja Exemplo', reentrada: 'apos_terminar', saida: {} });
  });

  it('gatilho mensagem recebida → condição tem responsável → (criar lead ignorado) → menu', () => {
    expect(no(g, 'gatilho')).toMatchObject({ tipo: 'gatilho', config: { tipo: 'mensagem_recebida' }, posicao: { x: 0, y: 0 } });
    const cond = no(g, destinoDe(g, 'gatilho', 'padrao'));
    expect(cond).toMatchObject({ tipo: 'condicao', config: { teste: 'tem_responsavel' }, posicao: { x: 365, y: -280 } });
    // "Tem responsável" → sim não leva a lugar nenhum; não → bloco só com "criar lead" (atravessado) → menu.
    expect(destinoDe(g, cond.id, 'sim')).toBeUndefined();
    const menu = no(g, destinoDe(g, cond.id, 'nao'));
    expect(menu.tipo).toBe('menu');
    expect(menu.posicao).toEqual({ x: 1033, y: 134 });
    expect(menu.config).toEqual({
      texto: 'Olá! Bem-vindo(a) à Loja Exemplo.\n\nEscolha uma opção',
      opcoes: [
        { id: 'o1', texto: 'Quero comprar um produto' },
        { id: 'o2', texto: 'Quero vender meu produto' },
        { id: 'o3', texto: 'Assistência técnica' },
        { id: 'o4', texto: 'Acionar garantia' },
        { id: 'o5', texto: 'Fazer uma troca' },
      ],
      quantidade: 1,
      unidade: 'dias',
      soHorarioComercial: false,
    });
    expect(destinoDe(g, menu.id, 'nao_entendeu')).toBeUndefined();
  });

  it('cada opção do menu → mensagem → definir responsável → mover etapa (sequência do bloco de ações)', () => {
    const menu = g.nos.find((n) => n.tipo === 'menu')!;
    const esperado = [
      ['o1', 'Texto de exemplo para quem quer comprar. Visite www.example.test.', 'VENDAS (EQUIPE A)', 'AG. Atendimento'],
      ['o2', 'Texto de exemplo para quem quer vender: conte marca e modelo.', 'COMPRAS (EQUIPE A)', 'Ag. Atendimento'],
      ['o3', 'Texto de exemplo da assistência técnica.', 'ASSISTÊNCIA (EQUIPE A)', 'AG. ATENDIMENTO'],
      ['o4', 'Texto de exemplo da garantia.', 'GARANTIA (EQUIPE A)', 'Ag. Atendimento'],
      ['o5', 'Texto de exemplo da troca.', 'VENDAS (EQUIPE B)', 'AG. Atendimento'],
    ] as const;
    for (const [opcao, texto, funil, etapa] of esperado) {
      const msg = no(g, destinoDe(g, menu.id, `opcao:${opcao}`));
      expect(msg.config).toEqual({ tipo: 'texto', texto, soHorarioComercial: false });
      const resp = no(g, destinoDe(g, msg.id, 'padrao'));
      expect(resp).toMatchObject({ tipo: 'definir_responsavel', config: { soSemResponsavel: false } });
      const mover = no(g, destinoDe(g, resp.id, 'padrao'));
      expect(mover.tipo).toBe('mover_etapa');
      // Sequência dentro do bloco: mesma coluna, um embaixo do outro.
      expect(mover.posicao!.x).toBe(resp.posicao!.x);
      expect(mover.posicao!.y).toBe(resp.posicao!.y + 140);
      expect(destinoDe(g, mover.id, 'padrao')).toBeUndefined();
      expect(a.refs).toContainEqual({ no: mover.id, campo: 'etapaId', chave: chaveEtapa(funil, etapa) });
    }
  });

  it('referências por nome, com os usos, e avisos do que foi ignorado', () => {
    const etapas = pacote.referencias.filter((r) => r.tipo === 'etapa');
    expect(etapas).toHaveLength(5);
    expect(etapas).toContainEqual({
      chave: 'etapa:vendas (equipe b)|ag. atendimento',
      tipo: 'etapa',
      nome: 'AG. Atendimento',
      funil: 'VENDAS (EQUIPE B)',
      usos: 1,
    });
    expect(pacote.referencias.filter((r) => r.tipo === 'membro')).toEqual([
      { chave: 'membro:dc:00000000-0000-4000-8000-000000000055', tipo: 'membro', nome: 'Atendente do DataCrazy (00000000)', usos: 5 },
    ]);
    expect(pacote.referencias.filter((r) => r.tipo === 'conexao')).toEqual([
      { chave: 'conexao:dc:instancia-de-teste-01', tipo: 'conexao', nome: 'Conexão do DataCrazy (ste-01)', usos: 1 },
    ]);
    expect(pacote.avisos).toEqual(['Criar lead: sem equivalente, ignorado (6×)']);
  });

  it('com as referências escolhidas, o fluxo passa na validação de publicação', () => {
    const ids = new Map<string, string>();
    let n = 0;
    for (const r of pacote.referencias) ids.set(r.chave, `00000000-0000-4000-9000-${String(++n).padStart(12, '0')}`);
    const { grafo } = aplicarRefs(a, (c) => ids.get(c) ?? null);
    expect(grafo.nos.some((x) => x.config.importado)).toBe(false);
    expect(validarPublicacao(grafo).erros).toEqual([]);
  });

  it('referência deixada vazia: o nó fica marcado e a publicação recusa', () => {
    const { grafo } = aplicarRefs(a, () => null);
    const resp = grafo.nos.filter((x) => x.tipo === 'definir_responsavel');
    expect(resp.every((x) => x.config.importado === true && x.config.usuarioId === undefined)).toBe(true);
    // Conexão vazia = qualquer conexão: o gatilho continua completo.
    expect(no(grafo, 'gatilho').config).toEqual({ tipo: 'mensagem_recebida' });
    expect(validarPublicacao(grafo).erros.some((e) => e.noId === resp[0]!.id)).toBe(true);
  });
});

describe('conversor do DataCrazy (casos menores)', () => {
  const bloco = (id: string, type: string, options: Record<string, unknown>, x = 0) => ({ id, type, presentation: { x, y: 0 }, options });
  const arquivo = (blocks: unknown[], extra: Record<string, unknown> = {}) => ({ data: { pipelines: [], automations: [{ name: 'X', blocks, ...extra }] } });

  it('mais de 10 botões: usa 10 e avisa; saída do bloco do menu vale para "não entendeu"', () => {
    const botoes = Array.from({ length: 12 }, (_, i) => ({ text: `Opção ${i + 1}`, nextBlockId: 'fim' }));
    const p = lerDataCrazy(
      arquivo([
        bloco('t', 'trigger', { triggers: [{ name: 'message-received-trigger', options: { keywords: ['oi', 'olá'] } }], nextBlockId: 'c' }),
        bloco('c', 'chat', { messages: [{ name: 'send-text-message', options: { text: 'Escolha', buttons: botoes } }], nextBlockId: 'fim' }),
        bloco('fim', 'chat', { messages: [{ name: 'send-text-message', options: { text: 'Tchau' } }] }),
      ]),
    );
    const g = p.automacoes[0]!.grafo;
    const menu = g.nos.find((n) => n.tipo === 'menu')!;
    expect((menu.config.opcoes as unknown[]).length).toBe(10);
    expect(destinoDe(g, menu.id, 'nao_entendeu')).toBe(destinoDe(g, menu.id, 'opcao:o1'));
    expect(no(g, 'gatilho').config).toEqual({ tipo: 'mensagem_recebida', palavraChave: 'oi' });
    expect(p.avisos).toEqual(['Só a primeira palavra-chave do gatilho foi usada', 'Menu com mais de 10 botões: só os primeiros 10 foram usados']);
  });

  it('bloco desconhecido é atravessado; imagem vira arquivo faltando; sem gatilho vira disparo manual', () => {
    const p = lerDataCrazy(
      arquivo([
        bloco('w', 'webhook', { nextBlockId: 'img' }),
        bloco('img', 'chat', { messages: [{ name: 'send-image-message', options: { fileName: 'catalogo.png' } }, { name: 'send-audio-message', options: {} }] }),
      ]),
    );
    const g = p.automacoes[0]!.grafo;
    expect(no(g, 'gatilho').config).toEqual({ tipo: 'manual' });
    expect(g.nos.find((n) => n.tipo === 'enviar_mensagem')!.config).toEqual({
      tipo: 'imagem',
      texto: null,
      midia: null,
      arquivoFaltando: 'catalogo.png',
      soHorarioComercial: false,
    });
    expect(p.avisos).toEqual([
      'Bloco "webhook": sem equivalente, ignorado',
      'Mensagem "send-audio-message": sem equivalente, ignorada',
      'Automação sem gatilho: virou Disparo manual',
    ]);
  });

  it('bloco que volta para um anterior (ciclo): importa como rascunho e avisa', () => {
    const p = lerDataCrazy(
      arquivo([
        bloco('a', 'chat', { messages: [{ name: 'send-text-message', options: { text: 'primeira' } }], nextBlockId: 'b' }),
        bloco('b', 'chat', { messages: [{ name: 'send-text-message', options: { text: 'segunda' } }], nextBlockId: 'a' }),
      ]),
    );
    const g = p.automacoes[0]!.grafo;
    expect(g.nos.filter((n) => n.tipo === 'enviar_mensagem')).toHaveLength(2);
    expect(p.avisos).toContain('"X" volta para um passo anterior (ciclo): troque essa ligação no editor antes de publicar');
  });

  it('sem ciclo, sem aviso de ciclo', () => {
    const p = lerDataCrazy(arquivo([bloco('a', 'chat', { messages: [{ name: 'send-text-message', options: { text: 'oi' } }] })]));
    expect(p.avisos.some((a) => a.includes('ciclo'))).toBe(false);
  });

  it('arquivo inválido → ErroArquivo com a causa', () => {
    expect(() => lerDataCrazy({ data: { automations: [] } })).toThrow(ErroArquivo);
    expect(() => lerDataCrazy({ data: { automations: [{ name: 'X', blocks: 'nada' }] } })).toThrow(/DataCrazy inválido/);
  });
});
