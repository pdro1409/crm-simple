import type { Deps } from '../deps.js';
import type { Database, Json } from '../db/tipos.js';
import { despacharMensagem } from '../envio.js';
import { ErroApi } from '../erros.js';
import { descreverErro } from '../log.js';
import { BUCKET, caminhoMidia, mimeAceito, removerMidia } from '../midia.js';
import { ErroProvedor } from '../whatsapp/provedor.js';
import {
  ESQUEMAS_NO,
  caminhoMidiaAutomacaoValido,
  duracaoMs,
  normalizarComparacao,
  proximoNo,
  saidaDaOpcao,
  type ConfigEnviarMensagem,
  type ConfigMenu,
  type ConfigNo,
  type Grafo,
  type No,
  type Saida,
} from './grafo.js';

/** Linha devolvida por `automacoes_reivindicar`. */
export type ExecucaoReivindicada = Database['public']['Functions']['automacoes_reivindicar']['Returns'][number];
type StatusExecucao = Database['public']['Enums']['automacao_execucao_status'];
type StatusPasso = Database['public']['Enums']['automacao_passo_status'];

export interface OpcoesMotor {
  /** Máximo de nós executados por volta numa execução. */
  maxNosPorVolta?: number;
  /** Teto de mensagens de automação por lead em 24 h (somando fluxos). */
  tetoEnvios24h?: number;
  /** Ritmo por conexão: intervalo mínimo entre envios automáticos. */
  intervaloEnvioMs?: number;
  /** Duração do lease; renovada a cada nó enquanto o worker segue com a execução. */
  leaseSegundos?: number;
}

export const PADROES_MOTOR = {
  maxNosPorVolta: 50,
  tetoEnvios24h: 10,
  intervaloEnvioMs: 2000,
  leaseSegundos: 120,
} as const;

/** Erro do banco preservando o SQLSTATE e a mensagem (ex.: 55000 lease_perdido). */
export class ErroBanco extends Error {
  constructor(
    readonly code: string | undefined,
    mensagem: string,
  ) {
    super(mensagem);
    this.name = 'ErroBanco';
  }
}

interface RespostaDb<T> {
  data: T;
  error: { code?: string; message?: string } | null;
}

/** Desembrulha a resposta; erro vira ErroBanco. Para listas, `.single()` e rpc que sempre devolvem valor. */
function checar<T>(r: RespostaDb<T>): NonNullable<T> {
  if (r.error) throw new ErroBanco(r.error.code, r.error.message ?? 'erro do banco');
  return r.data as NonNullable<T>;
}

/** Como `checar`, para `.maybeSingle()` e rpc que pode devolver null. */
function talvezDb<T>(r: RespostaDb<T>): T | null {
  if (r.error) throw new ErroBanco(r.error.code, r.error.message ?? 'erro do banco');
  return r.data ?? null;
}

export function ehLeasePerdido(e: unknown): boolean {
  return e instanceof ErroBanco && e.code === '55000' && e.message === 'lease_perdido';
}

/**
 * Código curto do erro para `automacao_execucoes.ultimo_erro`, que o atendente vê. A mensagem
 * completa (que pode trazer detalhes internos) fica só no log.
 */
export function codigoErro(e: unknown): string {
  if (e instanceof ErroBanco) return `banco:${e.code || 'desconhecido'}`;
  if (e instanceof ErroProvedor) return `provedor:${e.tipo}`;
  if (e instanceof ErroApi) return `api:${e.codigo}`;
  return 'interno';
}

// ---------------------------------------------------------------------------
// Partes puras (testadas sem banco)
// ---------------------------------------------------------------------------

export function primeiroNome(nome: string): string {
  return nome.trim().split(/\s+/)[0] ?? '';
}

/**
 * Troca `{{nome}}`, `{{primeiro_nome}}` e `{{responsavel}}`. Sem nome do lead, `{{nome}}` e
 * `{{primeiro_nome}}` viram `textoSemNome` (vazio se não houver). Sem responsável, `{{responsavel}}` vira vazio.
 * Outras chaves ficam como estão.
 */
export function renderizarTexto(
  modelo: string,
  valores: { nome: string | null; responsavel: string | null },
  textoSemNome?: string | null,
): string {
  const nome = valores.nome?.trim() || null;
  const semNome = textoSemNome?.trim() ?? '';
  return modelo.replace(/\{\{\s*(nome|primeiro_nome|responsavel)\s*\}\}/g, (_m, chave: string) => {
    if (chave === 'nome') return nome ?? semNome;
    if (chave === 'primeiro_nome') return nome ? primeiroNome(nome) : semNome;
    return valores.responsavel?.trim() ?? '';
  });
}

/** Espera gravada pelo banco (`automacao_avancar`): início, fim e marco de evento saem do relógio do banco. */
export interface Esperando {
  tipo: 'tempo' | 'resposta' | 'horario_comercial';
  desde: string;
  ate: string;
  /** "Esperar resposta": id do último evento do lead quando a espera começou. */
  desdeEvento?: number;
}

export function lerEsperando(v: Json | null | undefined): Esperando | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (
    (o.tipo === 'tempo' || o.tipo === 'resposta' || o.tipo === 'horario_comercial') &&
    typeof o.desde === 'string' &&
    typeof o.ate === 'string'
  ) {
    const e: Esperando = { tipo: o.tipo, desde: o.desde, ate: o.ate };
    if (typeof o.desde_evento === 'number') e.desdeEvento = o.desde_evento;
    return e;
  }
  return null;
}

/** Venceu = o relógio do banco (`agora_banco` da reivindicação) chegou ao `ate` gravado pelo banco. */
export function esperaVenceu(esperando: Esperando, agoraBanco: string): boolean {
  return new Date(agoraBanco).getTime() >= new Date(esperando.ate).getTime();
}

/** Decisão de um "esperar resposta" ao acordar. */
export function decidirEsperaResposta(esperando: Esperando, agoraBanco: string, respondeu: boolean): Saida | 'continuar' {
  if (respondeu) return 'respondeu';
  if (esperaVenceu(esperando, agoraBanco)) return 'nao_respondeu';
  return 'continuar';
}

/** Mensagem do menu quando a resposta não bate com nenhuma opção (vai uma vez só). */
export const MENSAGEM_NAO_ENTENDI = 'Não entendi, responda com o número da opção.';

/** Texto enviado pelo nó menu: o texto, uma linha em branco e as opções numeradas ("1 - Comprar"). */
export function textoDoMenu(texto: string, opcoes: readonly { texto: string }[]): string {
  return `${texto.trimEnd()}\n\n${opcoes.map((o, i) => `${i + 1} - ${o.texto.trim()}`).join('\n')}`;
}

/**
 * Opção escolhida numa resposta: o número da opção ("2", "2.", "2)"), o texto dela ou a linha inteira como
 * foi enviada ("2 - Vender"), sem diferenciar maiúsculas, acentos e espaços. Null = não bate.
 */
export function casarOpcao(resposta: string, opcoes: readonly { id: string; texto: string }[]): string | null {
  const r = normalizarComparacao(resposta).replace(/[.!?]+$/, '');
  if (!r) return null;
  const numero = /^(\d{1,2})[.)-]?$/.exec(r);
  if (numero) return opcoes[Number(numero[1]) - 1]?.id ?? null;
  const i = opcoes.findIndex((o, n) => {
    const t = normalizarComparacao(o.texto).replace(/[.!?]+$/, '');
    return t === r || `${n + 1}-${t}` === r;
  });
  return i >= 0 ? opcoes[i]!.id : null;
}

/** Envio sem confirmação há mais que isto (pelo relógio do banco) vira falha reenviável na retomada. */
export const ENVIO_SEM_CONFIRMACAO_MS = 10 * 60_000;

/** O que o motor pede ao banco ao (re)agendar uma espera; o banco calcula `desde` e `ate`. */
type PedidoEspera =
  | { tipo: 'tempo' | 'resposta'; duracaoMs: number }
  | { tipo: 'horario_comercial'; ate: string }
  /** Mesma espera, sem mudar nada (o banco mantém desde/ate). */
  | { tipo: Esperando['tipo'] };

// ---------------------------------------------------------------------------
// Execução
// ---------------------------------------------------------------------------

/** Passo do nó que terminou; gravado por `automacao_avancar` na mesma transação do avanço. */
interface PassoFinal {
  status: Exclude<StatusPasso, 'iniciado'>;
  /** Sem `saida` num `seguir`, vale a saída seguida. */
  saida?: Saida | null;
  detalhe?: string | null;
  mensagemId?: string | null;
  /** Fecha este passo 'iniciado' (envio) em vez de criar um. */
  passoId?: string;
}

type Resultado =
  | { tipo: 'seguir'; saida: Saida; passo?: PassoFinal }
  /** Fica no mesmo nó e volta em `em` (sem `em` numa espera: no `ate` que o banco grava). O lease é solto. */
  | { tipo: 'reagendar'; em?: string; status: 'ativa' | 'esperando'; esperando?: PedidoEspera; passo?: PassoFinal }
  | { tipo: 'terminar'; status: 'concluida' | 'erro' | 'cancelada'; motivo: string; passo?: PassoFinal }
  /** O nó já gravou o passo e avançou na própria função do banco (efeito + passo + avanço atômicos). */
  | { tipo: 'avancado'; proximo: string | null };

interface Contexto {
  deps: Deps;
  exec: ExecucaoReivindicada;
  token: string;
  grafo: Grafo;
  opcoes: Required<OpcoesMotor>;
  revisaoMarcada: boolean;
}

export type ResultadoExecucao = 'ok' | 'abandonada' | 'erro';

/**
 * Roda uma execução reivindicada: antes de cada nó confere as condições de saída; executa até um Esperar,
 * um adiamento, o fim ou o teto de nós por volta. Cada nó termina com uma única gravação que fecha o passo
 * e avança (conferindo o lease). `lease_perdido` abandona a execução em silêncio; outro erro solta o lease
 * com espera crescente.
 */
export async function processarExecucao(
  deps: Deps,
  exec: ExecucaoReivindicada,
  opcoes: OpcoesMotor = {},
): Promise<ResultadoExecucao> {
  const ctx: Contexto = {
    deps,
    exec,
    token: exec.trava_token,
    grafo: exec.grafo as unknown as Grafo,
    opcoes: {
      maxNosPorVolta: opcoes.maxNosPorVolta ?? PADROES_MOTOR.maxNosPorVolta,
      tetoEnvios24h: opcoes.tetoEnvios24h ?? PADROES_MOTOR.tetoEnvios24h,
      intervaloEnvioMs: opcoes.intervaloEnvioMs ?? PADROES_MOTOR.intervaloEnvioMs,
      leaseSegundos: opcoes.leaseSegundos ?? PADROES_MOTOR.leaseSegundos,
    },
    revisaoMarcada: false,
  };
  try {
    await rodar(ctx);
    return 'ok';
  } catch (e) {
    if (ehLeasePerdido(e)) {
      deps.log.warn('automação: lease perdido; execução abandonada nesta volta', { execucaoId: exec.id });
      return 'abandonada';
    }
    deps.log.error('automação: erro ao processar execução', { execucaoId: exec.id, ...descreverErro(e) });
    try {
      checar(
        await deps.supabase.rpc('automacao_soltar_lease', {
          p_execucao_id: exec.id,
          p_trava_token: ctx.token,
          p_erro: codigoErro(e),
        }),
      );
    } catch (e2) {
      if (!ehLeasePerdido(e2)) {
        deps.log.error('automação: falha ao soltar o lease', { execucaoId: exec.id, ...descreverErro(e2) });
      }
    }
    return 'erro';
  }
}

async function rodar(ctx: Contexto): Promise<void> {
  const { exec } = ctx;
  let noId: string | null = exec.no_atual;
  // Só valem para o primeiro nó (o nó em que a execução parou).
  let esperando = exec.status === 'esperando' ? lerEsperando(exec.esperando) : null;
  let retomada: Retomada | null = exec.passo_iniciado_id
    ? {
        passoId: exec.passo_iniciado_id,
        mensagemId: exec.passo_iniciado_mensagem_id ?? null,
        provedorEm: exec.passo_iniciado_provedor_em ?? null,
      }
    : null;

  // Defesa: o nó atual já tem passo final com saída (rodou, mas a execução não avançou). Segue pela saída
  // gravada sem rodar o nó de novo (sem reenviar mensagem nem andar o rodízio).
  if (!retomada && noId && exec.passo_final_saida) {
    ctx.deps.log.warn('automação: nó atual já concluído; seguindo pela saída gravada', { execucaoId: exec.id, noId });
    const prox = proximoNo(ctx.grafo, noId, exec.passo_final_saida);
    if (!prox) {
      await avancar(ctx, { status: 'concluida', proximoNo: noId });
      return;
    }
    await avancar(ctx, { status: 'ativa', proximoNo: prox });
    noId = prox;
    esperando = null;
  }

  for (let i = 0; i < ctx.opcoes.maxNosPorVolta; i++) {
    if (!noId) {
      await avancar(ctx, { status: 'concluida', proximoNo: null });
      return;
    }
    const no = ctx.grafo.nos.find((n) => n.id === noId);
    if (!no) {
      await avancar(ctx, { status: 'erro', proximoNo: noId, motivo: 'no_inexistente' });
      return;
    }

    // Retomada de envio já iniciado: fecha o passo antes de qualquer outra coisa (a mensagem já existe).
    const retomarEnvio = retomada !== null && (no.tipo === 'enviar_mensagem' || no.tipo === 'menu');
    if (!retomarEnvio) {
      const motivo = talvezDb(await ctx.deps.supabase.rpc('automacao_checar_saida', { p_execucao_id: exec.id }));
      if (motivo) {
        await avancar(ctx, { status: 'cancelada', proximoNo: no.id, motivo });
        return;
      }
    }

    const r = await executarNo(ctx, no, esperando, retomarEnvio ? retomada : null);
    esperando = null;
    retomada = null;

    if (r.tipo === 'avancado') {
      if (!r.proximo) return;
      noId = r.proximo;
      continue;
    }
    if (r.tipo === 'terminar') {
      await avancar(ctx, { status: r.status, proximoNo: no.id, motivo: r.motivo, no, passo: r.passo });
      return;
    }
    if (r.tipo === 'reagendar') {
      await avancar(ctx, {
        status: r.status,
        proximoNo: no.id,
        em: r.em,
        esperando: r.esperando,
        soltar: true,
        no,
        passo: r.passo,
      });
      return;
    }
    const passo = r.passo ? { ...r.passo, saida: r.passo.saida === undefined ? r.saida : r.passo.saida } : undefined;
    const prox = proximoNo(ctx.grafo, no.id, r.saida);
    if (!prox) {
      await avancar(ctx, { status: 'concluida', proximoNo: no.id, no, passo });
      return;
    }
    // 'ativa' com proximo_em = agora: o lease continua com este worker (e é renovado).
    await avancar(ctx, { status: 'ativa', proximoNo: prox, no, passo });
    noId = prox;
  }
  // Teto de nós por volta: solta o lease; a próxima volta continua.
  await avancar(ctx, { status: 'ativa', proximoNo: noId, soltar: true });
}

/** Fecha o nó (passo) e move a execução numa só chamada (`automacao_avancar`, uma transação). */
async function avancar(
  ctx: Contexto,
  a: {
    status: StatusExecucao;
    proximoNo: string | null;
    motivo?: string;
    em?: string;
    esperando?: PedidoEspera;
    soltar?: boolean;
    /** Nó do passo (obrigatório quando há `passo` sem `passoId`). */
    no?: Pick<No, 'id' | 'tipo'>;
    passo?: PassoFinal;
  },
) {
  const p = a.passo;
  checar(
    await ctx.deps.supabase.rpc('automacao_avancar', {
      p_execucao_id: ctx.exec.id,
      p_trava_token: ctx.token,
      p_proximo_no: a.proximoNo as string,
      p_status: a.status,
      p_lease_segundos: ctx.opcoes.leaseSegundos,
      ...(a.motivo !== undefined ? { p_motivo_fim: a.motivo } : {}),
      ...(a.em !== undefined ? { p_proximo_em: a.em } : {}),
      ...(a.esperando !== undefined ? { p_esperando: pedidoEsperaJson(a.esperando) } : {}),
      ...(a.soltar ? { p_soltar_lease: true } : {}),
      ...(p
        ? {
            p_passo_status: p.status,
            ...(a.no ? { p_passo_no_id: a.no.id, p_passo_no_tipo: a.no.tipo } : {}),
            ...(p.saida ? { p_passo_saida: p.saida } : {}),
            ...(p.detalhe ? { p_passo_detalhe: p.detalhe } : {}),
            ...(p.mensagemId ? { p_passo_mensagem_id: p.mensagemId } : {}),
            ...(p.passoId ? { p_passo_id: p.passoId } : {}),
          }
        : {}),
    }),
  );
}

function pedidoEsperaJson(p: PedidoEspera): Json {
  if ('duracaoMs' in p) return { tipo: p.tipo, duracao_ms: p.duracaoMs };
  if ('ate' in p) return { tipo: p.tipo, ate: p.ate };
  return { tipo: p.tipo };
}

const seguir = (saida: Saida = 'padrao', passo?: PassoFinal): Resultado => ({ tipo: 'seguir', saida, passo });

/**
 * Referência quebrada (etapa, tag, membro, conexão ou arquivo que não existe mais): passo `erro`,
 * fluxo marcado com `precisa_revisao`. Ação segue por `padrao`; condição termina em erro.
 */
async function referenciaQuebrada(ctx: Contexto, no: No, detalhe: string): Promise<Resultado> {
  await marcarRevisao(ctx);
  if (no.tipo === 'condicao') {
    return { tipo: 'terminar', status: 'erro', motivo: 'referencia_quebrada', passo: { status: 'erro', saida: null, detalhe } };
  }
  return seguir('padrao', { status: 'erro', detalhe });
}

async function marcarRevisao(ctx: Contexto) {
  if (ctx.revisaoMarcada) return;
  checar(
    await ctx.deps.supabase.rpc('marcar_precisa_revisao', {
      p_conta_id: ctx.exec.conta_id,
      p_automacao_id: ctx.exec.automacao_id,
    }),
  );
  ctx.revisaoMarcada = true;
}

interface Retomada {
  passoId: string;
  mensagemId: string | null;
  /** Quando a mensagem foi passada ao provedor; null = nunca foi. */
  provedorEm: string | null;
}

async function executarNo(ctx: Contexto, no: No, esperando: Esperando | null, retomada: Retomada | null): Promise<Resultado> {
  if (no.tipo === 'gatilho') return seguir();
  const parse = ESQUEMAS_NO[no.tipo].safeParse(no.config);
  if (!parse.success) {
    // Não acontece com versão validada na publicação; protege contra grafo antigo ou editado à mão.
    if (no.tipo === 'condicao') {
      return { tipo: 'terminar', status: 'erro', motivo: 'config_invalida', passo: { status: 'erro', saida: null, detalhe: 'config_invalida' } };
    }
    if (no.tipo === 'menu') return seguir('nao_entendeu', { status: 'erro', detalhe: 'config_invalida' });
    return seguir('padrao', { status: 'erro', detalhe: 'config_invalida' });
  }
  const cfg = parse.data;
  switch (no.tipo) {
    case 'enviar_mensagem':
      return enviarMensagem(ctx, no, cfg as ConfigEnviarMensagem, retomada);
    case 'mover_etapa':
      return moverEtapa(ctx, no, cfg as ConfigNo<'mover_etapa'>);
    case 'rodizio':
      return rodizio(ctx, no, cfg as ConfigNo<'rodizio'>);
    case 'definir_responsavel':
      return definirResponsavel(ctx, no, cfg as ConfigNo<'definir_responsavel'>);
    case 'finalizar_atendimento':
      return finalizarAtendimento(ctx, no);
    case 'aplicar_tag':
      return mexerNaTag(ctx, no, 'automacao_aplicar_tag', (cfg as ConfigNo<'aplicar_tag'>).tagId);
    case 'remover_tag':
      return mexerNaTag(ctx, no, 'automacao_remover_tag', (cfg as ConfigNo<'remover_tag'>).tagId);
    case 'esperar_tempo':
      return esperarTempo(ctx, cfg as ConfigNo<'esperar_tempo'>, esperando);
    case 'esperar_resposta':
      return esperarResposta(ctx, cfg as ConfigNo<'esperar_resposta'>, esperando);
    case 'esperar_horario_comercial':
      return esperarHorarioComercial(ctx);
    case 'condicao':
      return condicao(ctx, no, cfg as ConfigNo<'condicao'>);
    case 'menu':
      return menu(ctx, no, cfg as ConfigMenu, esperando, retomada);
  }
}

// ---------------------------------------------------------------------------
// Consultas
// ---------------------------------------------------------------------------

async function horarioAberto(ctx: Contexto): Promise<boolean> {
  return !!checar(
    await ctx.deps.supabase.rpc('horario_comercial_aberto', { p_conta_id: ctx.exec.conta_id }),
  );
}

async function proximaAbertura(ctx: Contexto): Promise<string | null> {
  return (
    (talvezDb(
      await ctx.deps.supabase.rpc('proxima_abertura', { p_conta_id: ctx.exec.conta_id }),
    ) as string | null) ?? null
  );
}

async function etapaExiste(ctx: Contexto, etapaId: string): Promise<boolean> {
  const r = talvezDb(
    await ctx.deps.supabase.from('etapas').select('id').eq('id', etapaId).eq('conta_id', ctx.exec.conta_id).maybeSingle(),
  );
  return !!r;
}

/**
 * Condição "está na etapa": com negócio na execução (lido do banco: o nó mover etapa pode tê-lo trocado nesta volta),
 * a etapa desse negócio; sem negócio, se o lead tem algum negócio nessa etapa.
 */
async function negocioNaEtapa(ctx: Contexto, etapaId: string): Promise<boolean> {
  const exec = checar(
    await ctx.deps.supabase
      .from('automacao_execucoes')
      .select('negocio_id')
      .eq('id', ctx.exec.id)
      .eq('conta_id', ctx.exec.conta_id)
      .single(),
  );
  if (exec.negocio_id) {
    const negocio = talvezDb(
      await ctx.deps.supabase
        .from('negocios')
        .select('etapa_id')
        .eq('id', exec.negocio_id)
        .eq('conta_id', ctx.exec.conta_id)
        .maybeSingle(),
    );
    if (negocio) return negocio.etapa_id === etapaId;
  }
  const algum = checar(
    await ctx.deps.supabase
      .from('negocios')
      .select('id')
      .eq('conta_id', ctx.exec.conta_id)
      .eq('lead_id', ctx.exec.lead_id)
      .eq('etapa_id', etapaId)
      .limit(1),
  );
  return algum.length > 0;
}

async function tagExiste(ctx: Contexto, tagId: string): Promise<boolean> {
  const r = talvezDb(
    await ctx.deps.supabase.from('tags').select('id').eq('id', tagId).eq('conta_id', ctx.exec.conta_id).maybeSingle(),
  );
  return !!r;
}

async function conversaDeContexto(ctx: Contexto) {
  if (!ctx.exec.conversa_id) return null;
  return talvezDb(
    await ctx.deps.supabase
      .from('conversas')
      .select('id, responsavel_id, situacao, conexao:conexoes!inner(id, status)')
      .eq('id', ctx.exec.conversa_id)
      .eq('conta_id', ctx.exec.conta_id)
      .maybeSingle(),
  );
}

/** Motivo do passo pulado quando a conversa de contexto está arquivada (e erro do banco com o mesmo nome). */
export const CONVERSA_ARQUIVADA = 'conversa_arquivada';

/** Próximo nó pela saída `padrao` (ações têm só essa saída): as funções de efeito já avançam para ele. */
const proximoPadrao = (ctx: Contexto, no: No) => proximoNo(ctx.grafo, no.id, 'padrao');

// ---------------------------------------------------------------------------
// Nós
// ---------------------------------------------------------------------------

async function enviarMensagem(
  ctx: Contexto,
  no: No,
  cfg: ConfigEnviarMensagem,
  retomada: Retomada | null,
): Promise<Resultado> {
  // Retomada: o passo 'iniciado' (com a mensagem) foi gravado antes do provedor. Nunca reenvia.
  if (retomada) return retomarEnvio(ctx, retomada);
  return despachar(ctx, no, cfg);
}

/** O que `despachar` envia: o enviar_mensagem e o menu (texto do menu, ou o "Não entendi"). */
type Envio = Pick<ConfigEnviarMensagem, 'tipo' | 'texto' | 'midia' | 'textoSemNome' | 'soHorarioComercial'>;

/**
 * Envia uma mensagem do fluxo pela conversa de contexto. Termina com `seguir('padrao')` e o passo (ok, erro,
 * pulado) ou com `reagendar` (fora do horário comercial, ritmo da conexão).
 */
async function despachar(ctx: Contexto, no: No, cfg: Envio): Promise<Resultado> {
  const { deps, exec } = ctx;

  // Checagem rápida do teto (a que vale é a de automacao_iniciar_envio, sob a trava do lead).
  const envios = checar(await deps.supabase.rpc('automacao_envios_24h', { p_lead_id: exec.lead_id })) ?? 0;
  if (envios >= ctx.opcoes.tetoEnvios24h) return seguir('padrao', { status: 'pulado', detalhe: 'teto_24h' });

  const conversa = await conversaDeContexto(ctx);
  if (!conversa) return seguir('padrao', { status: 'erro', detalhe: 'sem_conversa' });
  // Conversa arquivada não recebe mensagem de automação (o banco confere de novo em automacao_iniciar_envio).
  if (conversa.situacao === 'arquivada') return seguir('padrao', { status: 'pulado', detalhe: CONVERSA_ARQUIVADA });
  if (conversa.conexao.status !== 'conectado') return seguir('padrao', { status: 'erro', detalhe: 'conexao_desconectada' });

  if (cfg.soHorarioComercial && !(await horarioAberto(ctx))) {
    const em = await proximaAbertura(ctx);
    if (!em) return seguir('padrao', { status: 'erro', detalhe: 'sem_horario_comercial' });
    return { tipo: 'reagendar', em, status: 'ativa', passo: { status: 'adiado', saida: null, detalhe: `adiado_ate:${em}` } };
  }

  const midia = cfg.tipo === 'texto' ? null : (cfg.midia ?? null);
  if (midia) {
    let existe = caminhoMidiaAutomacaoValido(exec.conta_id, midia.path);
    if (existe) {
      const { data } = await deps.supabase.storage.from(BUCKET).exists(midia.path);
      existe = !!data;
    }
    if (!existe) return referenciaQuebrada(ctx, no, 'midia_inexistente');
  }

  const valores = await valoresDasVariaveis(ctx, conversa.responsavel_id);
  const texto = renderizarTexto(cfg.texto ?? '', valores, cfg.textoSemNome).trim();
  if (cfg.tipo === 'texto' && !texto) return seguir('padrao', { status: 'erro', detalhe: 'texto_vazio' });

  // Ritmo por conexão: ainda não é a vez → reagenda sem passo.
  const vez = talvezDb(
    await deps.supabase.rpc('automacao_reservar_envio', {
      p_conexao_id: conversa.conexao.id,
      p_intervalo_ms: ctx.opcoes.intervaloEnvioMs,
    }),
  ) as string | null;
  if (vez) return { tipo: 'reagendar', em: vez, status: 'ativa' };

  // A mídia do fluxo é copiada para a pasta da conversa: o chat lê pela policy da conversa
  // e o arquivo do fluxo pode mudar ou sumir sem afetar a mensagem já enviada.
  let caminho: string | null = null;
  const mime = midia ? mimeAceito(midia.mime) : null;
  if (midia) {
    caminho = caminhoMidia(exec.conta_id, conversa.id, mime);
    const { error } = await deps.supabase.storage.from(BUCKET).copy(midia.path, caminho);
    if (error) throw new Error(`Falha ao copiar a mídia da automação: ${error.message}`);
  }

  const inicio = await deps.supabase.rpc('automacao_iniciar_envio', {
    p_conta_id: exec.conta_id,
    p_execucao_id: exec.id,
    p_trava_token: ctx.token,
    p_no_id: no.id,
    p_tipo: cfg.tipo,
    p_texto: (texto || null) as string,
    p_teto_24h: ctx.opcoes.tetoEnvios24h,
    ...(midia && caminho && mime ? { p_midia_path: caminho, p_midia_mime: mime, p_midia_nome: midia.nome } : {}),
  });
  if (inicio.error?.message === CONVERSA_ARQUIVADA) {
    // Arquivada depois da checagem acima: nada foi gravado (a exceção desfaz a transação).
    if (caminho) await removerCopiaOrfa(ctx, caminho);
    return seguir('padrao', { status: 'pulado', detalhe: CONVERSA_ARQUIVADA });
  }
  if (inicio.error) {
    // A transação pode ter sido gravada e só a resposta se perdeu (erro de rede): só apaga a cópia se
    // nenhuma mensagem aponta para ela. A retomada fecha o passo sem reenviar.
    if (caminho) await removerCopiaOrfa(ctx, caminho);
    throw new ErroBanco(inicio.error.code, inicio.error.message ?? 'erro do banco');
  }
  const linha = inicio.data?.[0];
  if (!linha) throw new Error('automacao_iniciar_envio não devolveu o passo');
  if (linha.status === 'pulado' || !linha.passo_id || !linha.mensagem_id) {
    if (caminho) await removerCopiaOrfa(ctx, caminho);
    return seguir('padrao', { status: 'pulado', detalhe: 'teto_24h' });
  }

  // Marca que a mensagem vai ao provedor agora: na retomada, sem esta marca, ela certamente não saiu.
  checar(
    await deps.supabase.rpc('automacao_marcar_envio', {
      p_execucao_id: exec.id,
      p_trava_token: ctx.token,
      p_passo_id: linha.passo_id,
    }),
  );

  // Mesmo caminho do envio do CRM: provedor → confirmar_envio/falhar_envio; timeout fica pendente.
  const msg = await despacharMensagem(deps, linha.mensagem_id, exec.conta_id);
  if (msg.status === 'falhou') {
    return seguir('padrao', { status: 'erro', passoId: linha.passo_id, detalhe: msg.erro ?? 'envio_falhou' });
  }
  return seguir('padrao', {
    status: 'ok',
    passoId: linha.passo_id,
    detalhe: msg.status === 'pendente' ? 'sem_confirmacao_do_provedor' : null,
  });
}

/**
 * Retomada de um envio cujo passo ficou 'iniciado' (queda ou erro depois de gravar a mensagem):
 *  - mensagem sumiu → erro;
 *  - mensagem `falhou` → erro;
 *  - mensagem `pendente` que nunca foi ao provedor (sem `provedor_em`) → marca a mensagem `falhou`
 *    ("envio interrompido"), que o atendente pode reenviar pelo chat, e fecha o passo com erro. Não reenvia
 *    sozinho: a retomada pode acontecer bem depois (lease de 2 min + espera crescente), fora do horário e do
 *    contexto em que o nó decidiu enviar; e não fecha como `ok`, porque a mensagem não saiu;
 *  - mensagem `pendente` sem `externo_id` que foi ao provedor há menos de 10 min (relógio do banco) → fica no
 *    nó e volta a checar quando fizer 10 min (o eco do WhatsApp ainda pode chegar e confirmar);
 *  - mensagem `pendente` sem `externo_id` que foi ao provedor há 10 min ou mais → marca `falhou` ("envio sem
 *    confirmação"), reenviável pelo atendente, e fecha o passo com erro. Não reenvia sozinho (duplicaria se
 *    tiver saído);
 *  - `pendente` com `externo_id`, enviada/entregue/lida → `ok`.
 */
async function retomarEnvio(ctx: Contexto, retomada: Retomada): Promise<Resultado> {
  const { deps, exec } = ctx;
  const msg = retomada.mensagemId
    ? talvezDb(
        await deps.supabase
          .from('mensagens')
          .select('status, erro, externo_id')
          .eq('id', retomada.mensagemId)
          .eq('conta_id', exec.conta_id)
          .maybeSingle(),
      )
    : null;
  const passoId = retomada.passoId;
  if (!msg) return seguir('padrao', { status: 'erro', passoId, detalhe: 'mensagem_inexistente' });
  if (msg.status === 'falhou') return seguir('padrao', { status: 'erro', passoId, detalhe: msg.erro ?? 'envio_falhou' });
  if (msg.status === 'pendente' && !retomada.provedorEm) {
    checar(
      await deps.supabase.rpc('falhar_envio', {
        p_conta_id: exec.conta_id,
        p_mensagem_id: retomada.mensagemId as string,
        p_erro: 'Envio interrompido antes de chegar ao WhatsApp. Reenvie se ainda fizer sentido.',
      }),
    );
    return seguir('padrao', { status: 'erro', passoId, detalhe: 'envio_interrompido' });
  }
  if (msg.status === 'pendente' && !msg.externo_id && retomada.provedorEm) {
    const limite = new Date(retomada.provedorEm).getTime() + ENVIO_SEM_CONFIRMACAO_MS;
    if (new Date(exec.agora_banco).getTime() < limite) {
      // Passo continua 'iniciado'; a próxima reivindicação cai aqui de novo.
      return { tipo: 'reagendar', em: new Date(limite).toISOString(), status: 'ativa' };
    }
    checar(
      await deps.supabase.rpc('falhar_envio', {
        p_conta_id: exec.conta_id,
        p_mensagem_id: retomada.mensagemId as string,
        p_erro: 'Envio sem confirmação do WhatsApp. Confira com o lead e reenvie se ainda fizer sentido.',
      }),
    );
    return seguir('padrao', { status: 'erro', passoId, detalhe: 'envio_sem_confirmacao' });
  }
  return seguir('padrao', { status: 'ok', passoId });
}

/** Apaga a cópia da mídia só se nenhuma mensagem aponta para ela (na dúvida, deixa o arquivo). */
async function removerCopiaOrfa(ctx: Contexto, caminho: string) {
  const { deps, exec } = ctx;
  try {
    const r = await deps.supabase
      .from('mensagens')
      .select('id')
      .eq('conta_id', exec.conta_id)
      .eq('midia_path', caminho)
      .limit(1);
    if (r.error || (r.data ?? []).length > 0) return;
    await removerMidia(deps, caminho);
  } catch (e) {
    deps.log.warn('falha ao remover mídia órfã', descreverErro(e));
  }
}

async function valoresDasVariaveis(ctx: Contexto, responsavelId: string | null) {
  const lead = checar(
    await ctx.deps.supabase.from('leads').select('nome').eq('id', ctx.exec.lead_id).eq('conta_id', ctx.exec.conta_id).single(),
  );
  let responsavel: string | null = null;
  if (responsavelId) {
    const m = talvezDb(
      await ctx.deps.supabase
        .from('membros')
        .select('nome')
        .eq('conta_id', ctx.exec.conta_id)
        .eq('usuario_id', responsavelId)
        .maybeSingle(),
    );
    responsavel = m?.nome ?? null;
  }
  return { nome: lead.nome, responsavel };
}

async function moverEtapa(ctx: Contexto, no: No, cfg: ConfigNo<'mover_etapa'>): Promise<Resultado> {
  if (!(await etapaExiste(ctx, cfg.etapaId))) return referenciaQuebrada(ctx, no, 'etapa_inexistente');
  const proximo = proximoPadrao(ctx, no);
  const r = await ctx.deps.supabase.rpc('automacao_mover_etapa', {
    p_conta_id: ctx.exec.conta_id,
    p_execucao_id: ctx.exec.id,
    p_trava_token: ctx.token,
    p_no_id: no.id,
    p_etapa_id: cfg.etapaId,
    p_lease_segundos: ctx.opcoes.leaseSegundos,
    ...(proximo ? { p_proximo_no: proximo } : {}),
  });
  if (r.error?.code === '22023') return referenciaQuebrada(ctx, no, r.error.message || 'etapa_invalida');
  checar(r);
  return { tipo: 'avancado', proximo };
}

async function rodizio(ctx: Contexto, no: No, cfg: ConfigNo<'rodizio'>): Promise<Resultado> {
  // Quem saiu da conta é pulado pelo rodízio; o fluxo fica marcado para revisão.
  const membros = checar(
    await ctx.deps.supabase
      .from('membros')
      .select('usuario_id')
      .eq('conta_id', ctx.exec.conta_id)
      .in('usuario_id', cfg.usuarioIds),
  );
  if (membros.length < cfg.usuarioIds.length) await marcarRevisao(ctx);

  const proximo = proximoPadrao(ctx, no);
  checar(
    await ctx.deps.supabase.rpc('automacao_rodizio', {
      p_conta_id: ctx.exec.conta_id,
      p_execucao_id: ctx.exec.id,
      p_trava_token: ctx.token,
      p_no_id: no.id,
      p_usuario_ids: cfg.usuarioIds,
      p_so_sem_responsavel: cfg.soSemResponsavel,
      p_lease_segundos: ctx.opcoes.leaseSegundos,
      ...(proximo ? { p_proximo_no: proximo } : {}),
    }),
  );
  return { tipo: 'avancado', proximo };
}

async function definirResponsavel(ctx: Contexto, no: No, cfg: ConfigNo<'definir_responsavel'>): Promise<Resultado> {
  const proximo = proximoPadrao(ctx, no);
  const linhas = checar(
    await ctx.deps.supabase.rpc('automacao_definir_responsavel', {
      p_conta_id: ctx.exec.conta_id,
      p_execucao_id: ctx.exec.id,
      p_trava_token: ctx.token,
      p_no_id: no.id,
      p_usuario_id: cfg.usuarioId,
      p_so_sem_responsavel: cfg.soSemResponsavel,
      p_lease_segundos: ctx.opcoes.leaseSegundos,
      ...(proximo ? { p_proximo_no: proximo } : {}),
    }),
  );
  // Referência quebrada: o passo 'erro' já foi gravado pela função; aqui só marca o fluxo para revisão.
  if (linhas[0]?.detalhe === 'membro_inexistente') await marcarRevisao(ctx);
  return { tipo: 'avancado', proximo };
}

/**
 * Nó finalizar_atendimento: efeito, passo e avanço na mesma transação (automacao_finalizar_atendimento). O passo
 * fica 'ok' (com o número do atendimento), 'pulado' (atendimento_nao_aberto: conversa finalizada ou arquivada) ou
 * 'erro' (sem_conversa). `lease_perdido` sobe como nos outros nós.
 */
async function finalizarAtendimento(ctx: Contexto, no: No): Promise<Resultado> {
  const proximo = proximoPadrao(ctx, no);
  checar(
    await ctx.deps.supabase.rpc('automacao_finalizar_atendimento', {
      p_conta_id: ctx.exec.conta_id,
      p_execucao_id: ctx.exec.id,
      p_trava_token: ctx.token,
      p_no_id: no.id,
      p_lease_segundos: ctx.opcoes.leaseSegundos,
      ...(proximo ? { p_proximo_no: proximo } : {}),
    }),
  );
  return { tipo: 'avancado', proximo };
}

async function mexerNaTag(
  ctx: Contexto,
  no: No,
  funcao: 'automacao_aplicar_tag' | 'automacao_remover_tag',
  tagId: string,
): Promise<Resultado> {
  const proximo = proximoPadrao(ctx, no);
  const r = await ctx.deps.supabase.rpc(funcao, {
    p_conta_id: ctx.exec.conta_id,
    p_execucao_id: ctx.exec.id,
    p_trava_token: ctx.token,
    p_no_id: no.id,
    p_tag_id: tagId,
    p_lease_segundos: ctx.opcoes.leaseSegundos,
    ...(proximo ? { p_proximo_no: proximo } : {}),
  });
  if (r.error?.code === '22023') return referenciaQuebrada(ctx, no, 'tag_inexistente');
  checar(r);
  return { tipo: 'avancado', proximo };
}

async function esperarTempo(ctx: Contexto, cfg: ConfigNo<'esperar_tempo'>, esperando: Esperando | null): Promise<Resultado> {
  if (esperando?.tipo === 'tempo') {
    if (esperaVenceu(esperando, ctx.exec.agora_banco)) return seguir('padrao', { status: 'ok' });
    return { tipo: 'reagendar', status: 'esperando', esperando: { tipo: 'tempo' } };
  }
  return {
    tipo: 'reagendar',
    status: 'esperando',
    esperando: { tipo: 'tempo', duracaoMs: duracaoMs(cfg.quantidade, cfg.unidade) },
  };
}

/**
 * Respondeu = chegou evento `mensagem_recebida` do lead depois do marco gravado pelo banco no início da
 * espera (ordem de chegada; uma mensagem atrasada com horário antigo do WhatsApp também conta).
 */
async function leadRespondeu(ctx: Contexto, esperando: Esperando): Promise<boolean> {
  let q = ctx.deps.supabase
    .from('automacao_eventos')
    .select('id')
    .eq('conta_id', ctx.exec.conta_id)
    .eq('lead_id', ctx.exec.lead_id)
    .eq('tipo', 'mensagem_recebida');
  q = esperando.desdeEvento !== undefined ? q.gt('id', esperando.desdeEvento) : q.gt('criado_em', esperando.desde);
  return checar(await q.limit(1)).length > 0;
}

async function esperarResposta(
  ctx: Contexto,
  cfg: ConfigNo<'esperar_resposta'>,
  esperando: Esperando | null,
): Promise<Resultado> {
  if (esperando?.tipo === 'resposta') {
    const decisao = decidirEsperaResposta(esperando, ctx.exec.agora_banco, await leadRespondeu(ctx, esperando));
    if (decisao === 'continuar') return { tipo: 'reagendar', status: 'esperando', esperando: { tipo: 'resposta' } };
    return seguir(decisao, { status: 'ok' });
  }
  // O banco grava início, fim e o marco de chegada (desde_evento), e acorda na hora se a resposta já chegou.
  return {
    tipo: 'reagendar',
    status: 'esperando',
    esperando: { tipo: 'resposta', duracaoMs: duracaoMs(cfg.quantidade, cfg.unidade) },
  };
}

/** Mensagem do lead depois de um marco: id do evento (ordem de chegada) e texto (sem texto = ''). */
interface Resposta {
  evento: number;
  texto: string;
}

/** Respostas lidas de uma vez: as de depois do aviso (decidem o erro) e as de antes (só procuram uma opção). */
const RESPOSTAS_POR_LEITURA = 20;
const RESPOSTAS_ANTES_DO_AVISO = 200;

/**
 * Mensagens que o lead mandou depois de um marco, na ordem de chegada (as `limite` primeiras): `desdeEvento` (id do
 * evento) ou, sem ele, `desde` (instante do banco).
 */
async function respostasDesde(
  ctx: Contexto,
  marco: Pick<Esperando, 'desde' | 'desdeEvento'>,
  limite = RESPOSTAS_POR_LEITURA,
): Promise<Resposta[]> {
  let q = ctx.deps.supabase
    .from('automacao_eventos')
    .select('id, dados')
    .eq('conta_id', ctx.exec.conta_id)
    .eq('lead_id', ctx.exec.lead_id)
    .eq('tipo', 'mensagem_recebida');
  q = marco.desdeEvento !== undefined ? q.gt('id', marco.desdeEvento) : q.gt('criado_em', marco.desde);
  const eventos = checar(await q.order('id').limit(limite));
  const ids = eventos
    .map((e) => (e.dados as { mensagem_id?: unknown } | null)?.mensagem_id)
    .filter((id): id is string => typeof id === 'string');
  const textos = new Map<string, string>();
  // Em lotes, para a lista de ids caber na URL do PostgREST.
  for (let i = 0; i < ids.length; i += 50) {
    const msgs = checar(
      await ctx.deps.supabase
        .from('mensagens')
        .select('id, texto')
        .eq('conta_id', ctx.exec.conta_id)
        .in('id', ids.slice(i, i + 50)),
    );
    for (const m of msgs) textos.set(m.id, m.texto ?? '');
  }
  return eventos.map((e) => ({
    evento: Number(e.id),
    texto: textos.get((e.dados as { mensagem_id?: string } | null)?.mensagem_id ?? '') ?? '',
  }));
}

/** Marcas do menu no histórico (passos sem saída do próprio nó, nesta execução). */
const MENU_ENVIADO = 'menu_enviado';
/** Grava junto o último evento avaliado: `menu_resposta_invalida:<id do evento>`. */
const MENU_RESPOSTA_INVALIDA = 'menu_resposta_invalida';
const MENU_REPETIDO = 'menu_repetido';

type FaseMenu = 'enviar' | 'aguardar' | 'repetir' | 'aguardar_de_novo';

/**
 * Em que ponto o menu está, pelos passos já fechados deste nó nesta execução (o fluxo não tem ciclo: cada nó
 * roda no máximo uma vez por execução). Não depende de `esperando`, que some num adiamento de horário comercial.
 * `avaliadoAte`: último evento lido na primeira rodada (as respostas da segunda rodada contam a partir dele).
 */
async function faseDoMenu(ctx: Contexto, noId: string): Promise<{ fase: FaseMenu; avaliadoAte: number | null }> {
  const linhas = checar(
    await ctx.deps.supabase
      .from('automacao_passos')
      .select('detalhe')
      .eq('execucao_id', ctx.exec.id)
      .eq('no_id', noId)
      .in('status', ['ok', 'erro', 'pulado'])
      .not('detalhe', 'is', null),
  );
  const detalhes = linhas.map((l) => l.detalhe ?? '');
  const invalida = detalhes.find((d) => d === MENU_RESPOSTA_INVALIDA || d.startsWith(`${MENU_RESPOSTA_INVALIDA}:`));
  const n = invalida ? Number(invalida.slice(MENU_RESPOSTA_INVALIDA.length + 1)) : NaN;
  const avaliadoAte = Number.isSafeInteger(n) && n > 0 ? n : null;
  if (detalhes.includes(MENU_REPETIDO)) return { fase: 'aguardar_de_novo', avaliadoAte };
  if (invalida) return { fase: 'repetir', avaliadoAte };
  if (detalhes.includes(MENU_ENVIADO)) return { fase: 'aguardar', avaliadoAte: null };
  return { fase: 'enviar', avaliadoAte: null };
}

/**
 * Nó menu: envia o menu → espera a resposta → opção que bate segue por `opcao:<id>`; resposta que não bate manda
 * "Não entendi…" uma vez e espera de novo; errou de novo ou passou o tempo → `nao_entendeu`. Envio que falha ou é
 * pulado (teto de 24 h) também segue por `nao_entendeu`, com o passo de erro.
 *
 * Na segunda rodada, as respostas contam a partir do último evento da primeira (não do início da nova espera):
 * uma opção válida mandada enquanto o "Não entendi" esperava o horário comercial não se perde.
 */
async function menu(
  ctx: Contexto,
  no: No,
  cfg: ConfigMenu,
  esperando: Esperando | null,
  retomada: Retomada | null,
): Promise<Resultado> {
  const { fase, avaliadoAte } = await faseDoMenu(ctx, no.id);
  const espera = { tipo: 'resposta' as const, duracaoMs: duracaoMs(cfg.quantidade, cfg.unidade) };
  const comum = { textoSemNome: cfg.textoSemNome, soHorarioComercial: cfg.soHorarioComercial, tipo: 'texto' as const };
  const opcaoEm = (rs: Resposta[]) => {
    for (const r of rs) {
      const id = casarOpcao(r.texto, cfg.opcoes);
      if (id) return id;
    }
    return null;
  };

  /** Depois do envio: ok → fecha o passo do envio com a marca e começa a esperar; falha → `nao_entendeu`. */
  const depoisDoEnvio = (r: Resultado, marca: string): Resultado => {
    if (r.tipo !== 'seguir') return r;
    if (r.passo?.status === 'ok') {
      return { tipo: 'reagendar', status: 'esperando', esperando: espera, passo: { ...r.passo, saida: null, detalhe: marca } };
    }
    return seguir('nao_entendeu', r.passo);
  };
  const repetir = async () =>
    depoisDoEnvio(await despachar(ctx, no, { ...comum, texto: MENSAGEM_NAO_ENTENDI, textoSemNome: null }), MENU_REPETIDO);

  if (retomada) return depoisDoEnvio(await retomarEnvio(ctx, retomada), fase === 'repetir' ? MENU_REPETIDO : MENU_ENVIADO);
  if (fase === 'enviar') {
    return depoisDoEnvio(await despachar(ctx, no, { ...comum, texto: textoDoMenu(cfg.texto, cfg.opcoes) }), MENU_ENVIADO);
  }
  if (fase === 'repetir') {
    // Antes de mandar o "Não entendi" (que pode ter esperado o horário comercial): já veio uma opção válida?
    if (avaliadoAte !== null) {
      const id = opcaoEm(
        await respostasDesde(ctx, { desde: ctx.exec.agora_banco, desdeEvento: avaliadoAte }, RESPOSTAS_ANTES_DO_AVISO),
      );
      if (id) return seguir(saidaDaOpcao(id), { status: 'ok' });
    }
    return repetir();
  }

  // Aguardando. Sem espera em curso (a marca foi gravada, mas a espera não começou): começa agora.
  if (esperando?.tipo !== 'resposta') return { tipo: 'reagendar', status: 'esperando', esperando: espera };

  if (fase === 'aguardar_de_novo') {
    // Entre a primeira rodada e o "Não entendi": só procura uma opção válida (o erro não conta aí).
    if (avaliadoAte !== null && esperando.desdeEvento !== undefined && esperando.desdeEvento > avaliadoAte) {
      const antes = await respostasDesde(ctx, { desde: esperando.desde, desdeEvento: avaliadoAte }, RESPOSTAS_ANTES_DO_AVISO);
      const id = opcaoEm(antes.filter((r) => r.evento <= esperando.desdeEvento!));
      if (id) return seguir(saidaDaOpcao(id), { status: 'ok' });
    }
    // Depois do "Não entendi" (marco da espera nova): opção segue; qualquer outra coisa é o segundo erro.
    const depoisDoAviso = await respostasDesde(ctx, esperando);
    const id = opcaoEm(depoisDoAviso);
    if (id) return seguir(saidaDaOpcao(id), { status: 'ok' });
    if (depoisDoAviso.length > 0) return seguir('nao_entendeu', { status: 'ok', detalhe: 'resposta_invalida' });
    if (esperaVenceu(esperando, ctx.exec.agora_banco)) return seguir('nao_entendeu', { status: 'ok', detalhe: 'sem_resposta' });
    return { tipo: 'reagendar', status: 'esperando', esperando: { tipo: 'resposta' } };
  }

  const respostas = await respostasDesde(ctx, esperando, RESPOSTAS_ANTES_DO_AVISO);
  if (respostas.length === 0) {
    if (esperaVenceu(esperando, ctx.exec.agora_banco)) return seguir('nao_entendeu', { status: 'ok', detalhe: 'sem_resposta' });
    return { tipo: 'reagendar', status: 'esperando', esperando: { tipo: 'resposta' } };
  }
  const id = opcaoEm(respostas);
  if (id) return seguir(saidaDaOpcao(id), { status: 'ok' });
  // Primeira resposta que não bate: grava a marca com o último evento avaliado (sai da espera, mantém o lease) e
  // manda o "Não entendi".
  const ultimo = respostas.at(-1)!.evento;
  await avancar(ctx, {
    status: 'ativa',
    proximoNo: no.id,
    no,
    passo: { status: 'ok', detalhe: `${MENU_RESPOSTA_INVALIDA}:${ultimo}` },
  });
  return repetir();
}

async function esperarHorarioComercial(ctx: Contexto): Promise<Resultado> {
  if (await horarioAberto(ctx)) return seguir('padrao', { status: 'ok' });
  const em = await proximaAbertura(ctx);
  if (!em) return seguir('padrao', { status: 'erro', detalhe: 'sem_horario_comercial' });
  // Espera nova ou que continua: o banco mantém o início (se continua) e grava o fim = próxima abertura.
  return { tipo: 'reagendar', em, status: 'esperando', esperando: { tipo: 'horario_comercial', ate: em } };
}

async function condicao(ctx: Contexto, no: No, cfg: ConfigNo<'condicao'>): Promise<Resultado> {
  let sim: boolean;
  switch (cfg.teste) {
    case 'tem_tag': {
      if (!(await tagExiste(ctx, cfg.tagId))) return referenciaQuebrada(ctx, no, 'tag_inexistente');
      const r = talvezDb(
        await ctx.deps.supabase
          .from('lead_tags')
          .select('tag_id')
          .eq('conta_id', ctx.exec.conta_id)
          .eq('lead_id', ctx.exec.lead_id)
          .eq('tag_id', cfg.tagId)
          .maybeSingle(),
      );
      sim = !!r;
      break;
    }
    case 'esta_na_etapa': {
      if (!(await etapaExiste(ctx, cfg.etapaId))) return referenciaQuebrada(ctx, no, 'etapa_inexistente');
      sim = await negocioNaEtapa(ctx, cfg.etapaId);
      break;
    }
    case 'tem_responsavel': {
      const conversa = await conversaDeContexto(ctx);
      sim = !!conversa?.responsavel_id;
      break;
    }
    case 'horario_comercial':
      sim = await horarioAberto(ctx);
      break;
  }
  return seguir(sim ? 'sim' : 'nao', { status: 'ok' });
}
