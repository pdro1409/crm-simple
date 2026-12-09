import type { Deps } from './deps.js';
import { ok, talvez } from './db/cliente.js';
import { despacharMensagem } from './envio.js';

/**
 * Resposta automática fora do horário comercial.
 * A regra de quando responder fica no banco (periodo_resposta_fora_horario); aqui ficam o texto e o envio.
 */

export const MENSAGEM_FORA_HORARIO_PADRAO =
  'Olá, {nome}! Nosso horário de atendimento já encerrou. Voltamos {proxima_abertura} e respondemos assim que possível.';
export const MAX_MENSAGEM_FORA_HORARIO = 1000;

const FUSO = 'America/Sao_Paulo';
const DIAS_SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const DIA_MS = 86_400_000;

const formatador = new Intl.DateTimeFormat('en-US', {
  timeZone: FUSO,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

interface PartesLocais {
  ano: number;
  mes: number;
  dia: number;
  hora: number;
  minuto: number;
}

function partesLocais(d: Date): PartesLocais {
  const p = Object.fromEntries(formatador.formatToParts(d).map((x) => [x.type, x.value]));
  return { ano: Number(p.year), mes: Number(p.month), dia: Number(p.day), hora: Number(p.hour), minuto: Number(p.minute) };
}

const doisDigitos = (n: number) => String(n).padStart(2, '0');

/** "às 8h", "às 14h30", "à 0h30", "à 1h", "ao meio-dia", "à meia-noite". */
function quando(hora: number, minuto: number): string {
  if (minuto === 0 && hora === 0) return 'à meia-noite';
  if (minuto === 0 && hora === 12) return 'ao meio-dia';
  const h = minuto === 0 ? `${hora}h` : `${hora}h${doisDigitos(minuto)}`;
  return hora <= 1 ? `à ${h}` : `às ${h}`;
}

/**
 * `{proxima_abertura}` em pt-BR, no fuso de Brasília, relativo a `agora`: "hoje às 14h", "amanhã às 8h",
 * "segunda às 8h" (até 6 dias) ou "em 22/12 às 8h" (7 dias ou mais). Sem abertura conhecida: "em breve".
 */
export function formatarProximaAbertura(abertura: Date | null, agora: Date): string {
  if (!abertura || Number.isNaN(abertura.getTime())) return 'em breve';
  const a = partesLocais(abertura);
  const n = partesLocais(agora);
  const diaA = Date.UTC(a.ano, a.mes - 1, a.dia);
  const dias = Math.round((diaA - Date.UTC(n.ano, n.mes - 1, n.dia)) / DIA_MS);
  const hora = quando(a.hora, a.minuto);
  if (dias <= 0) return `hoje ${hora}`;
  if (dias === 1) return `amanhã ${hora}`;
  if (dias <= 6) return `${DIAS_SEMANA[new Date(diaA).getUTCDay()]} ${hora}`;
  return `em ${doisDigitos(a.dia)}/${doisDigitos(a.mes)} ${hora}`;
}

/** `{nome}`: primeiro nome do lead; sem nome, "tudo bem" ("Olá, tudo bem!"). */
export function primeiroNome(nome: string | null | undefined): string {
  const primeiro = (nome ?? '').trim().split(/\s+/)[0];
  return primeiro ? primeiro : 'tudo bem';
}

/** Troca as variáveis do modelo. Variável desconhecida fica como está. */
export function montarRespostaForaHorario(
  modelo: string,
  dados: { nome: string | null | undefined; proximaAbertura: Date | null; agora: Date },
): string {
  return modelo
    .replaceAll('{nome}', primeiroNome(dados.nome))
    .replaceAll('{proxima_abertura}', formatarProximaAbertura(dados.proximaAbertura, dados.agora));
}

/**
 * Depois de registrar uma mensagem do lead: responde se a empresa está fechada e a opção está ligada (uma vez por
 * conversa em cada período fechado; nada se um atendente já respondeu no período). A pré-checagem não grava;
 * registrar_resposta_fora_horario refaz tudo sob a trava da conversa, então duas mensagens simultâneas geram uma
 * resposta só. O envio usa o caminho normal: falha da Evolution deixa a mensagem `falhou`, sem nova tentativa.
 * Devolve o id da resposta, ou null se não respondeu.
 */
export async function responderForaDoHorario(
  deps: Deps,
  contaId: string,
  conversaId: string,
  mensagemId: string,
  agora: Date = new Date(),
): Promise<string | null> {
  const instante = agora.toISOString();
  const [ctx] = ok(
    await deps.supabase.rpc('contexto_resposta_fora_horario', {
      p_conta_id: contaId,
      p_conversa_id: conversaId,
      p_mensagem_id: mensagemId,
      p_agora: instante,
    }),
  );
  if (!ctx) return null;

  const texto = montarRespostaForaHorario(ctx.mensagem, {
    nome: ctx.lead_nome,
    proximaAbertura: ctx.proxima_abertura ? new Date(ctx.proxima_abertura) : null,
    agora,
  });
  const id = ok(
    await deps.supabase.rpc('registrar_resposta_fora_horario', {
      p_conta_id: contaId,
      p_conversa_id: conversaId,
      p_mensagem_id: mensagemId,
      p_periodo_inicio: ctx.periodo_inicio,
      p_texto: texto,
      p_agora: instante,
    }),
  ) as string | null;
  if (!id) return null;

  await despacharMensagem(deps, id, contaId);
  return id;
}

export const MSG_RESPOSTA_FORA_HORARIO_EXPIRADA = 'O atendimento já abriu. Responda pelo chat.';

/**
 * Reenvio de uma resposta fora do horário: só vale enquanto dura o período fechado em que ela foi registrada
 * (a empresa continua fechada e o último fechamento é o `periodo_inicio` do controle). Fora disso, a resposta
 * ("Voltamos amanhã às 8h") já não é verdade e o atendente responde pelo chat.
 */
export async function respostaForaHorarioVigente(
  deps: Deps,
  contaId: string,
  mensagemId: string,
  agora: Date = new Date(),
): Promise<boolean> {
  const envio = talvez(
    await deps.supabase
      .from('respostas_fora_horario_envios')
      .select('periodo_inicio')
      .eq('conta_id', contaId)
      .eq('mensagem_id', mensagemId)
      .maybeSingle(),
  );
  if (!envio) return false;
  const instante = agora.toISOString();
  const aberto = ok(await deps.supabase.rpc('horario_comercial_aberto', { p_conta_id: contaId, p_instante: instante }));
  if (aberto) return false;
  const inicio = talvez(await deps.supabase.rpc('ultimo_fechamento', { p_conta_id: contaId, p_instante: instante }));
  return inicio !== null && new Date(inicio).getTime() === new Date(envio.periodo_inicio).getTime();
}
