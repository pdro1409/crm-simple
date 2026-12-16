import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { conversaVisivel } from '../acesso.js';
import { exigir, membroDe, type Membro } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok, talvez } from '../db/cliente.js';
import type { Json } from '../db/tipos.js';
import { conferirCitacao, conferirNaoArquivada, despacharMensagem, registrarEnvio } from '../envio.js';
import { ErroApi, invalido, naoEncontrado } from '../erros.js';
import {
  caminhoFavorita,
  converterFigurinha,
  hashFigurinha,
  LIMITE_UPLOAD_FIGURINHA,
  MIMES_FIGURINHA,
  webpAnimado,
} from '../figurinha.js';
import { descreverErro } from '../log.js';
import { BUCKET, baixarMidiaStorage, caminhoMidia, mimeAceito, removerMidia, subirMidia } from '../midia.js';
import { esquemaUuid, idDe, validar } from '../validacao.js';

const MIME_WEBP = 'image/webp';

/** Caminho no bucket: {conta}/{pasta}/{arquivo}, sem "..", sem barra inicial. */
const esquemaCaminho = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .regex(/^[0-9a-f-]{36}\/[A-Za-z0-9-]+\/[A-Za-z0-9-]+\.webp$/, 'caminho inválido');

const corpoFigurinhaJson = z.object({ midiaPath: esquemaCaminho, respondeA: esquemaUuid.optional() });
const corpoFigurinhaArquivo = z.object({ respondeA: esquemaUuid.optional() });
const corpoFavoritar = z.object({ mensagemId: esquemaUuid });
const corpoDesfavoritar = z.object({ midiaPath: esquemaCaminho });

const uploadFigurinha = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: LIMITE_UPLOAD_FIGURINHA, files: 1 },
});

/** Multipart só quando o corpo é multipart (o mesmo POST aceita JSON com `midiaPath`); 5 MB com mensagem própria. */
function talvezUpload(req: Request, res: Response, next: NextFunction) {
  if (!req.is('multipart/form-data')) {
    next();
    return;
  }
  uploadFigurinha.single('arquivo')(req, res, (err?: unknown) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      next(new ErroApi(413, 'arquivo_grande', 'A imagem passa do limite de 5 MB.'));
      return;
    }
    next(err);
  });
}

const naoEncontrada = () => naoEncontrado('Figurinha não encontrada.');

/**
 * Origem de uma figurinha já no bucket: favorita da conta, ou figurinha de mensagem numa conversa que o membro vê
 * (os recentes). Caminho de outra conta ou que o membro não vê: 404.
 */
async function conferirOrigem(deps: Deps, membro: Membro, caminho: string): Promise<void> {
  if (!caminho.startsWith(`${membro.contaId}/`)) throw naoEncontrada();
  if (caminho.split('/')[1] === 'figurinhas') {
    const fav = talvez(
      await deps.supabase
        .from('figurinhas_favoritas')
        .select('id')
        .eq('conta_id', membro.contaId)
        .eq('midia_path', caminho)
        .maybeSingle(),
    );
    if (!fav) throw naoEncontrada();
    return;
  }
  const msg = talvez(
    await deps.supabase
      .from('mensagens')
      .select('conversa_id')
      .eq('conta_id', membro.contaId)
      .eq('tipo', 'figurinha')
      .eq('midia_path', caminho)
      .limit(1)
      .maybeSingle(),
  );
  if (!msg) throw naoEncontrada();
  await conversaVisivel(deps, membro, msg.conversa_id).catch(() => {
    throw naoEncontrada();
  });
}

export function rotasFigurinhas(deps: Deps): Router {
  const r = Router();

  /**
   * Envia uma figurinha: multipart com `arquivo` (PNG, JPG ou WebP até 5 MB, convertido aqui para WebP 512×512 até
   * 100 KB) ou JSON `{ midiaPath }` de uma recente ou favorita (o servidor copia o arquivo do bucket para a pasta
   * da conversa). Sem assinatura nem legenda; citação com `respondeA`.
   */
  r.post('/conversas/:id/figurinha', exigir('mensagens.enviar'), talvezUpload, async (req, res) => {
    const membro = membroDe(res);
    const conversa = await conversaVisivel(deps, membro, idDe(req));
    conferirNaoArquivada(conversa);
    let bytes: Buffer;
    let respondeA: string | undefined;
    if (req.is('multipart/form-data')) {
      ({ respondeA } = validar(corpoFigurinhaArquivo, req.body));
      const arquivo = req.file;
      if (!arquivo || arquivo.size === 0) throw invalido('arquivo_ausente', 'Envie uma imagem.');
      if (!MIMES_FIGURINHA.has(mimeAceito(arquivo.mimetype))) {
        throw invalido('formato_invalido', 'Formato não aceito. Use PNG, JPG ou WebP.');
      }
      bytes = await converterFigurinha(arquivo.buffer);
    } else {
      const corpo = validar(corpoFigurinhaJson, req.body);
      respondeA = corpo.respondeA;
      await conferirOrigem(deps, membro, corpo.midiaPath);
      bytes = await baixarMidiaStorage(deps, corpo.midiaPath).catch(() => {
        throw naoEncontrada();
      });
    }
    if (respondeA) await conferirCitacao(deps, membro.contaId, conversa.id, respondeA);

    const caminho = caminhoMidia(membro.contaId, conversa.id, MIME_WEBP);
    await subirMidia(deps, caminho, bytes, MIME_WEBP);
    const reg = await registrarEnvio(deps, membro.contaId, {
      conversaId: conversa.id,
      usuarioId: membro.usuarioId,
      tipo: 'figurinha',
      texto: null,
      midia: { path: caminho, mime: MIME_WEBP, nome: null },
      assinatura: null,
      respondeA,
    });
    if (reg.error) {
      await removerMidia(deps, caminho).catch((e) => deps.log.warn('falha ao remover mídia órfã', descreverErro(e)));
    }
    const mensagemId = ok(reg);
    // dados (animada e hash, para os recentes não repetirem a figurinha) é só complemento: se a gravação falhar,
    // fica no log e a figurinha é despachada mesmo assim (a mensagem pendente não pode ficar parada).
    const dados = { animada: webpAnimado(bytes), hash: hashFigurinha(bytes) };
    try {
      ok(
        await deps.supabase
          .from('mensagens')
          .update({ dados: dados as unknown as Json })
          .eq('id', mensagemId)
          .eq('conta_id', membro.contaId),
      );
    } catch (e) {
      deps.log.warn('falha ao gravar os dados da figurinha enviada', { mensagemId, ...descreverErro(e) });
    }
    res.status(201).json(await despacharMensagem(deps, mensagemId, membro.contaId, bytes));
  });

  /** Favorita a figurinha de uma mensagem (para a equipe toda). Idempotente: a mesma figurinha é uma favorita só. */
  r.post('/figurinhas/favoritas', exigir('mensagens.enviar'), async (req, res) => {
    const membro = membroDe(res);
    const { mensagemId } = validar(corpoFavoritar, req.body);
    const msg = talvez(
      await deps.supabase
        .from('mensagens')
        .select('id, conversa_id, tipo, midia_path')
        .eq('id', mensagemId)
        .eq('conta_id', membro.contaId)
        .maybeSingle(),
    );
    if (!msg) throw naoEncontrado('Mensagem não encontrada.');
    await conversaVisivel(deps, membro, msg.conversa_id);
    if (msg.tipo !== 'figurinha' || !msg.midia_path) {
      throw invalido('mensagem_sem_figurinha', 'Só figurinhas podem ser favoritadas.');
    }
    const bytes = await baixarMidiaStorage(deps, msg.midia_path);
    const caminho = caminhoFavorita(membro.contaId, hashFigurinha(bytes));
    const { error } = await deps.supabase.storage
      .from(BUCKET)
      .upload(caminho, bytes, { contentType: MIME_WEBP, upsert: true });
    if (error) throw new Error(`Falha no upload da favorita: ${error.message}`);
    ok(
      await deps.supabase
        .from('figurinhas_favoritas')
        .upsert(
          { conta_id: membro.contaId, midia_path: caminho, criada_por: membro.usuarioId },
          { onConflict: 'conta_id,midia_path', ignoreDuplicates: true },
        ),
    );
    const favorita = ok(
      await deps.supabase
        .from('figurinhas_favoritas')
        .select('*')
        .eq('conta_id', membro.contaId)
        .eq('midia_path', caminho)
        .single(),
    );
    res.status(201).json(favorita);
  });

  /** Tira a estrela (de todos). O arquivo da favorita sai junto; as mensagens enviadas têm cópia própria. */
  r.delete('/figurinhas/favoritas', exigir('mensagens.enviar'), async (req, res) => {
    const membro = membroDe(res);
    const { midiaPath } = validar(corpoDesfavoritar, req.body);
    const removidas = ok(
      await deps.supabase
        .from('figurinhas_favoritas')
        .delete()
        .eq('conta_id', membro.contaId)
        .eq('midia_path', midiaPath)
        .select('midia_path'),
    );
    if (removidas.length === 0) throw naoEncontrada();
    await removerMidia(deps, midiaPath).catch((e) =>
      deps.log.warn('falha ao remover o arquivo da favorita', descreverErro(e)),
    );
    res.status(204).end();
  });

  return r;
}
