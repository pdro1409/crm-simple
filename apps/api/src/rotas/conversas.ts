import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { carregarAcesso, conversaVisivel, podeAtender, podeTransferir } from '../acesso.js';
import { resolverAssinatura } from '../assinatura.js';
import { carregarMembro, exigir, membroDe } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok, talvez, type Enum } from '../db/cliente.js';
import { conflito, invalido, naoEncontrado, proibido } from '../erros.js';
import { conferirCitacao, despacharMensagem, registrarEnvio } from '../envio.js';
import { MSG_RESPOSTA_FORA_HORARIO_EXPIRADA, respostaForaHorarioVigente } from '../fora-horario.js';
import { descreverErro } from '../log.js';
import { emOrdem } from '../paralelo.js';
import { caminhoMidia, mimeAceito, removerMidia, subirMidia } from '../midia.js';
import { provedorDaConexao } from '../whatsapp/conexao.js';
import { esquemaUuid, idDe, validar } from '../validacao.js';

export const LIMITE_UPLOAD = 50 * 1024 * 1024;
export type TipoMidiaEnvio = 'imagem' | 'video' | 'documento' | 'audio';
export const MIMES_AUDIO = new Set(['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg']);
export const MIMES_IMAGEM = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
export const MIMES_VIDEO = new Set(['video/mp4', 'video/3gpp', 'video/quicktime']);
/** Mensagem pendente há mais que isto (provável timeout do provedor) pode ser reenviada. */
export const PENDENTE_REENVIAVEL_MS = 2 * 60_000;
/** Origens que o atendente pode reenviar (CRM, automação e resposta fora do horário). */
const ORIGENS_REENVIAVEIS: Enum<'mensagem_origem'>[] = ['crm', 'automacao', 'fora_horario'];

const MSG_NAO_REENVIAVEL = 'Só é possível reenviar mensagens que falharam ou que estão pendentes há mais de 2 minutos.';

// `assinar` não faz mais parte do contrato: a assinatura segue a regra da conta. Cliente antigo que ainda mande o
// campo não quebra (o zod descarta chaves desconhecidas) e a escolha dele é ignorada.
const corpoTexto = z.object({
  texto: z.string().trim().min(1).max(4096),
  respondeA: esquemaUuid.optional(),
});
const corpoMidia = z.object({
  tipo: z.enum(['imagem', 'video', 'documento', 'audio']),
  legenda: z.string().trim().max(1024).optional(),
  respondeA: esquemaUuid.optional(),
});
const corpoTransferir = z.object({ usuarioId: esquemaUuid });
/** Nota interna: só texto (até 4000) e os ids mencionados com "@". */
const corpoNota = z.object({
  texto: z.string().trim().min(1, 'Escreva a nota.').max(4000, 'Até 4000 caracteres.'),
  mencoes: z.array(esquemaUuid).max(50).default([]),
});
/** Um emoji (com modificadores, ZWJ, bandeiras e keycaps). String vazia remove a reação. */
const corpoReacao = z.object({
  emoji: z
    .string()
    .trim()
    .max(32)
    .refine((v) => v === '' || ehEmoji(v), 'precisa ser um emoji'),
});

export const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITE_UPLOAD, files: 1 } });

export function rotasConversas(deps: Deps): Router {
  const r = Router();

  r.post('/conversas/:id/mensagens', exigir('mensagens.enviar'), async (req, res) => {
    const membro = membroDe(res);
    const conversaId = idDe(req);
    // Conversa, citação e assinatura numa ida só. Os erros saem na ordem de antes: 404 da conversa, corpo
    // inválido, citação inválida. A citação é conferida com o id da URL (a conversa ainda pode dar 404 e então
    // nada é gravado).
    const corpo = Promise.resolve().then(() => validar(corpoTexto, req.body));
    const [conversa, { texto, respondeA }, , assinatura] = await emOrdem(
      conversaVisivel(deps, membro, conversaId),
      corpo,
      corpo.then((c) => (c.respondeA ? conferirCitacao(deps, membro.contaId, conversaId, c.respondeA) : undefined)),
      resolverAssinatura(deps, membro.contaId, membro.usuarioId, 'texto'),
    );
    const mensagemId = ok(
      await registrarEnvio(deps, membro.contaId, {
        conversaId: conversa.id,
        usuarioId: membro.usuarioId,
        tipo: 'texto',
        texto,
        assinatura,
        respondeA,
      }),
    );
    res
      .status(201)
      .json(await despacharMensagem(deps, mensagemId, membro.contaId, undefined, { conversaId: conversa.id, conexaoId: conversa.conexao_id }));
  });

  r.post('/conversas/:id/midia', exigir('mensagens.enviar'), upload.single('arquivo'), async (req, res) => {
    const membro = membroDe(res);
    const conversa = await conversaVisivel(deps, membro, idDe(req));
    const corpo = validar(corpoMidia, req.body);
    const arquivo = req.file;
    if (!arquivo || arquivo.size === 0) throw invalido('arquivo_ausente', 'Envie um arquivo.');

    const mime = conferirMime(corpo.tipo, arquivo.mimetype);
    if (corpo.respondeA) await conferirCitacao(deps, membro.contaId, conversa.id, corpo.respondeA);
    const assinatura = await resolverAssinatura(deps, membro.contaId, membro.usuarioId, corpo.tipo);

    // O nome original só vai para midia_nome (exibição e envio ao WhatsApp).
    const nome = nomeOriginal(arquivo.originalname);
    const caminho = caminhoMidia(membro.contaId, conversa.id, mime);
    await subirMidia(deps, caminho, arquivo.buffer, mime);

    const reg = await registrarEnvio(deps, membro.contaId, {
      conversaId: conversa.id,
      usuarioId: membro.usuarioId,
      tipo: corpo.tipo,
      texto: corpo.tipo === 'audio' ? null : corpo.legenda || null,
      midia: { path: caminho, mime, nome },
      assinatura,
      respondeA: corpo.respondeA,
    });
    if (reg.error) {
      await removerMidia(deps, caminho).catch((e) => deps.log.warn('falha ao remover mídia órfã', descreverErro(e)));
    }
    const mensagemId = ok(reg);
    res.status(201).json(await despacharMensagem(deps, mensagemId, membro.contaId, arquivo.buffer));
  });

  r.post('/mensagens/:id/reenviar', exigir('mensagens.enviar'), async (req, res) => {
    const membro = membroDe(res);
    const msg = talvez(
      await deps.supabase
        .from('mensagens')
        .select('id, conversa_id, status, direcao, origem, tentado_em')
        .eq('id', idDe(req))
        .eq('conta_id', membro.contaId)
        .maybeSingle(),
    );
    if (!msg) throw naoEncontrado('Mensagem não encontrada.');
    await conversaVisivel(deps, membro, msg.conversa_id);
    const limite = new Date(Date.now() - PENDENTE_REENVIAVEL_MS);
    // Mensagem de automação ou resposta fora do horário que falhou também pode ser reenviada pelo atendente
    // (continua com a origem dela: a resposta fora do horário reenviada não conta como atendente).
    const reenviavel =
      ORIGENS_REENVIAVEIS.includes(msg.origem) &&
      msg.direcao === 'saida' &&
      (msg.status === 'falhou' || (msg.status === 'pendente' && new Date(msg.tentado_em) < limite));
    if (!reenviavel) throw conflito('status_invalido', MSG_NAO_REENVIAVEL);
    // Resposta fora do horário só é reenviada no mesmo período fechado em que foi registrada.
    if (msg.origem === 'fora_horario' && !(await respostaForaHorarioVigente(deps, membro.contaId, msg.id))) {
      throw conflito('resposta_fora_horario_expirada', MSG_RESPOSTA_FORA_HORARIO_EXPIRADA);
    }
    // Reconfere no update e marca a tentativa: um segundo reenvio simultâneo espera a trava da linha,
    // reavalia o filtro com o tentado_em novo e não passa.
    const marcada = ok(
      await deps.supabase
        .from('mensagens')
        .update({ status: 'pendente', erro: null, tentado_em: new Date().toISOString() })
        .eq('id', msg.id)
        .eq('conta_id', membro.contaId)
        .in('origem', ORIGENS_REENVIAVEIS)
        .eq('direcao', 'saida')
        .or(`status.eq.falhou,and(status.eq.pendente,tentado_em.lt."${limite.toISOString()}")`)
        .select('id'),
    );
    if (marcada.length === 0) throw conflito('status_invalido', MSG_NAO_REENVIAVEL);
    res.json(await despacharMensagem(deps, msg.id, membro.contaId));
  });

  /**
   * Reage a uma mensagem pelo número da conexão. Emoji vazio remove. O WhatsApp guarda uma reação por
   * número: a do CRM é uma só por mensagem (a última, com quem reagiu em usuario_id).
   */
  r.post('/mensagens/:id/reacao', exigir('mensagens.enviar'), async (req, res) => {
    const membro = membroDe(res);
    const msg = talvez(
      await deps.supabase
        .from('mensagens')
        .select('id, conversa_id, externo_id, direcao')
        .eq('id', idDe(req))
        .eq('conta_id', membro.contaId)
        .maybeSingle(),
    );
    if (!msg) throw naoEncontrado('Mensagem não encontrada.');
    await conversaVisivel(deps, membro, msg.conversa_id);
    const { emoji } = validar(corpoReacao, req.body);
    if (!msg.externo_id) {
      throw conflito('mensagem_sem_id', 'Esta mensagem ainda não foi confirmada pelo WhatsApp. Tente de novo em instantes.');
    }
    const conversa = ok(
      await deps.supabase
        .from('conversas')
        .select('id, lead:leads!inner(telefone), conexao:conexoes!inner(id, conta_id, evolution_url, instancia)')
        .eq('id', msg.conversa_id)
        .eq('conta_id', membro.contaId)
        .single(),
    );
    const provedor = await provedorDaConexao(deps, conversa.conexao);
    await provedor.enviarReacao(
      { numero: conversa.lead.telefone, fromMe: msg.direcao === 'saida', externoId: msg.externo_id },
      emoji,
    );

    if (!emoji) {
      ok(
        await deps.supabase
          .from('mensagem_reacoes')
          .delete()
          .eq('conta_id', membro.contaId)
          .eq('mensagem_id', msg.id)
          .eq('autor', 'usuario'),
      );
      res.json({ reacao: null });
      return;
    }
    const reacao = ok(
      await deps.supabase
        .from('mensagem_reacoes')
        .upsert(
          {
            conta_id: membro.contaId,
            mensagem_id: msg.id,
            conversa_id: msg.conversa_id,
            autor: 'usuario',
            usuario_id: membro.usuarioId,
            emoji,
          },
          { onConflict: 'mensagem_id,autor' },
        )
        .select('*')
        .single(),
    );
    res.json({ reacao });
  });

  r.post('/conversas/:id/lida', exigir('mensagens.ver'), async (req, res) => {
    const membro = membroDe(res);
    const conversa = await conversaVisivel(deps, membro, idDe(req));
    // Os dois updates não dependem um do outro: saem juntos. Menções ao próprio usuário nesta conversa (o "@" da
    // lista e o sino) também ficam lidas.
    const [conversas, mencoes] = await Promise.all([
      deps.supabase.from('conversas').update({ nao_lidas: 0 }).eq('id', conversa.id).eq('conta_id', membro.contaId),
      deps.supabase
        .from('nota_mencoes')
        .update({ lida_em: new Date().toISOString() })
        .eq('conta_id', membro.contaId)
        .eq('conversa_id', conversa.id)
        .eq('usuario_id', membro.usuarioId)
        .is('lida_em', null),
    ]);
    ok(conversas);
    ok(mencoes);
    res.status(204).end();
  });

  /**
   * Nota interna: só a equipe vê. Não vai à Evolution e não mexe em prévia, não lidas, responsável, funil nem
   * automações (tabela própria). Menção de quem não vê a conversa é ignorada e volta em `mencoesIgnoradas`.
   */
  r.post('/conversas/:id/notas', exigir('mensagens.ver'), async (req, res) => {
    const membro = membroDe(res);
    const conversa = await conversaVisivel(deps, membro, idDe(req));
    const { texto, mencoes } = validar(corpoNota, req.body);
    const linhas = ok(
      await deps.supabase.rpc('registrar_nota_interna', {
        p_conta_id: membro.contaId,
        p_conversa_id: conversa.id,
        p_autor_id: membro.usuarioId,
        p_texto: texto,
        p_mencoes: mencoes,
      }),
    );
    const resultado = linhas[0];
    if (!resultado) throw new Error('registrar_nota_interna não devolveu a nota');
    const nota = ok(
      await deps.supabase
        .from('notas_internas')
        .select('*')
        .eq('id', resultado.nota_id)
        .eq('conta_id', membro.contaId)
        .single(),
    );
    res.status(201).json({ nota, mencoesIgnoradas: resultado.ignoradas ?? [] });
  });

  /** Membros que podem ser mencionados numa nota desta conversa (veem a conversa e têm Mensagens). */
  r.get('/conversas/:id/mencionaveis', exigir('mensagens.ver'), async (req, res) => {
    const membro = membroDe(res);
    const conversa = await conversaVisivel(deps, membro, idDe(req));
    const ids = ok(
      await deps.supabase.rpc('mencionaveis_da_conversa', { p_conta_id: membro.contaId, p_conversa_id: conversa.id }),
    );
    res.json({ usuarioIds: ids });
  });

  r.post('/conversas/:id/assumir', exigir('mensagens.ver'), async (req, res) => {
    const membro = membroDe(res);
    const conversa = await conversaVisivel(deps, membro, idDe(req));
    if (conversa.responsavel_id) throw conflito('conversa_com_responsavel', 'A conversa já tem responsável.');
    // Pela função: trava advisory → lead → conversa (o trigger do atendente principal do lead mexe no lead).
    const linhas = ok(
      await deps.supabase.rpc('atribuir_responsavel_conversa', {
        p_conta_id: membro.contaId,
        p_conversa_id: conversa.id,
        p_usuario_id: membro.usuarioId,
        p_so_sem_responsavel: true,
      }),
    );
    if (linhas.length === 0) throw conflito('conversa_com_responsavel', 'A conversa já tem responsável.');
    res.json(linhas[0]);
  });

  r.post('/conversas/:id/transferir', exigir('mensagens.ver'), async (req, res) => {
    const membro = membroDe(res);
    const conversa = await conversaVisivel(deps, membro, idDe(req));
    if (!podeTransferir(await carregarAcesso(deps, membro), conversa)) {
      throw proibido('Você não tem permissão para transferir conversas deste número.');
    }
    const { usuarioId } = validar(corpoTransferir, req.body);
    // Destino: acesso total, ou o número da conversa e mensagens.ver (mesma regra do rodízio).
    const destino = await carregarMembro(deps, usuarioId, membro.contaId);
    if (!destino) throw invalido('usuario_invalido', 'O usuário de destino não é membro desta conta.');
    if (!podeAtender(await carregarAcesso(deps, destino), conversa.conexao_id)) {
      throw invalido('usuario_sem_acesso', 'O usuário de destino não atende este número ou o cargo dele não dá acesso a Mensagens.');
    }
    const [atualizada] = ok(
      await deps.supabase.rpc('atribuir_responsavel_conversa', {
        p_conta_id: membro.contaId,
        p_conversa_id: conversa.id,
        p_usuario_id: usuarioId,
      }),
    );
    if (!atualizada) throw naoEncontrado('Conversa não encontrada.');
    res.json(atualizada);
  });

  return r;
}

const EMOJI = /^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|\u200d|\ufe0f|\u20e3)+$/u;
const EMOJI_BASE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;

/** Só emoji (sem texto comum), com ao menos um pictograma, bandeira ou keycap. */
export function ehEmoji(v: string): boolean {
  return EMOJI.test(v) && EMOJI_BASE.test(v);
}

/**
 * Mime aceito para o tipo de envio. Lista fechada: fora dela vira application/octet-stream (.bin);
 * a extensão vem do mime, nunca do nome. 422 se o tipo exige um formato e o arquivo não é dele.
 */
export function conferirMime(tipo: TipoMidiaEnvio, mimeEnviado: string): string {
  const mime = mimeAceito(mimeEnviado);
  if (tipo === 'audio' && !MIMES_AUDIO.has(mime)) {
    throw invalido('formato_invalido', 'Formato de áudio não aceito. Use webm, ogg, mp4 ou mpeg.');
  }
  if (tipo === 'imagem' && !MIMES_IMAGEM.has(mime)) {
    throw invalido('formato_invalido', 'Formato de imagem não aceito. Use jpeg, png, webp ou gif.');
  }
  if (tipo === 'video' && !MIMES_VIDEO.has(mime)) {
    throw invalido('formato_invalido', 'Formato de vídeo não aceito. Use mp4, 3gp ou mov.');
  }
  return mime;
}

/** Multer entrega o nome em latin1; o navegador manda UTF-8. */
export function nomeOriginal(nome: string): string {
  const utf8 = Buffer.from(nome, 'latin1').toString('utf8');
  const limpo = (utf8.includes('�') ? nome : utf8).replace(/[/\\]/g, '_').trim();
  return limpo.slice(0, 200) || 'arquivo';
}

