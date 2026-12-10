import { describe, expect, it } from 'vitest';
import { exportarAtendy, lerAtendy, type NomesConta } from './formato-atendy.js';
import type { Grafo, OpcoesSaida } from './grafo.js';
import { ErroArquivo, aplicarRefs, type Pacote } from './importacao.js';

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ETAPA_NOVO = ID(1);
const ETAPA_PROPOSTA = ID(2);
const TAG_VIP = ID(3);
const TAG_FRIO = ID(4);
const ANA = ID(5);
const BIA = ID(6);
const CONEXAO = ID(7);

const nomes: NomesConta = {
  etapas: new Map([
    [ETAPA_NOVO, { nome: 'Novo', funil: 'Vendas' }],
    [ETAPA_PROPOSTA, { nome: 'Proposta', funil: 'Vendas' }],
  ]),
  tags: new Map([
    [TAG_VIP, 'VIP'],
    [TAG_FRIO, 'Frio'],
  ]),
  membros: new Map([
    [ANA, 'Ana Souza'],
    [BIA, 'Bia Lima'],
  ]),
  conexoes: new Map([[CONEXAO, 'Comercial']]),
};

const grafo: Grafo = {
  nos: [
    { id: 'gatilho', tipo: 'gatilho', config: { tipo: 'mensagem_recebida', conexaoId: CONEXAO, palavraChave: 'preço' }, posicao: { x: 0, y: 0 } },
    {
      id: 'menu-1',
      tipo: 'menu',
      config: {
        texto: 'Oi {{primeiro_nome}}, escolha:',
        opcoes: [
          { id: 'o1', texto: 'Comprar' },
          { id: 'o2', texto: 'Suporte' },
        ],
        quantidade: 2,
        unidade: 'horas',
        soHorarioComercial: true,
      },
      posicao: { x: 0, y: 150 },
    },
    { id: 'mov', tipo: 'mover_etapa', config: { etapaId: ETAPA_PROPOSTA }, posicao: { x: -200, y: 300 } },
    { id: 'rod', tipo: 'rodizio', config: { usuarioIds: [ANA, BIA], soSemResponsavel: true }, posicao: { x: 200, y: 300 } },
    { id: 'cond', tipo: 'condicao', config: { teste: 'tem_tag', tagId: TAG_VIP }, posicao: { x: 200, y: 450 } },
    { id: 'resp', tipo: 'definir_responsavel', config: { usuarioId: ANA, soSemResponsavel: false }, posicao: { x: 0, y: 600 } },
    { id: 'tag', tipo: 'aplicar_tag', config: { tagId: TAG_FRIO }, posicao: { x: 0, y: 750 } },
  ],
  arestas: [
    { id: 'a1', origem: 'gatilho', saida: 'padrao', destino: 'menu-1' },
    { id: 'a2', origem: 'menu-1', saida: 'opcao:o1', destino: 'mov' },
    { id: 'a3', origem: 'menu-1', saida: 'opcao:o2', destino: 'rod' },
    { id: 'a4', origem: 'rod', saida: 'padrao', destino: 'cond' },
    { id: 'a5', origem: 'cond', saida: 'sim', destino: 'resp' },
    { id: 'a6', origem: 'menu-1', saida: 'nao_entendeu', destino: 'tag' },
  ],
};
const saida: OpcoesSaida = { etapaFinal: true, humanoRespondeu: true, tagId: TAG_FRIO };

/** Na mesma conta, a correspondência sugerida pelo nome volta para os mesmos ids. */
function reimportar(p: Pacote) {
  const porChave = new Map<string, string>();
  for (const r of p.referencias) {
    const procurar = (m: ReadonlyMap<string, unknown>, f: (v: unknown) => boolean) => [...m].find(([, v]) => f(v))?.[0];
    const id =
      r.tipo === 'etapa'
        ? procurar(nomes.etapas, (v) => (v as { nome: string }).nome === r.nome && (v as { funil: string }).funil === r.funil)
        : procurar(r.tipo === 'tag' ? nomes.tags : r.tipo === 'membro' ? nomes.membros : nomes.conexoes, (v) => v === r.nome);
    if (id) porChave.set(r.chave, id);
  }
  return p.automacoes.map((a) => ({ ...a, ...aplicarRefs(a, (c) => porChave.get(c) ?? null) }));
}

describe('formato do Atendy', () => {
  const arquivo = exportarAtendy([{ nome: 'Boas-vindas', grupo: 'Vendas', reentrada: 'uma_vez', saida, grafo }], nomes, new Date('2026-12-09T12:00:00Z'));

  it('exporta versionado, sem ids de registros, com as referências por nome', () => {
    expect(arquivo).toMatchObject({ formato: 'atendy-automacoes', versao: 1, exportado_em: '2026-12-09T12:00:00.000Z' });
    const a = arquivo.automacoes[0]!;
    expect(a).toMatchObject({ nome: 'Boas-vindas', grupo: 'Vendas', reentrada: 'uma_vez', saida: { etapaFinal: true, humanoRespondeu: true } });
    const texto = JSON.stringify(arquivo);
    for (const id of [ETAPA_PROPOSTA, TAG_VIP, TAG_FRIO, ANA, BIA, CONEXAO]) expect(texto).not.toContain(id);
    expect(a.referencias).toEqual([
      { no: 'gatilho', campo: 'conexaoId', tipo: 'conexao', nome: 'Comercial' },
      { no: 'mov', campo: 'etapaId', tipo: 'etapa', nome: 'Proposta', funil: 'Vendas' },
      { no: 'rod', campo: 'usuarioIds', tipo: 'membro', nome: 'Ana Souza' },
      { no: 'rod', campo: 'usuarioIds', tipo: 'membro', nome: 'Bia Lima' },
      { no: 'cond', campo: 'tagId', tipo: 'tag', nome: 'VIP' },
      { no: 'resp', campo: 'usuarioId', tipo: 'membro', nome: 'Ana Souza' },
      { no: 'tag', campo: 'tagId', tipo: 'tag', nome: 'Frio' },
      { no: null, campo: 'tagId', tipo: 'tag', nome: 'Frio' },
    ]);
  });

  it('exportar → importar na mesma conta dá o mesmo grafo e as mesmas opções', () => {
    const p = lerAtendy(JSON.parse(JSON.stringify(arquivo)));
    expect(p.formato).toBe('atendy');
    expect(p.avisos).toEqual([]);
    const [a] = reimportar(p);
    expect(a!.grafo).toEqual(grafo);
    expect(a!.saida).toEqual(saida);
    expect(a).toMatchObject({ nome: 'Boas-vindas', grupo: 'Vendas', reentrada: 'uma_vez' });
    // Ana aparece em dois nós e Frio em dois lugares: uma linha só na correspondência.
    expect(p.referencias.find((r) => r.nome === 'Ana Souza')!.usos).toBe(2);
    expect(p.referencias).toHaveLength(6);
  });

  it('mídia vai só com nome e tipo e volta como arquivo faltando', () => {
    const comMidia: Grafo = {
      nos: [
        { id: 'gatilho', tipo: 'gatilho', config: { tipo: 'manual' } },
        {
          id: 'img',
          tipo: 'enviar_mensagem',
          config: { tipo: 'imagem', midia: { path: `${ID(9)}/automacoes/${ID(10)}.png`, mime: 'image/png', nome: 'catalogo.png' }, soHorarioComercial: true },
        },
      ],
      arestas: [{ id: 'a', origem: 'gatilho', saida: 'padrao', destino: 'img' }],
    };
    const arq = exportarAtendy([{ nome: 'M', grupo: null, reentrada: 'apos_terminar', saida: {}, grafo: comMidia }], nomes);
    expect(arq.automacoes[0]!.grafo.nos[1]!.config.midia).toEqual({ nome: 'catalogo.png', mime: 'image/png' });
    expect(JSON.stringify(arq)).not.toContain('/automacoes/');
    const [a] = reimportar(lerAtendy(arq));
    expect(a!.grafo.nos[1]!.config).toEqual({
      tipo: 'imagem',
      midia: null,
      arquivoFaltando: 'catalogo.png',
      soHorarioComercial: true,
      importado: true,
    });
  });

  it('ids de registros dentro da config do arquivo são descartados', () => {
    const forjado = JSON.parse(JSON.stringify(arquivo));
    forjado.automacoes[0].grafo.nos[2].config.etapaId = ID(99);
    forjado.automacoes[0].referencias = [];
    const [a] = reimportar(lerAtendy(forjado));
    expect(a!.grafo.nos[2]!.config).toEqual({ importado: true });
  });

  it('arquivo inválido ou de versão mais nova → erro claro', () => {
    expect(() => lerAtendy({ ...arquivo, versao: 2 })).toThrow(/versão mais nova/);
    expect(() => lerAtendy({ ...arquivo, automacoes: [] })).toThrow(ErroArquivo);
    expect(() => lerAtendy({ ...arquivo, automacoes: [{ nome: 'X', grafo: { nos: [], arestas: [] } }] })).toThrow(/gatilho/);
    const grande = { nos: Array.from({ length: 201 }, (_, i) => ({ id: i ? `n${i}` : 'g', tipo: i ? 'esperar_horario_comercial' : 'gatilho', config: {} })), arestas: [] };
    expect(() => lerAtendy({ ...arquivo, automacoes: [{ nome: 'X', grafo: grande }] })).toThrow(/200 passos/);
  });
});
