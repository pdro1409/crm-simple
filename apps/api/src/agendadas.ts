import { carregarAcesso, podeVerConversa } from './acesso.js';
import { resolverAssinatura } from './assinatura.js';
import { carregarMembro, pode } from './auth.js';
import type { Deps } from './deps.js';
import { ok, talvez, type Linha } from './db/cliente.js';
import { despacharMensagem, registrarEnvio } from './envio.js';
import { descreverErro } from './log.js';
import { MIME_GENERICO, removerMidia } from './midia.js';

/** Intervalo padrão do loop do agendador no processo web (AGENDADAS_INTERVALO_MS). */
export const INTERVALO_AGENDADAS_MS = 30_000;
/** Quantas agendadas vencidas um ciclo reserva de uma vez. */
export const LIMITE_POR_CICLO = 20;
/** Agendada em 'enviando' há mais que isto (processo caiu no meio) vira 'falhou'. */
export const MINUTOS_PRESA = 10;

export const ERRO_DESCONECTADO = 'O número estava desconectado na hora do envio agendado.';

type Agendada = Linha<'mensagens_agendadas'>;

export interface ResultadoAgendada {
  agendada: Agendada;
  /** Mensagem criada na conversa (enviada, pendente ou falhou); null se a falha veio antes de criá-la. */
  mensagem: Linha<'mensagens'> | null;
}

/**
 * Envia uma agendada já reservada (status 'enviando') pelo mesmo caminho do envio normal, com quem
 * agendou como remetente e a assinatura dele, se a conta assina as mensagens. Termina em 'enviada' (a mensagem saiu ou ficou pendente
 * por timeout do provedor, que tem reconciliação própria) ou 'falhou' com o erro. Nunca tenta de novo
 * sozinho: a falha vira uma mensagem 'falhou' na conversa, com o "Tentar de novo" de sempre.
 */
export async function processarAgendada(deps: Deps, a: Agendada): Promise<ResultadoAgendada> {
  let mensagemId: string | null = null;
  try {
    const autor = await carregarMembro(deps, a.usuario_id, a.conta_id);
    const conversa = talvez(
      await deps.supabase.from('conversas').select('*').eq('id', a.conversa_id).eq('conta_id', a.conta_id).maybeSingle(),
    );
    if (!autor || !conversa) {
      return { agendada: await falharSemMensagem(deps, a, 'A conversa ou quem agendou não existe mais.'), mensagem: null };
    }
    // Conversa arquivada não recebe agendada: cancela (o arquivamento já cancela as pendentes; esta estava reservada).
    if (conversa.situacao === 'arquivada') return { agendada: await cancelarPorArquivamento(deps, a), mensagem: null };
    // Na hora do envio vale o cargo atual de quem agendou: precisa ainda poder responder e ver a conversa.
    if (!pode(autor, 'mensagens.enviar') || !podeVerConversa(await carregarAcesso(deps, autor), conversa)) {
      return {
        agendada: await falharSemMensagem(deps, a, 'Quem agendou não tem mais acesso a esta conversa.'),
        mensagem: null,
      };
    }

    // Vale a regra de assinatura da conta na hora do envio (a coluna `assinar` é só o registro do agendamento).
    const assinatura = await resolverAssinatura(deps, a.conta_id, a.usuario_id, a.tipo);
    const registro = await registrarEnvio(deps, a.conta_id, {
      conversaId: a.conversa_id,
      usuarioId: a.usuario_id,
      tipo: a.tipo,
      texto: a.texto,
      midia: a.midia_path ? { path: a.midia_path, mime: a.midia_mime ?? MIME_GENERICO, nome: a.midia_nome } : undefined,
      assinatura,
      agendada: true,
    });
    // Arquivada entre a leitura acima e o registro (o banco confere sob a trava da conversa).
    if (registro.error?.message === 'conversa_arquivada') {
      return { agendada: await cancelarPorArquivamento(deps, a), mensagem: null };
    }
    mensagemId = ok(registro);
    ok(
      await deps.supabase
        .from('mensagens_agendadas')
        .update({ mensagem_id: mensagemId })
        .eq('id', a.id)
        .eq('conta_id', a.conta_id),
    );

    const conexao = ok(
      await deps.supabase.from('conexoes').select('status').eq('id', conversa.conexao_id).eq('conta_id', a.conta_id).single(),
    );
    let mensagem: Linha<'mensagens'>;
    if (conexao.status !== 'conectado') {
      ok(await deps.supabase.rpc('falhar_envio', { p_conta_id: a.conta_id, p_mensagem_id: mensagemId, p_erro: ERRO_DESCONECTADO }));
      mensagem = await lerMensagem(deps, a.conta_id, mensagemId);
    } else {
      mensagem = await despacharMensagem(deps, mensagemId, a.conta_id);
    }
    if (mensagem.status === 'falhou') {
      return { agendada: await finalizar(deps, a, 'falhou', mensagem.erro ?? 'Falha ao enviar a mensagem.'), mensagem };
    }
    return { agendada: await finalizar(deps, a, 'enviada', null), mensagem };
  } catch (e) {
    deps.log.error('envio agendado falhou', { agendadaId: a.id, ...descreverErro(e) });
    let mensagem: Linha<'mensagens'> | null = null;
    if (mensagemId) {
      try {
        const atual = await lerMensagem(deps, a.conta_id, mensagemId);
        if (atual.status === 'pendente') {
          ok(
            await deps.supabase.rpc('falhar_envio', {
              p_conta_id: a.conta_id,
              p_mensagem_id: mensagemId,
              p_erro: 'Falha ao enviar a mensagem agendada.',
            }),
          );
        }
        mensagem = await lerMensagem(deps, a.conta_id, mensagemId);
      } catch (e2) {
        deps.log.warn('não foi possível marcar a mensagem agendada como falha', descreverErro(e2));
      }
    }
    const erro = 'Falha ao enviar a mensagem agendada.';
    // Sem mensagem criada, ninguém mais aponta para a mídia: sai do bucket junto.
    return { agendada: mensagemId ? await finalizar(deps, a, 'falhou', erro) : await falharSemMensagem(deps, a, erro), mensagem };
  }
}

/**
 * Marca 'falhou' sem ter criado mensagem e remove a mídia da agendada do bucket (nenhuma mensagem a usa; o
 * "Tentar de novo" só existe para mensagem criada). Só remove se a agendada de fato fechou em 'falhou' aqui:
 * se outro caminho já a mudou (cancelada, devolvida a pendente), a mídia fica para ele.
 */
async function falharSemMensagem(deps: Deps, a: Agendada, erro: string): Promise<Agendada> {
  const agendada = await finalizar(deps, a, 'falhou', erro);
  if (agendada.status === 'falhou' && !agendada.mensagem_id && a.midia_path) {
    await removerMidia(deps, a.midia_path).catch((e) =>
      deps.log.warn('falha ao remover mídia da agendada que falhou', { agendadaId: a.id, ...descreverErro(e) }),
    );
  }
  return agendada;
}

/** Erro gravado na agendada cancelada porque a conversa foi arquivada (o mesmo de arquivar_conversa). */
export const ERRO_CONVERSA_ARQUIVADA = 'conversa_arquivada';

/**
 * Cancela a agendada reservada ('enviando' → 'cancelada', erro 'conversa_arquivada'), sem mensagem criada, e
 * remove a mídia dela do bucket (nenhuma mensagem a usa). Se outro caminho já mudou a agendada, só devolve a linha.
 */
async function cancelarPorArquivamento(deps: Deps, a: Agendada): Promise<Agendada> {
  const linhas = ok(
    await deps.supabase
      .from('mensagens_agendadas')
      .update({ status: 'cancelada', erro: ERRO_CONVERSA_ARQUIVADA })
      .eq('id', a.id)
      .eq('conta_id', a.conta_id)
      .eq('status', 'enviando')
      .select('*'),
  );
  const cancelada = linhas[0];
  if (!cancelada) {
    return ok(await deps.supabase.from('mensagens_agendadas').select('*').eq('id', a.id).eq('conta_id', a.conta_id).single());
  }
  if (cancelada.midia_path) {
    await removerMidia(deps, cancelada.midia_path).catch((e) =>
      deps.log.warn('falha ao remover a mídia da agendada cancelada', { agendadaId: a.id, ...descreverErro(e) }),
    );
  }
  return cancelada;
}

/** Fecha a agendada (só se ainda está 'enviando') e devolve a linha atual. */
async function finalizar(deps: Deps, a: Agendada, status: 'enviada' | 'falhou', erro: string | null): Promise<Agendada> {
  const linhas = ok(
    await deps.supabase
      .from('mensagens_agendadas')
      .update({ status, erro: erro ? erro.slice(0, 500) : null })
      .eq('id', a.id)
      .eq('conta_id', a.conta_id)
      .eq('status', 'enviando')
      .select('*'),
  );
  if (linhas[0]) return linhas[0];
  return ok(await deps.supabase.from('mensagens_agendadas').select('*').eq('id', a.id).eq('conta_id', a.conta_id).single());
}

async function lerMensagem(deps: Deps, contaId: string, id: string): Promise<Linha<'mensagens'>> {
  return ok(await deps.supabase.from('mensagens').select('*').eq('id', id).eq('conta_id', contaId).single());
}

export interface OpcoesCiclo {
  /** Relógio (os testes controlam). */
  agora?: () => Date;
  limite?: number;
  minutosPresa?: number;
  /** true quando o processo está desligando: as reservadas que faltam voltam para 'pendente'. */
  parando?: () => boolean;
  /** Só esta conta (testes). O agendador de produção roda sem filtro. */
  contaId?: string;
}

export interface ResultadoCiclo {
  enviadas: number;
  falhas: number;
  recuperadas: number;
}

/**
 * Um ciclo do agendador: marca como 'falhou' as presas em 'enviando' há mais de 10 min, reserva as
 * vencidas (pendente → enviando, `for update skip locked`) e envia uma a uma.
 */
export async function executarCicloAgendadas(deps: Deps, opcoes: OpcoesCiclo = {}): Promise<ResultadoCiclo> {
  const agora = (opcoes.agora ?? (() => new Date()))().toISOString();
  const presas = ok(
    await deps.supabase.rpc('recuperar_agendadas_presas', {
      p_agora: agora,
      p_minutos: opcoes.minutosPresa ?? MINUTOS_PRESA,
      ...(opcoes.contaId ? { p_conta_id: opcoes.contaId } : {}),
    }),
  );
  for (const p of presas) {
    deps.log.warn('agendada presa em enviando marcada como falhou', { agendadaId: p.id, mensagemId: p.mensagem_id });
  }

  const reservadas = ok(
    await deps.supabase.rpc('reservar_agendadas', {
      p_limite: opcoes.limite ?? LIMITE_POR_CICLO,
      p_agora: agora,
      ...(opcoes.contaId ? { p_conta_id: opcoes.contaId } : {}),
    }),
  );
  const resultado: ResultadoCiclo = { enviadas: 0, falhas: 0, recuperadas: presas.length };
  for (const [i, a] of reservadas.entries()) {
    if (opcoes.parando?.()) {
      const resto = reservadas.slice(i).map((x) => x.id);
      ok(
        await deps.supabase
          .from('mensagens_agendadas')
          .update({ status: 'pendente', tentado_em: null })
          .in('id', resto)
          .eq('status', 'enviando'),
      );
      break;
    }
    const r = await processarAgendada(deps, a);
    if (r.agendada.status === 'enviada') resultado.enviadas++;
    else resultado.falhas++;
  }
  return resultado;
}

/** Quantas esperas vencidas um ciclo encerra de uma vez. */
export const LIMITE_ESPERAS_POR_CICLO = 100;

/**
 * Esperas com prazo vencido voltam para 'aberta' (encerrar_esperas_vencidas; o evento espera_encerrada avisa o front
 * pelo Realtime). Erro vira log e devolve 0: o agendador segue com as agendadas.
 */
export async function encerrarEsperasVencidas(
  deps: Pick<Deps, 'supabase' | 'log'>,
  opcoes: { agora?: () => Date; limite?: number } = {},
): Promise<number> {
  try {
    const encerradas = ok(
      await deps.supabase.rpc('encerrar_esperas_vencidas', {
        p_limite: opcoes.limite ?? LIMITE_ESPERAS_POR_CICLO,
        ...(opcoes.agora ? { p_agora: opcoes.agora().toISOString() } : {}),
      }),
    );
    return encerradas.length;
  } catch (e) {
    deps.log.error('falha ao encerrar as esperas vencidas', descreverErro(e));
    return 0;
  }
}

/** Um ciclo do agendador do processo web: esperas vencidas e, depois, as mensagens agendadas. */
export async function executarCicloAgendador(deps: Deps, opcoes: OpcoesCiclo = {}): Promise<ResultadoCiclo> {
  await encerrarEsperasVencidas(deps, { agora: opcoes.agora });
  return executarCicloAgendadas(deps, opcoes);
}

export interface LoopAgendadas {
  /** Para o loop e espera o ciclo em andamento terminar. */
  parar(): Promise<void>;
}

/**
 * Loop do agendador no processo web (não há worker). Um ciclo por vez: o próximo só é marcado
 * `intervaloMs` depois que o anterior termina. Erro do ciclo vira log e não derruba o loop.
 */
export function iniciarLoopAgendadas(
  deps: Pick<Deps, 'log'>,
  opcoes: { intervaloMs: number; ciclo: (parando: () => boolean) => Promise<unknown> },
): LoopAgendadas {
  let parado = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let atual: Promise<void> | null = null;

  const marcar = () => {
    if (parado) return;
    timer = setTimeout(rodar, opcoes.intervaloMs);
    timer.unref?.();
  };
  const rodar = () => {
    timer = null;
    atual = Promise.resolve()
      .then(() => opcoes.ciclo(() => parado))
      .then(
        () => undefined,
        (e: unknown) => deps.log.error('ciclo do agendador falhou', descreverErro(e)),
      )
      .finally(() => {
        atual = null;
        marcar();
      });
  };

  marcar();
  return {
    async parar() {
      parado = true;
      if (timer) clearTimeout(timer);
      timer = null;
      if (atual) await atual;
    },
  };
}
