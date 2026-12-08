import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { carregarAcesso, conversaVisivel, podeTransferir } from '../acesso.js';
import { membroDe } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok, talvez } from '../db/cliente.js';
import { conflito, invalido, naoEncontrado, proibido } from '../erros.js';
import { despacharMensagem } from '../envio.js';
import { descreverErro } from '../log.js';
import { caminhoMidia, mimeAceito, removerMidia, subirMidia } from '../midia.js';
import { esquemaUuid, idDe, validar } from '../validacao.js';

export const LIMITE_UPLOAD = 50 * 1024 * 1024;
const MIMES_AUDIO = new Set(['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg']);
export const MIMES_IMAGEM = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
/** Mensagem pendente há mais que isto (provável timeout do provedor) pode ser reenviada. */
export const PENDENTE_REENVIAVEL_MS = 2 * 60_000;
const MSG_NAO_REENVIAVEL = 'Só é possível reenviar mensagens que falharam ou que estão pendentes há mais de 2 minutos.';

const corpoTexto = z.object({ texto: z.string().trim().min(1).max(4096) });
const corpoMidia = z.object({
  tipo: z.enum(['imagem', 'documento', 'audio']),
  legenda: z.string().trim().max(1024).optional(),
});
const corpoTransferir = z.object({ usuarioId: esquemaUuid });

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITE_UPLOAD, files: 1 } });

export function rotasConversas(deps: Deps): Router {
  const r = Router();

  r.post('/conversas/:id/mensagens', async (req, res) => {
    const membro = membroDe(res);
    const conversa = await conversaVisivel(deps, membro, idDe(req));
    const { texto } = validar(corpoTexto, req.body);
    const mensagemId = ok(
      await deps.supabase.rpc('registrar_mensagem_enviada', {
        p_conta_id: membro.contaId,
        p_conversa_id: conversa.id,
        p_usuario_id: membro.usuarioId,
        p_tipo: 'texto',
        p_texto: texto,
      }),
    );
    res.status(201).json(await despacharMensagem(deps, mensagemId, membro.contaId));
  });

  r.post('/conversas/:id/midia', upload.single('arquivo'), async (req, res) => {
    const membro = membroDe(res);
    const conversa = await conversaVisivel(deps, membro, idDe(req));
    const corpo = validar(corpoMidia, req.body);
    const arquivo = req.file;
    if (!arquivo || arquivo.size === 0) throw invalido('arquivo_ausente', 'Envie o arquivo no campo "arquivo".');

    // Lista fechada: fora dela vira application/octet-stream (.bin). A extensão vem do mime, nunca do nome.
    const mime = mimeAceito(arquivo.mimetype);
    if (corpo.tipo === 'audio' && !MIMES_AUDIO.has(mime)) {
      throw invalido('formato_invalido', 'Formato de áudio não aceito. Use webm, ogg, mp4 ou mpeg.');
    }
    if (corpo.tipo === 'imagem' && !MIMES_IMAGEM.has(mime)) {
      throw invalido('formato_invalido', 'Formato de imagem não aceito. Use jpeg, png, webp ou gif.');
    }

    // O nome original só vai para midia_nome (exibição e envio ao WhatsApp).
    const nome = nomeOriginal(arquivo.originalname);
    const caminho = caminhoMidia(membro.contaId, conversa.id, mime);
    await subirMidia(deps, caminho, arquivo.buffer, mime);

    const reg = await deps.supabase.rpc('registrar_mensagem_enviada', {
      p_conta_id: membro.contaId,
      p_conversa_id: conversa.id,
      p_usuario_id: membro.usuarioId,
      p_tipo: corpo.tipo,
      p_texto: (corpo.tipo === 'audio' ? null : corpo.legenda || null) as string,
      p_midia_path: caminho,
      p_midia_mime: mime,
      p_midia_nome: nome,
    });
    if (reg.error) {
      await removerMidia(deps, caminho).catch((e) => deps.log.warn('falha ao remover mídia órfã', descreverErro(e)));
    }
    const mensagemId = ok(reg);
    res.status(201).json(await despacharMensagem(deps, mensagemId, membro.contaId, arquivo.buffer));
  });

  r.post('/mensagens/:id/reenviar', async (req, res) => {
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
    // Mensagem de automação que falhou também pode ser reenviada pelo atendente.
    const reenviavel =
      (msg.origem === 'crm' || msg.origem === 'automacao') &&
      msg.direcao === 'saida' &&
      (msg.status === 'falhou' || (msg.status === 'pendente' && new Date(msg.tentado_em) < limite));
    if (!reenviavel) throw conflito('status_invalido', MSG_NAO_REENVIAVEL);
    // Reconfere no update e marca a tentativa: um segundo reenvio simultâneo espera a trava da linha,
    // reavalia o filtro com o tentado_em novo e não passa.
    const marcada = ok(
      await deps.supabase
        .from('mensagens')
        .update({ status: 'pendente', erro: null, tentado_em: new Date().toISOString() })
        .eq('id', msg.id)
        .eq('conta_id', membro.contaId)
        .in('origem', ['crm', 'automacao'])
        .eq('direcao', 'saida')
        .or(`status.eq.falhou,and(status.eq.pendente,tentado_em.lt."${limite.toISOString()}")`)
        .select('id'),
    );
    if (marcada.length === 0) throw conflito('status_invalido', MSG_NAO_REENVIAVEL);
    res.json(await despacharMensagem(deps, msg.id, membro.contaId));
  });

  r.post('/conversas/:id/lida', async (req, res) => {
    const membro = membroDe(res);
    const conversa = await conversaVisivel(deps, membro, idDe(req));
    ok(
      await deps.supabase.from('conversas').update({ nao_lidas: 0 }).eq('id', conversa.id).eq('conta_id', membro.contaId),
    );
    res.status(204).end();
  });

  r.post('/conversas/:id/assumir', async (req, res) => {
    const membro = membroDe(res);
    const conversa = await conversaVisivel(deps, membro, idDe(req));
    if (conversa.responsavel_id) throw conflito('conversa_com_responsavel', 'A conversa já tem responsável.');
    const linhas = ok(
      await deps.supabase
        .from('conversas')
        .update({ responsavel_id: membro.usuarioId })
        .eq('id', conversa.id)
        .eq('conta_id', membro.contaId)
        .is('responsavel_id', null)
        .select('*'),
    );
    if (linhas.length === 0) throw conflito('conversa_com_responsavel', 'A conversa já tem responsável.');
    res.json(linhas[0]);
  });

  r.post('/conversas/:id/transferir', async (req, res) => {
    const membro = membroDe(res);
    const conversa = await conversaVisivel(deps, membro, idDe(req));
    if (!podeTransferir(await carregarAcesso(deps, membro), conversa)) {
      throw proibido('Você não tem permissão para transferir conversas deste número.');
    }
    const { usuarioId } = validar(corpoTransferir, req.body);
    const destino = talvez(
      await deps.supabase
        .from('membros')
        .select('usuario_id, papel')
        .eq('conta_id', membro.contaId)
        .eq('usuario_id', usuarioId)
        .maybeSingle(),
    );
    if (!destino) throw invalido('usuario_invalido', 'O usuário de destino não é membro desta conta.');
    if (destino.papel !== 'admin') {
      const acesso = talvez(
        await deps.supabase
          .from('usuario_conexoes')
          .select('usuario_id')
          .eq('conta_id', membro.contaId)
          .eq('usuario_id', usuarioId)
          .eq('conexao_id', conversa.conexao_id)
          .maybeSingle(),
      );
      if (!acesso) throw invalido('usuario_sem_acesso', 'O usuário de destino não tem acesso a esta conexão.');
    }
    const atualizada = ok(
      await deps.supabase
        .from('conversas')
        .update({ responsavel_id: usuarioId })
        .eq('id', conversa.id)
        .eq('conta_id', membro.contaId)
        .select('*')
        .single(),
    );
    res.json(atualizada);
  });

  return r;
}

/** Multer entrega o nome em latin1; o navegador manda UTF-8. */
export function nomeOriginal(nome: string): string {
  const utf8 = Buffer.from(nome, 'latin1').toString('utf8');
  const limpo = (utf8.includes('�') ? nome : utf8).replace(/[/\\]/g, '_').trim();
  return limpo.slice(0, 200) || 'arquivo';
}

