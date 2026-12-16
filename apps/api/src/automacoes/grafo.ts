import { z } from 'zod';

/**
 * Grafo de uma automação (rascunho e versão publicada). Formato definido na migration
 * `20261208161254_automacoes.sql` e reaproveitado pelo editor (PR 2):
 *   { nos: [{ id, tipo, config, posicao }], arestas: [{ id, origem, saida, destino }] }
 * O nó inicial de uma execução é o destino da aresta `padrao` que sai do nó `gatilho`.
 */

export const TIPOS_NO = [
  'gatilho',
  'enviar_mensagem',
  'mover_etapa',
  'rodizio',
  'definir_responsavel',
  'finalizar_atendimento',
  'aplicar_tag',
  'remover_tag',
  'esperar_tempo',
  'esperar_resposta',
  'esperar_horario_comercial',
  'condicao',
  'menu',
] as const;
export type TipoNo = (typeof TIPOS_NO)[number];

/** Saídas fixas. O nó `menu` tem também uma saída por opção: `opcao:<id da opção>`. */
export const SAIDAS = ['padrao', 'sim', 'nao', 'respondeu', 'nao_respondeu', 'nao_entendeu'] as const;
export type SaidaFixa = (typeof SAIDAS)[number];
export type SaidaOpcao = `opcao:${string}`;
export type Saida = SaidaFixa | SaidaOpcao;

/** Id de uma opção do menu (vai dentro do nome da saída). */
export const RE_ID_OPCAO = /^[A-Za-z0-9_-]{1,32}$/;
const RE_SAIDA_OPCAO = /^opcao:[A-Za-z0-9_-]{1,32}$/;

export function saidaDaOpcao(id: string): SaidaOpcao {
  return `opcao:${id}`;
}

/** Saídas fixas de cada tipo de nó (as do menu dependem da config: ver `saidasDoNo`). */
export const SAIDAS_POR_TIPO: Readonly<Record<TipoNo, readonly SaidaFixa[]>> = {
  gatilho: ['padrao'],
  enviar_mensagem: ['padrao'],
  mover_etapa: ['padrao'],
  rodizio: ['padrao'],
  definir_responsavel: ['padrao'],
  finalizar_atendimento: ['padrao'],
  aplicar_tag: ['padrao'],
  remover_tag: ['padrao'],
  esperar_tempo: ['padrao'],
  esperar_resposta: ['respondeu', 'nao_respondeu'],
  esperar_horario_comercial: ['padrao'],
  condicao: ['sim', 'nao'],
  menu: ['nao_entendeu'],
};

/** Saídas válidas do nó: as fixas do tipo e, no menu, uma por opção (lida sem exigir config completa). */
export function saidasDoNo(no: { tipo: TipoNo; config?: Record<string, unknown> | null }): readonly Saida[] {
  if (no.tipo !== 'menu') return SAIDAS_POR_TIPO[no.tipo];
  const opcoes = Array.isArray(no.config?.opcoes) ? (no.config.opcoes as unknown[]) : [];
  const ids = opcoes
    .map((o) => (o && typeof o === 'object' ? (o as { id?: unknown }).id : undefined))
    .filter((id): id is string => typeof id === 'string' && RE_ID_OPCAO.test(id));
  return [...ids.map(saidaDaOpcao), ...SAIDAS_POR_TIPO.menu];
}

export const TIPOS_GATILHO = ['lead_entrou_etapa', 'lead_novo', 'mensagem_recebida', 'tag_aplicada', 'manual'] as const;
export type TipoGatilho = (typeof TIPOS_GATILHO)[number];

export const MOTIVOS_MOVIMENTO = ['entrada', 'reentrada_automatica', 'manual', 'automacao'] as const;
export const REENTRADAS = ['apos_terminar', 'uma_vez', 'reiniciar'] as const;

export const MAX_NOS = 200;
export const MAX_BYTES_RASCUNHO = 256 * 1024;
export const MAX_TEXTO = 4096;
export const MAX_RODIZIO = 50;
export const ESPERA_MIN_MS = 60_000;
export const ESPERA_MAX_MS = 30 * 24 * 60 * 60_000;

const uuid = z.uuid();
const uuidOpcional = z.union([z.uuid(), z.literal(''), z.null()]).optional();

// ---------------------------------------------------------------------------
// Gatilho
// ---------------------------------------------------------------------------
export const esquemaGatilho = z.discriminatedUnion('tipo', [
  z.object({
    tipo: z.literal('lead_entrou_etapa'),
    etapaId: uuid,
    motivos: z.array(z.enum(MOTIVOS_MOVIMENTO)).max(MOTIVOS_MOVIMENTO.length).optional(),
  }),
  z.object({ tipo: z.literal('lead_novo'), conexaoId: uuidOpcional }),
  z.object({
    tipo: z.literal('mensagem_recebida'),
    conexaoId: uuidOpcional,
    palavraChave: z.string().max(100).optional().nullable(),
  }),
  z.object({ tipo: z.literal('tag_aplicada'), tagId: uuid }),
  z.object({ tipo: z.literal('manual') }),
]);
export type ConfigGatilho = z.infer<typeof esquemaGatilho>;

// ---------------------------------------------------------------------------
// Nós
// ---------------------------------------------------------------------------
const unidade = z.enum(['minutos', 'horas', 'dias']);
const MS_UNIDADE = { minutos: 60_000, horas: 3_600_000, dias: 86_400_000 } as const;

export function duracaoMs(quantidade: number, u: z.infer<typeof unidade>): number {
  return quantidade * MS_UNIDADE[u];
}

const esperaNaFaixa = (c: { quantidade: number; unidade: z.infer<typeof unidade> }) => {
  const ms = duracaoMs(c.quantidade, c.unidade);
  return ms >= ESPERA_MIN_MS && ms <= ESPERA_MAX_MS;
};
const MSG_ESPERA = 'A espera precisa ficar entre 1 minuto e 30 dias.';

const esquemaEspera = z.object({ quantidade: z.number().int().positive(), unidade }).refine(esperaNaFaixa, MSG_ESPERA);

const esquemaMidia = z.object({
  path: z.string().min(1).max(300),
  mime: z.string().min(1).max(120),
  nome: z.string().trim().min(1).max(200),
});

export const esquemaEnviarMensagem = z
  .object({
    tipo: z.enum(['texto', 'imagem', 'documento']),
    texto: z.string().max(MAX_TEXTO).optional().nullable(),
    midia: esquemaMidia.optional().nullable(),
    textoSemNome: z.string().max(200).optional().nullable(),
    soHorarioComercial: z.boolean().default(true),
  })
  .superRefine((c, ctx) => {
    if (c.tipo === 'texto' && !c.texto?.trim()) {
      ctx.addIssue({ code: 'custom', path: ['texto'], message: 'Escreva o texto da mensagem.' });
    }
    if (c.tipo !== 'texto' && !c.midia) {
      ctx.addIssue({ code: 'custom', path: ['midia'], message: 'Escolha o arquivo da mensagem.' });
    }
  });
export type ConfigEnviarMensagem = z.infer<typeof esquemaEnviarMensagem>;

export const esquemaCondicao = z.discriminatedUnion('teste', [
  z.object({ teste: z.literal('tem_tag'), tagId: uuid }),
  z.object({ teste: z.literal('esta_na_etapa'), etapaId: uuid }),
  z.object({ teste: z.literal('tem_responsavel') }),
  z.object({ teste: z.literal('horario_comercial') }),
]);

export const MAX_OPCOES_MENU = 10;
export const MAX_TEXTO_OPCAO = 100;

/** Comparação de textos sem diferenciar maiúsculas, acentos e espaços. */
export function normalizarComparacao(texto: string): string {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').replace(/\s+/g, '');
}

/**
 * Menu de opções: envia o texto com as opções numeradas e espera a resposta (número ou texto da opção).
 * Resposta que não bate: manda uma vez "Não entendi…" e espera de novo; errou de novo ou passou o tempo
 * limite (`quantidade` + `unidade`, padrão 1 dia) → saída `nao_entendeu`.
 */
export const esquemaMenu = z
  .object({
    texto: z.string().max(MAX_TEXTO).refine((t) => t.trim().length > 0, 'Escreva o texto do menu.'),
    textoSemNome: z.string().max(200).optional().nullable(),
    opcoes: z
      .array(
        z.object({
          id: z.string().regex(RE_ID_OPCAO, 'Id de opção inválido.'),
          texto: z.string().trim().min(1, 'Escreva o texto da opção.').max(MAX_TEXTO_OPCAO),
        }),
      )
      .min(1, 'Crie ao menos 1 opção.')
      .max(MAX_OPCOES_MENU, `No máximo ${MAX_OPCOES_MENU} opções.`)
      .refine((l) => new Set(l.map((o) => o.id)).size === l.length, 'Há opções com o mesmo id.')
      .refine((l) => new Set(l.map((o) => normalizarComparacao(o.texto))).size === l.length, 'Há opções repetidas.'),
    quantidade: z.number().int().positive().default(1),
    unidade: unidade.default('dias'),
    soHorarioComercial: z.boolean().default(true),
  })
  .refine(esperaNaFaixa, { message: MSG_ESPERA, path: ['quantidade'] });
export type ConfigMenu = z.infer<typeof esquemaMenu>;

/** Esquema da config de cada tipo de nó (validação de publicação). */
export const ESQUEMAS_NO = {
  gatilho: esquemaGatilho,
  enviar_mensagem: esquemaEnviarMensagem,
  mover_etapa: z.object({ etapaId: uuid }),
  rodizio: z.object({
    usuarioIds: z
      .array(uuid)
      .min(1, 'Escolha ao menos 1 pessoa.')
      .max(MAX_RODIZIO, `No máximo ${MAX_RODIZIO} pessoas.`)
      .refine((l) => new Set(l).size === l.length, 'Há pessoas repetidas.'),
    soSemResponsavel: z.boolean().default(true),
  }),
  definir_responsavel: z.object({ usuarioId: uuid, soSemResponsavel: z.boolean().default(false) }),
  /** Finaliza o atendimento aberto (ou em espera) da conversa de contexto. Sem config. */
  finalizar_atendimento: z.object({}),
  aplicar_tag: z.object({ tagId: uuid }),
  remover_tag: z.object({ tagId: uuid }),
  esperar_tempo: esquemaEspera,
  esperar_resposta: esquemaEspera,
  esperar_horario_comercial: z.object({}),
  condicao: esquemaCondicao,
  menu: esquemaMenu,
} as const satisfies Record<TipoNo, z.ZodType>;

export type ConfigNo<T extends TipoNo> = z.infer<(typeof ESQUEMAS_NO)[T]>;

// ---------------------------------------------------------------------------
// Forma do grafo (rascunho)
// ---------------------------------------------------------------------------
const idNo = z.string().min(1).max(64);

export const esquemaNo = z.object({
  id: idNo,
  tipo: z.enum(TIPOS_NO),
  config: z.record(z.string(), z.unknown()).default({}),
  posicao: z.object({ x: z.number(), y: z.number() }).optional(),
});
export type No = z.infer<typeof esquemaNo>;

const esquemaSaidaAresta = z.union([
  z.enum(SAIDAS),
  z.custom<SaidaOpcao>((v) => typeof v === 'string' && RE_SAIDA_OPCAO.test(v), 'Saída inválida.'),
]);

export const esquemaAresta = z.object({
  id: idNo,
  origem: idNo,
  saida: esquemaSaidaAresta,
  destino: idNo,
});
export type Aresta = z.infer<typeof esquemaAresta>;

export const esquemaGrafo = z.object({
  nos: z.array(esquemaNo).max(1000),
  arestas: z.array(esquemaAresta).max(4000),
});
export type Grafo = z.infer<typeof esquemaGrafo>;

/** Condições de saída do fluxo (opção "saida"). */
export const esquemaSaida = z
  .object({
    etapaFinal: z.boolean().optional(),
    saiuEtapaGatilho: z.boolean().optional(),
    humanoRespondeu: z.boolean().optional(),
    tagId: uuidOpcional,
  })
  .strict();
export type OpcoesSaida = z.infer<typeof esquemaSaida>;

export interface ErroGrafo {
  noId?: string;
  mensagem: string;
}

function mensagensZod(e: z.ZodError, prefixo = ''): string[] {
  return e.issues.map((i) => {
    const campo = i.path.length ? `${i.path.join('.')}: ` : '';
    return `${prefixo}${campo}${i.message}`;
  });
}

/**
 * Validação de forma do rascunho (PATCH): estrutura, um único gatilho, teto de 256 KB.
 * O rascunho pode ter config incompleta, ciclos e nós soltos.
 */
export function validarRascunho(dados: unknown): { grafo: Grafo; erros: [] } | { grafo: null; erros: ErroGrafo[] } {
  const bytes = Buffer.byteLength(JSON.stringify(dados ?? null), 'utf8');
  if (bytes > MAX_BYTES_RASCUNHO) {
    return { grafo: null, erros: [{ mensagem: 'O fluxo passa do limite de 256 KB.' }] };
  }
  const r = esquemaGrafo.safeParse(dados);
  if (!r.success) return { grafo: null, erros: mensagensZod(r.error).map((mensagem) => ({ mensagem })) };
  const gatilhos = r.data.nos.filter((n) => n.tipo === 'gatilho');
  if (gatilhos.length !== 1) {
    return { grafo: null, erros: [{ mensagem: 'O fluxo precisa ter exatamente um gatilho.' }] };
  }
  const ids = new Set<string>();
  for (const n of r.data.nos) {
    if (ids.has(n.id)) return { grafo: null, erros: [{ noId: n.id, mensagem: 'Há dois nós com o mesmo id.' }] };
    ids.add(n.id);
  }
  return { grafo: r.data, erros: [] };
}

/** Tipo do gatilho do grafo, se a config do nó gatilho tiver um tipo válido. */
export function tipoGatilhoDe(grafo: Grafo): TipoGatilho | null {
  const tipo = grafo.nos.find((n) => n.tipo === 'gatilho')?.config.tipo;
  return TIPOS_GATILHO.includes(tipo as TipoGatilho) ? (tipo as TipoGatilho) : null;
}

/** Referências a registros da conta que a publicação precisa conferir. */
export interface Referencias {
  etapas: Map<string, string[]>;
  tags: Map<string, string[]>;
  membros: Map<string, string[]>;
  conexoes: Map<string, string[]>;
  midias: Map<string, string[]>;
}

export interface ResultadoPublicacao {
  erros: ErroGrafo[];
  /** Config do gatilho já validada (sem `tipo`). Só quando não há erros. */
  gatilho: ConfigGatilho | null;
  /** Grafo normalizado (configs com padrões aplicados). Só quando não há erros. */
  grafo: Grafo | null;
  referencias: Referencias;
}

function adicionar(m: Map<string, string[]>, id: string | null | undefined, noId: string) {
  if (!id) return;
  const l = m.get(id) ?? [];
  if (!l.includes(noId)) l.push(noId);
  m.set(id, l);
}

/**
 * Validação de publicação: DAG sem ciclo, exatamente um gatilho, todos os nós alcançáveis a partir dele,
 * saídas válidas por tipo, uma aresta por saída, config completa de cada nó e até 200 nós.
 * Não confere se os ids referenciados existem na conta (ver `conferirReferencias` em referencias.ts).
 */
export function validarPublicacao(dados: unknown, saida: unknown = {}): ResultadoPublicacao {
  const referencias: Referencias = {
    etapas: new Map(),
    tags: new Map(),
    membros: new Map(),
    conexoes: new Map(),
    midias: new Map(),
  };
  const falha = (erros: ErroGrafo[]): ResultadoPublicacao => ({ erros, gatilho: null, grafo: null, referencias });

  const forma = validarRascunho(dados);
  if (!forma.grafo) return falha(forma.erros);
  const grafo = forma.grafo;
  const erros: ErroGrafo[] = [];

  if (grafo.nos.length > MAX_NOS) erros.push({ mensagem: `O fluxo passa do limite de ${MAX_NOS} nós.` });

  const saidaOk = esquemaSaida.safeParse(saida ?? {});
  if (!saidaOk.success) {
    erros.push(...mensagensZod(saidaOk.error, 'Condições de saída: ').map((mensagem) => ({ mensagem })));
  } else if (saidaOk.data.tagId) {
    adicionar(referencias.tags, saidaOk.data.tagId, 'saida');
  }

  // Config de cada nó.
  const nos = new Map<string, No>();
  const normalizados: No[] = [];
  let gatilho: ConfigGatilho | null = null;
  for (const no of grafo.nos) {
    nos.set(no.id, no);
    const r = ESQUEMAS_NO[no.tipo].safeParse(no.config);
    if (!r.success) {
      for (const mensagem of mensagensZod(r.error)) erros.push({ noId: no.id, mensagem });
      normalizados.push(no);
      continue;
    }
    const config = r.data as Record<string, unknown>;
    normalizados.push({ ...no, config });
    coletarReferencias(no, config, referencias);
    if (no.tipo === 'gatilho') gatilho = r.data as ConfigGatilho;
  }

  // Arestas.
  const saidasUsadas = new Set<string>();
  const ids = new Set<string>();
  const filhos = new Map<string, string[]>();
  for (const a of grafo.arestas) {
    if (ids.has(a.id)) erros.push({ mensagem: `Há duas ligações com o mesmo id (${a.id}).` });
    ids.add(a.id);
    const origem = nos.get(a.origem);
    const destino = nos.get(a.destino);
    if (!origem || !destino) {
      erros.push({ noId: origem ? a.origem : undefined, mensagem: 'Há uma ligação com um nó que não existe.' });
      continue;
    }
    if (!saidasDoNo(origem).includes(a.saida)) {
      const mensagem =
        origem.tipo === 'menu' && a.saida.startsWith('opcao:')
          ? 'Há uma ligação de uma opção que não existe mais.'
          : `Saída "${a.saida}" não existe neste tipo de nó.`;
      erros.push({ noId: origem.id, mensagem });
    }
    if (destino.tipo === 'gatilho') {
      erros.push({ noId: origem.id, mensagem: 'Nenhuma ligação pode chegar ao gatilho.' });
    }
    const chave = `${a.origem}\u0000${a.saida}`;
    if (saidasUsadas.has(chave)) erros.push({ noId: origem.id, mensagem: `A saída "${a.saida}" tem mais de uma ligação.` });
    saidasUsadas.add(chave);
    const l = filhos.get(a.origem) ?? [];
    l.push(a.destino);
    filhos.set(a.origem, l);
  }

  // Alcance a partir do gatilho (BFS).
  const raiz = grafo.nos.find((n) => n.tipo === 'gatilho')!;
  const alcancaveis = new Set<string>([raiz.id]);
  const fila = [raiz.id];
  while (fila.length > 0) {
    for (const f of filhos.get(fila.shift()!) ?? []) {
      if (!alcancaveis.has(f)) {
        alcancaveis.add(f);
        fila.push(f);
      }
    }
  }
  for (const n of grafo.nos) {
    if (!alcancaveis.has(n.id)) erros.push({ noId: n.id, mensagem: 'Este nó não está ligado ao gatilho.' });
  }

  const ciclo = noEmCiclo(grafo.nos.map((n) => n.id), filhos);
  if (ciclo) erros.push({ noId: ciclo, mensagem: 'O fluxo tem um ciclo: um caminho volta para um nó anterior.' });

  if (erros.length > 0) return falha(erros);
  return { erros: [], gatilho, grafo: { nos: normalizados, arestas: grafo.arestas }, referencias };
}

/** Algum nó que está num ciclo, ou null (DFS com cores e pilha explícita). */
export function noEmCiclo(ids: string[], filhos: Map<string, string[]>): string | null {
  const cor = new Map<string, 1 | 2>();
  for (const inicio of ids) {
    if (cor.has(inicio)) continue;
    const pilha: { id: string; i: number }[] = [{ id: inicio, i: 0 }];
    cor.set(inicio, 1);
    while (pilha.length > 0) {
      const topo = pilha[pilha.length - 1]!;
      const prox = (filhos.get(topo.id) ?? [])[topo.i++];
      if (prox === undefined) {
        cor.set(topo.id, 2);
        pilha.pop();
      } else if (cor.get(prox) === 1) {
        return prox;
      } else if (!cor.has(prox)) {
        cor.set(prox, 1);
        pilha.push({ id: prox, i: 0 });
      }
    }
  }
  return null;
}

function coletarReferencias(no: No, config: Record<string, unknown>, refs: Referencias) {
  const c = config as Record<string, string | string[] | { path: string } | null | undefined>;
  switch (no.tipo) {
    case 'gatilho':
      adicionar(refs.etapas, c.etapaId as string, no.id);
      adicionar(refs.tags, c.tagId as string, no.id);
      adicionar(refs.conexoes, c.conexaoId as string, no.id);
      break;
    case 'mover_etapa':
      adicionar(refs.etapas, c.etapaId as string, no.id);
      break;
    case 'condicao':
      adicionar(refs.etapas, c.etapaId as string, no.id);
      adicionar(refs.tags, c.tagId as string, no.id);
      break;
    case 'aplicar_tag':
    case 'remover_tag':
      adicionar(refs.tags, c.tagId as string, no.id);
      break;
    case 'definir_responsavel':
      adicionar(refs.membros, c.usuarioId as string, no.id);
      break;
    case 'rodizio':
      for (const u of (c.usuarioIds as string[]) ?? []) adicionar(refs.membros, u, no.id);
      break;
    case 'enviar_mensagem':
      adicionar(refs.midias, (c.midia as { path: string } | null)?.path, no.id);
      break;
  }
}

/** Mídia de automação: `{conta}/automacoes/{uuid}.{ext}`. */
export function caminhoMidiaAutomacaoValido(contaId: string, caminho: string): boolean {
  const re = /^([0-9a-f-]{36})\/automacoes\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]{1,5}$/;
  const m = re.exec(caminho);
  return !!m && m[1] === contaId;
}

/** Destino da aresta (origem, saida). Null = fim da execução. */
export function proximoNo(grafo: Grafo, origem: string, saida: string): string | null {
  return grafo.arestas.find((a) => a.origem === origem && a.saida === saida)?.destino ?? null;
}

export const esquemaOpcoes = {
  reentrada: z.enum(REENTRADAS),
  saida: esquemaSaida,
};
