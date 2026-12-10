import { createHash } from 'node:crypto';
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { conferirToken } from '../cripto.js';
import type { Deps } from '../deps.js';
import { ok, talvez, type Linha } from '../db/cliente.js';
import type { Json } from '../db/tipos.js';
import { ErroApi } from '../erros.js';
import { atualizarFotoLeadUnica, fotoEmAndamento, fotoVencida } from '../foto-lead.js';
import { responderForaDoHorario } from '../fora-horario.js';
import { transcreverAudio } from '../ia/transcricao.js';
import { descreverErro } from '../log.js';
import { caminhoMidia, mimeAceito, removerMidia, subirMidia } from '../midia.js';
import { esquemaUuid } from '../validacao.js';
import { provedorDaConexao } from '../whatsapp/conexao.js';
import {
  interpretarWebhook,
  type InfoAlteracao,
  type EventoWebhook,
  type MensagemRecebida,
} from '../whatsapp/webhook-evolution.js';

type Conexao = Pick<Linha<'conexoes'>, 'id' | 'conta_id' | 'evolution_url' | 'instancia'>;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Locals {
      conexaoWebhook?: Conexao;
    }
  }
}

/** Teto do corpo do webhook. Mídia não vem no corpo (base64: false), então isto sobra. */
export const LIMITE_CORPO_WEBHOOK = '25mb';

/** deadlock_detected e lock_not_available: vale uma nova tentativa. */
const ERROS_TRANSITORIOS = new Set(['40P01', '55P03']);

const naoAutorizado = () => new ErroApi(401, 'nao_autorizado', 'Token inválido.');

/**
 * Confere o UUID da conexão e o token ANTES de ler o corpo. O token vem no header
 * `x-webhook-token` ou, como reserva (versões da Evolution que ignoram headers), em `?token=`.
 */
function autenticarWebhook(deps: Deps) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const conexaoId = req.params.conexaoId;
    const doHeader = req.header('x-webhook-token');
    const token = doHeader ? doHeader : typeof req.query.token === 'string' ? req.query.token : '';
    if (!esquemaUuid.safeParse(conexaoId).success || !token) throw naoAutorizado();

    const segredo = talvez(
      await deps.supabase
        .from('conexao_segredos')
        .select('webhook_token_hash, conexao:conexoes!inner(id, conta_id, evolution_url, instancia)')
        .eq('conexao_id', conexaoId as string)
        .maybeSingle(),
    );
    if (!segredo || !conferirToken(token, segredo.webhook_token_hash)) throw naoAutorizado();
    res.locals.conexaoWebhook = segredo.conexao;
    next();
  };
}

export function rotasWebhook(deps: Deps): Router {
  const r = Router();
  /** Mensagens com download de mídia em andamento neste processo (evita baixar duas vezes num reenvio do webhook). */
  const midiasEmAndamento = new Set<string>();

  r.post(
    '/evolution/:conexaoId',
    autenticarWebhook(deps),
    express.json({ limit: LIMITE_CORPO_WEBHOOK }),
    async (req, res) => {
      const conexao = res.locals.conexaoWebhook!;
      const eventos = interpretarWebhook(req.body);

      // Tudo o que importa é gravado antes de responder. Em erro, 500: a Evolution tenta de novo,
      // e as operações são idempotentes (externo_id, status sem regressão).
      for (const evento of eventos) {
        try {
          await processarEvento(deps, conexao, evento, midiasEmAndamento);
        } catch (e) {
          deps.log.error('falha ao processar evento do webhook', {
            conexaoId: conexao.id,
            evento: evento.tipo,
            ...descreverErro(e),
          });
          res.status(500).json({ erro: { codigo: 'erro_interno', mensagem: 'Falha ao processar o evento.' } });
          return;
        }
      }
      res.status(200).json({ ok: true });
    },
  );

  return r;
}

async function processarEvento(
  deps: Deps,
  conexao: Conexao,
  evento: EventoWebhook,
  midiasEmAndamento: Set<string>,
): Promise<void> {
  switch (evento.tipo) {
    case 'ignorado':
      if (evento.alteracao) logAlteracao(deps, conexao, evento.alteracao, 'descartada', evento.motivo);
      else if (evento.alertar) deps.log.warn('mensagem do webhook ignorada', { conexaoId: conexao.id, motivo: evento.motivo });
      return;
    case 'mensagem':
      return processarMensagem(deps, conexao, evento.mensagem, midiasEmAndamento);
    case 'reacao': {
      // Não passa por registrar_mensagem_recebida: reação não é mensagem, não reabre o lead nem conta como não lida.
      const resultado = ok(
        await deps.supabase.rpc('registrar_reacao', {
          p_conexao_id: conexao.id,
          p_telefone: evento.reacao.telefone,
          p_alvo_externo_id: evento.reacao.alvoExternoId,
          p_from_me: evento.reacao.fromMe,
          p_emoji: evento.reacao.emoji,
        }),
      );
      if (resultado === 'nao_encontrada') {
        deps.log.info('reação ignorada: mensagem não encontrada', { conexaoId: conexao.id });
      }
      return;
    }
    case 'chamada': {
      // Função própria: conta como não lida e toca o som, mas não mexe no funil nem dispara automação.
      const linhas = ok(
        await deps.supabase.rpc('registrar_chamada_perdida', {
          p_conexao_id: conexao.id,
          p_telefone: evento.chamada.telefone,
          p_externo_id: evento.chamada.externoId,
          p_video: evento.chamada.video,
          p_origem: evento.chamada.origem,
          ...(evento.chamada.criadoEm ? { p_criado_em: evento.chamada.criadoEm.toISOString() } : {}),
        }),
      );
      if (!linhas[0]?.mensagem_id && !linhas[0]?.duplicada) {
        deps.log.info('chamada perdida ignorada: telefone ainda não é lead', { conexaoId: conexao.id });
      }
      return;
    }
    case 'apagada':
    case 'editada': {
      // Só altera a mensagem existente: nada de não lida, som, funil ou automação. Só o autor da mensagem apaga ou
      // edita (o banco confere); sem saber quem foi, nem chama o banco. Toda chegada vai para o log com o resultado.
      const { telefone, fromMe } = evento.alvo;
      const info: InfoAlteracao = {
        acao: evento.tipo === 'apagada' ? 'apagar' : 'editar',
        alvoId: evento.alvo.externoId,
        fromMe,
        rastro: evento.rastro,
      };
      if (fromMe === null || (!fromMe && !telefone)) {
        logAlteracao(deps, conexao, info, 'descartada', 'autor desconhecido');
        return;
      }
      const alvo = {
        p_conexao_id: conexao.id,
        p_externo_id: evento.alvo.externoId,
        p_from_me: fromMe,
        ...(telefone ? { p_telefone: telefone } : {}),
      };
      const resultado = ok(
        evento.tipo === 'apagada'
          ? await deps.supabase.rpc('apagar_mensagem_recebida', alvo)
          : await deps.supabase.rpc('editar_mensagem_recebida', {
              ...alvo,
              p_texto: evento.texto,
              ...(evento.editadaEm ? { p_editada_em: evento.editadaEm.toISOString() } : {}),
            }),
      );
      if (resultado === 'nao_encontrada') {
        logAlteracao(deps, conexao, info, 'descartada', 'mensagem não encontrada no CRM ou não é do autor');
      } else if (resultado === 'autor_desconhecido') {
        logAlteracao(deps, conexao, info, 'descartada', 'autor desconhecido (banco)');
      } else {
        // 'ok' ou 'sem_mudanca' (repetição do mesmo evento).
        logAlteracao(deps, conexao, info, resultado === 'ok' ? 'aplicada' : 'repetida');
      }
      return;
    }
    case 'status':
      ok(
        await deps.supabase.rpc('atualizar_status_mensagem', {
          p_conexao_id: conexao.id,
          p_externo_id: evento.externoId,
          p_status: evento.status,
        }),
      );
      return;
    case 'conexao': {
      ok(
        await deps.supabase
          .from('conexoes')
          .update({
            status: evento.estado,
            status_atualizado_em: new Date().toISOString(),
            ...(evento.numero ? { numero: evento.numero } : {}),
          })
          .eq('id', conexao.id)
          .eq('conta_id', conexao.conta_id),
      );
      return;
    }
  }
}

/** Ids vêm de fora: no log, no máximo 128 caracteres. */
const cortarId = (id: string | null): string | null => (id && id.length > 128 ? id.slice(0, 128) : id);

/**
 * Uma linha por apagar/editar que chega (procure "webhook: apagar/editar" no log do Heroku). Só ids, lado, tipo do
 * jid e o caminho do evento: nunca telefone nem texto. Descartada vai como warn, com o motivo.
 */
function logAlteracao(
  deps: Deps,
  conexao: Conexao,
  a: InfoAlteracao,
  resultado: 'aplicada' | 'repetida' | 'descartada',
  motivo?: string,
): void {
  const extra = {
    conexaoId: conexao.id,
    acao: a.acao,
    via: a.rastro.via,
    alvoId: cortarId(a.alvoId),
    protocoloId: cortarId(a.rastro.protocoloId),
    fromMe: a.fromMe,
    jid: a.rastro.jid,
    resultado,
    ...(motivo ? { motivo } : {}),
  };
  // Grupo, status e broadcast não são conversa do CRM: o descarte é esperado e vai como info.
  if (resultado === 'descartada' && a.rastro.jid !== 'grupo') deps.log.warn('webhook: apagar/editar', extra);
  else deps.log.info('webhook: apagar/editar', extra);
}

async function processarMensagem(
  deps: Deps,
  conexao: Conexao,
  m: MensagemRecebida,
  midiasEmAndamento: Set<string>,
): Promise<void> {
  const registrar = () =>
    deps.supabase.rpc('registrar_mensagem_recebida', {
      p_conexao_id: conexao.id,
      p_telefone: m.telefone,
      p_nome: m.nome as string,
      p_externo_id: m.externoId,
      p_from_me: m.fromMe,
      p_tipo: m.tipo,
      p_texto: m.texto as string,
      ...(m.criadoEm ? { p_criado_em: m.criadoEm.toISOString() } : {}),
      ...(m.citacao
        ? { p_citacao_externo_id: m.citacao.externoId, ...(m.citacao.previa ? { p_citacao_previa: m.citacao.previa } : {}) }
        : {}),
      ...(m.dados ? { p_dados: m.dados as unknown as Json } : {}),
    });
  if (m.naoSuportada) {
    // Para saber quais tipos implementar: o nome do tipo e só a estrutura (chaves e tipos), sem conteúdo nem telefone.
    deps.log.warn('webhook: tipo de mensagem não suportado', {
      conexaoId: conexao.id,
      externoId: m.externoId,
      fromMe: m.fromMe,
      tipoOriginal: m.naoSuportada.tipoOriginal,
      estrutura: m.naoSuportada.estrutura,
    });
  }
  let resposta = await registrar();
  if (resposta.error && ERROS_TRANSITORIOS.has(resposta.error.code ?? '')) {
    deps.log.warn('registrar_mensagem_recebida: conflito de trava, tentando de novo', { conexaoId: conexao.id });
    resposta = await registrar();
  }
  const linhas = ok(resposta);
  const reg = linhas[0];
  if (reg?.lead_id && !m.fromMe && !reg.duplicada) {
    await talvezBuscarFoto(deps, conexao, reg.lead_id, m.telefone, reg.lead_criado).catch((e) =>
      deps.log.warn('falha ao agendar a foto do lead', { conexaoId: conexao.id, ...descreverErro(e) }),
    );
  }
  if (reg?.mensagem_id && reg.conversa_id && !m.fromMe && !reg.duplicada) {
    agendarRespostaForaHorario(deps, conexao, reg.conversa_id, reg.mensagem_id);
  }
  if (!reg?.mensagem_id || !m.midia) return;

  if (reg.duplicada) {
    // Webhook repetido: só tenta a mídia de novo se ela ainda não foi anexada.
    const atual = talvez(
      await deps.supabase
        .from('mensagens')
        .select('midia_path')
        .eq('id', reg.mensagem_id)
        .eq('conta_id', conexao.conta_id)
        .maybeSingle(),
    );
    if (!atual || atual.midia_path) return;
  }

  if (midiasEmAndamento.has(reg.mensagem_id)) return;
  midiasEmAndamento.add(reg.mensagem_id);
  const mensagemId = reg.mensagem_id;
  const conversaId = reg.conversa_id;
  const midia = m.midia;
  // Só o download e o upload ficam em segundo plano: mídia grande não segura a resposta nem derruba a mensagem.
  deps.agendar(async () => {
    try {
      await anexarMidia(deps, conexao, m, mensagemId, conversaId, midia);
    } catch (e) {
      deps.log.error('falha ao baixar ou anexar a mídia', { conexaoId: conexao.id, mensagemId, ...descreverErro(e) });
    } finally {
      midiasEmAndamento.delete(mensagemId);
    }
  });
}

/**
 * Resposta automática fora do horário, depois da resposta do webhook (não segura a Evolution). Só mensagem nova do
 * lead (não eco, não reação, não repetida); o banco decide se responde. Erro só vira log: a mensagem do lead já
 * está gravada e o webhook não deve ser repetido por causa disso.
 */
function agendarRespostaForaHorario(deps: Deps, conexao: Conexao, conversaId: string, mensagemId: string): void {
  deps.agendar(async () => {
    try {
      await responderForaDoHorario(deps, conexao.conta_id, conversaId, mensagemId);
    } catch (e) {
      deps.log.error('falha na resposta fora do horário', { conexaoId: conexao.id, conversaId, mensagemId, ...descreverErro(e) });
    }
  });
}

/**
 * Agenda a busca da foto de perfil quando o lead acabou de ser criado ou a última busca passou de 24 h (com ou sem foto).
 * Nunca atrasa a resposta além de uma leitura; falha da busca só vira warn.
 */
async function talvezBuscarFoto(
  deps: Deps,
  conexao: Conexao,
  leadId: string,
  telefone: string,
  leadCriado: boolean,
): Promise<void> {
  if (fotoEmAndamento(leadId)) return;
  if (!leadCriado) {
    const lead = talvez(
      await deps.supabase
        .from('leads')
        .select('foto_atualizada_em')
        .eq('id', leadId)
        .eq('conta_id', conexao.conta_id)
        .maybeSingle(),
    );
    if (!lead || !fotoVencida(lead.foto_atualizada_em)) return;
  }
  const lead = { id: leadId, conta_id: conexao.conta_id, telefone };
  deps.agendar(async () => {
    try {
      await atualizarFotoLeadUnica(deps, conexao, lead);
    } catch (e) {
      // descreverErro não carrega URL nem token: as mensagens de ErroProvedor são genéricas.
      deps.log.warn('falha ao buscar a foto do lead', { conexaoId: conexao.id, leadId, ...descreverErro(e) });
    }
  });
}

async function anexarMidia(
  deps: Deps,
  conexao: Conexao,
  m: MensagemRecebida,
  mensagemId: string,
  conversaId: string,
  midia: NonNullable<MensagemRecebida['midia']>,
): Promise<void> {
  const provedor = await provedorDaConexao(deps, conexao);
  const baixada = await provedor.baixarMidia(m.externoId);
  const mime = mimeAceito(midia.mime ?? baixada.mime);
  const caminho = caminhoMidia(conexao.conta_id, conversaId, mime);
  const bytes = Buffer.from(baixada.base64, 'base64');
  await subirMidia(deps, caminho, bytes, mime);
  const r = await deps.supabase.rpc('definir_midia', {
    p_conta_id: conexao.conta_id,
    p_mensagem_id: mensagemId,
    p_path: caminho,
    p_mime: mime,
    p_nome: midia.nomeArquivo as string,
  });
  if (r.error) {
    // Ex.: mensagem_inexistente (apagada no meio do caminho). Sem a referência, o arquivo seria órfão.
    await removerMidia(deps, caminho).catch((e) =>
      deps.log.warn('falha ao remover mídia órfã', { conexaoId: conexao.id, mensagemId, ...descreverErro(e) }),
    );
    ok(r);
  }
  if (m.tipo === 'audio' && !m.fromMe && deps.ia.transcricao) {
    // Transcrição em outra tarefa de fundo: a mídia já está anexada; falha aqui só vira status 'erro' na mensagem.
    const contaId = conexao.conta_id;
    deps.agendar(async () => {
      try {
        await transcreverAudio(deps, contaId, conversaId, mensagemId, bytes, mime);
      } catch (e) {
        deps.log.error('falha ao transcrever o áudio', { conexaoId: conexao.id, mensagemId, ...descreverErro(e) });
      }
    });
  }
  if (m.tipo === 'figurinha') {
    // Hash do conteúdo: os recentes da aba Figurinhas não repetem a mesma figurinha, e a favorita vira
    // {conta}/figurinhas/{hash}.webp.
    const hash = createHash('sha256').update(bytes).digest('hex');
    ok(
      await deps.supabase
        .from('mensagens')
        .update({ dados: { ...(m.dados ?? {}), hash } as unknown as Json })
        .eq('id', mensagemId)
        .eq('conta_id', conexao.conta_id),
    );
  }
}
