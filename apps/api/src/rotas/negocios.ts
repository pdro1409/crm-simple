import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { conversaVisivel, leadVisivel } from '../acesso.js';
import { exigir, membroDe, type Membro } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok, talvez, type Linha } from '../db/cliente.js';
import { carregarAlcance, funilNoAlcance } from '../alcance.js';
import { ErroApi, invalido, naoEncontrado, proibido } from '../erros.js';
import { descreverErro } from '../log.js';
import { baixarMidiaStorage, mimeBase } from '../midia.js';
import { esquemaUuid, idDe, validar } from '../validacao.js';
import { nomeOriginal } from './conversas.js';

export const BUCKET_NEGOCIOS = 'negocios';
export const LIMITE_ARQUIVO_NEGOCIO = 20 * 1024 * 1024;

/**
 * Mimes aceitos nos arquivos do negócio, com a extensão de cada um. É a mesma lista do `allowed_mime_types` do bucket
 * `negocios` (migration 20261209214637_negocios_storage.sql): PDF, imagens (jpg, png, webp), Word, Excel e texto.
 */
export const MIMES_NEGOCIO: Readonly<Record<string, string>> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'text/plain': 'txt',
};

const MSG_FORMATO = 'Formato não aceito. Envie PDF, imagem (jpg, png, webp), Word, Excel ou texto.';
const MSG_GRANDE = 'O arquivo passa do limite de 20 MB.';
const DIA_MS = 24 * 60 * 60 * 1000;
export const PERIODO_MAXIMO_DIAS = 366;
const DEADLOCK = '40P01';
const TENTATIVAS_EXCLUIR = 3;

/** Texto vazio (ou só espaços) vira null: apagar o campo. */
const vazioNulo = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const titulo = z.preprocess(vazioNulo, z.string().trim().min(1).max(120).nullable()).optional();
/**
 * BRL, até 2 casas, 0 a 999.999.999.999,99 (numeric(14,2)). null apaga. A conta das casas compara o número
 * arredondado com ele mesmo: uma tolerância fixa em `v * 100` recusa valores grandes válidos (ex.: 10000000123.03).
 */
export const esquemaValor = z
  .number()
  .min(0)
  .max(999_999_999_999.99)
  .refine((v) => Math.round(v * 100) / 100 === v, 'até 2 casas decimais')
  .nullable()
  .optional();
const valor = esquemaValor;

const corpoCriar = z.object({ leadId: esquemaUuid, etapaId: esquemaUuid, titulo, valor }).strict();
const corpoEditar = z
  .object({ titulo, valor })
  .strict()
  .refine((c) => c.titulo !== undefined || c.valor !== undefined, 'Nenhum campo para alterar.');
const corpoMover = z.object({ etapaId: esquemaUuid }).strict();
const corpoDaMensagem = z.object({ mensagemId: esquemaUuid }).strict();
const corpoNomeArquivo = z.object({ nome: z.string().trim().min(1).max(200) }).strict();
const consultaDashboard = z.object({
  inicio: z.iso.datetime({ offset: true }),
  fim: z.iso.datetime({ offset: true }),
  funilId: z.preprocess((v) => (v === '' ? undefined : v), esquemaUuid.optional()),
});

const uploadArquivo = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: LIMITE_ARQUIVO_NEGOCIO, files: 1 },
}).single('arquivo');

/** Multer com o limite do negócio (20 MB): o tratador geral fala em 50 MB. */
function receberArquivo(req: Request, res: Response, next: NextFunction) {
  uploadArquivo(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      next(new ErroApi(413, 'arquivo_grande', MSG_GRANDE));
      return;
    }
    next(err);
  });
}

/** Nome exibido: sem barras nem caracteres de controle, 1–200. */
export function sanearNome(nome: string, padrao = 'arquivo'): string {
  // eslint-disable-next-line no-control-regex
  const limpo = nome.replace(/[/\\]/g, '_').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return limpo.slice(0, 200).trim() || padrao;
}

/** Extensões aceitas para cada mime além da principal de `MIMES_NEGOCIO`. */
const EXTENSOES_EXTRAS: Readonly<Record<string, readonly string[]>> = { 'image/jpeg': ['jpeg'] };
/** Final que conta como extensão (e é trocado): ponto + 1 a 4 caracteres com ao menos uma letra. */
const EXTENSAO = /\.(?=[a-z0-9]{0,3}[a-z])[a-z0-9]{1,4}$/i;

/**
 * Nome exibido e baixado de um arquivo do negócio: `sanearNome` e a extensão do mime guardado. Se o nome não termina
 * na extensão certa, troca a que tem (`contrato.html` → `contrato.pdf`) ou acrescenta (`foto` → `foto.png`), para o
 * arquivo baixado não abrir como outro tipo.
 */
export function nomeDoArquivo(nome: string, mime: string, padrao = 'arquivo'): string {
  const principal = MIMES_NEGOCIO[mime];
  const limpo = sanearNome(nome, padrao);
  if (!principal) return limpo;
  const aceitas = [principal, ...(EXTENSOES_EXTRAS[mime] ?? [])];
  const atual = EXTENSAO.exec(limpo);
  if (atual && aceitas.includes(atual[0].slice(1).toLowerCase())) return limpo;
  const base = (atual ? limpo.slice(0, atual.index) : limpo).trim() || padrao.replace(EXTENSAO, '') || 'arquivo';
  return `${base.slice(0, 200 - principal.length - 1).trim()}.${principal}`;
}

/** Negócio da conta do membro cujo lead ele vê. 404 caso contrário (não revela negócio de lead oculto). */
export async function negocioVisivel(deps: Deps, membro: Membro, negocioId: string): Promise<Linha<'negocios'>> {
  const negocio = talvez(
    await deps.supabase.from('negocios').select('*').eq('id', negocioId).eq('conta_id', membro.contaId).maybeSingle(),
  );
  if (!negocio) throw naoEncontrado('Negócio não encontrado.');
  try {
    await leadVisivel(deps, membro, negocio.lead_id);
  } catch (e) {
    if (e instanceof ErroApi && e.status === 404) throw naoEncontrado('Negócio não encontrado.');
    throw e;
  }
  return negocio;
}

export function rotasNegocios(deps: Deps): Router {
  const r = Router();

  /**
   * Alcance de funis do cargo no destino de um negócio (criar ou mover). Administrador passa direto. `funilAtual`: o
   * funil em que o negócio já está fica liberado (ficha aberta pela conversa de um lead fora do alcance: a pessoa
   * pode mudar a etapa dentro do funil atual, mas não levar o negócio para outro funil fora do alcance).
   * Etapa inexistente segue para a função SQL, que dá o erro de sempre.
   */
  async function conferirFunilDestino(membro: Membro, etapaId: string, funilAtual: string | null) {
    if (membro.acessoTotal) return;
    const etapa = talvez(
      await deps.supabase.from('etapas').select('funil_id').eq('id', etapaId).eq('conta_id', membro.contaId).maybeSingle(),
    );
    if (!etapa || etapa.funil_id === funilAtual) return;
    const alcance = await carregarAlcance(deps, membro);
    if (!funilNoAlcance(alcance, etapa.funil_id)) throw proibido('Você não tem acesso a este funil.');
  }

  async function negocioDaConta(contaId: string, id: string): Promise<Linha<'negocios'>> {
    return ok(await deps.supabase.from('negocios').select('*').eq('id', id).eq('conta_id', contaId).single());
  }

  /** Grava o objeto e depois a linha; se a linha falhar, apaga o objeto. */
  async function salvarArquivo(
    membro: Membro,
    negocio: Linha<'negocios'>,
    dados: Buffer,
    mime: string,
    nome: string,
  ): Promise<Linha<'negocio_arquivos'>> {
    const path = `${membro.contaId}/${negocio.id}/${randomUUID()}.${MIMES_NEGOCIO[mime]}`;
    const up = await deps.supabase.storage.from(BUCKET_NEGOCIOS).upload(path, dados, { contentType: mime, upsert: false });
    if (up.error) throw new Error(`Falha no upload do arquivo do negócio: ${up.error.message}`);
    const ins = await deps.supabase
      .from('negocio_arquivos')
      .insert({
        conta_id: membro.contaId,
        negocio_id: negocio.id,
        nome,
        path,
        mime,
        tamanho: dados.length,
        enviado_por: membro.usuarioId,
      })
      .select('*')
      .single();
    if (ins.error) {
      await removerObjetos(deps, [path]).catch((e) =>
        deps.log.warn('falha ao remover arquivo órfão do negócio', descreverErro(e)),
      );
      // Negócio excluído entre a conferência e o insert.
      if (ins.error.code === '23503') throw naoEncontrado('Negócio não encontrado.');
    }
    return ok(ins);
  }

  r.post('/negocios', exigir('negocios.editar'), async (req, res) => {
    const membro = membroDe(res);
    const corpo = validar(corpoCriar, req.body);
    const lead = await leadVisivel(deps, membro, corpo.leadId);
    await conferirFunilDestino(membro, corpo.etapaId, null);
    const id = ok(
      await deps.supabase.rpc('criar_negocio', {
        p_conta_id: membro.contaId,
        p_lead_id: lead.id,
        p_etapa_id: corpo.etapaId,
        p_titulo: (corpo.titulo ?? null) as string,
        p_valor: (corpo.valor ?? null) as number,
        p_motivo: 'manual',
        p_usuario_id: membro.usuarioId,
      }),
    );
    res.status(201).json(await negocioDaConta(membro.contaId, id));
  });

  r.patch('/negocios/:id', exigir('negocios.editar'), async (req, res) => {
    const membro = membroDe(res);
    const negocio = await negocioVisivel(deps, membro, idDe(req));
    const corpo = validar(corpoEditar, req.body);
    const mudancas: { titulo?: string | null; valor?: number | null; valor_manual?: boolean } = {};
    if (corpo.titulo !== undefined) mudancas.titulo = corpo.titulo;
    // Valor editado à mão: a soma dos produtos deixa de sobrescrever (volta com POST /negocios/:id/usar-soma).
    if (corpo.valor !== undefined) {
      mudancas.valor = corpo.valor;
      mudancas.valor_manual = true;
    }
    const linhas = ok(
      await deps.supabase
        .from('negocios')
        .update(mudancas)
        .eq('id', negocio.id)
        .eq('conta_id', membro.contaId)
        .select('*'),
    );
    if (linhas.length === 0) throw naoEncontrado('Negócio não encontrado.');
    res.json(linhas[0]);
  });

  r.post('/negocios/:id/mover', exigir('funil.mover'), async (req, res) => {
    const membro = membroDe(res);
    const negocio = await negocioVisivel(deps, membro, idDe(req));
    const { etapaId } = validar(corpoMover, req.body);
    await conferirFunilDestino(membro, etapaId, negocio.funil_id);
    ok(
      await deps.supabase.rpc('mover_negocio', {
        p_conta_id: membro.contaId,
        p_negocio_id: negocio.id,
        p_etapa_id: etapaId,
        p_motivo: 'manual',
        p_usuario_id: membro.usuarioId,
      }),
    );
    res.json(await negocioDaConta(membro.contaId, negocio.id));
  });

  r.delete('/negocios/:id', exigir('negocios.excluir'), async (req, res) => {
    const membro = membroDe(res);
    const negocio = await negocioVisivel(deps, membro, idDe(req));
    const args = { p_conta_id: membro.contaId, p_negocio_id: negocio.id };
    // Deadlock (40P01) com o consumidor de automações: o Postgres desfaz a transação inteira, então repetir é seguro.
    let rr = await deps.supabase.rpc('excluir_negocio', args);
    for (let tentativa = 1; rr.error?.code === DEADLOCK && tentativa < TENTATIVAS_EXCLUIR; tentativa++) {
      deps.log.warn('deadlock ao excluir negócio; tentando de novo', { negocioId: negocio.id, tentativa });
      rr = await deps.supabase.rpc('excluir_negocio', args);
    }
    const paths = ok(rr);
    await removerObjetos(deps, paths).catch((e) =>
      deps.log.warn('falha ao limpar o Storage do negócio excluído', { negocioId: negocio.id, ...descreverErro(e) }),
    );
    res.status(204).end();
  });

  r.post('/negocios/:id/arquivos', exigir('negocios.editar'), receberArquivo, async (req, res) => {
    const membro = membroDe(res);
    const negocio = await negocioVisivel(deps, membro, idDe(req));
    const arquivo = req.file;
    if (!arquivo || arquivo.size === 0) throw invalido('arquivo_ausente', 'Envie um arquivo.');
    const mime = mimeBase(arquivo.mimetype);
    if (!mime || !Object.hasOwn(MIMES_NEGOCIO, mime)) throw invalido('formato_invalido', MSG_FORMATO);
    const nome = nomeDoArquivo(nomeOriginal(arquivo.originalname), mime);
    res.status(201).json(await salvarArquivo(membro, negocio, arquivo.buffer, mime, nome));
  });

  /** Copia a mídia (documento/imagem) de uma mensagem de conversa visível do mesmo lead para o negócio. */
  r.post(
    '/negocios/:id/arquivos/da-mensagem',
    exigir('negocios.editar'),
    exigir('mensagens.ver'),
    async (req, res) => {
      const membro = membroDe(res);
      const negocio = await negocioVisivel(deps, membro, idDe(req));
      const { mensagemId } = validar(corpoDaMensagem, req.body);
      const msg = talvez(
        await deps.supabase
          .from('mensagens')
          .select('id, conversa_id, tipo, midia_path, midia_mime, midia_nome')
          .eq('id', mensagemId)
          .eq('conta_id', membro.contaId)
          .maybeSingle(),
      );
      if (!msg) throw naoEncontrado('Mensagem não encontrada.');
      const conversa = await conversaVisivel(deps, membro, msg.conversa_id).catch((e: unknown) => {
        if (e instanceof ErroApi && e.status === 404) throw naoEncontrado('Mensagem não encontrada.');
        throw e;
      });
      if (conversa.lead_id !== negocio.lead_id) {
        throw invalido('mensagem_de_outro_lead', 'A mensagem é de outro lead.');
      }
      if ((msg.tipo !== 'documento' && msg.tipo !== 'imagem') || !msg.midia_path) {
        throw invalido('sem_midia', 'Só é possível salvar documento ou imagem já recebidos.');
      }
      const mime = mimeBase(msg.midia_mime);
      if (!mime || !Object.hasOwn(MIMES_NEGOCIO, mime)) throw invalido('formato_invalido', MSG_FORMATO);
      const dados = await baixarMidiaStorage(deps, msg.midia_path);
      if (dados.length > LIMITE_ARQUIVO_NEGOCIO) throw new ErroApi(413, 'arquivo_grande', MSG_GRANDE);
      if (dados.length === 0) throw invalido('sem_midia', 'Só é possível salvar documento ou imagem já recebidos.');
      const padrao = `${msg.tipo === 'imagem' ? 'imagem' : 'documento'}.${MIMES_NEGOCIO[mime]}`;
      const nome = nomeDoArquivo(msg.midia_nome ?? '', mime, padrao);
      res.status(201).json(await salvarArquivo(membro, negocio, dados, mime, nome));
    },
  );

  async function arquivoVisivel(membro: Membro, id: string): Promise<Linha<'negocio_arquivos'>> {
    const arquivo = talvez(
      await deps.supabase.from('negocio_arquivos').select('*').eq('id', id).eq('conta_id', membro.contaId).maybeSingle(),
    );
    if (!arquivo) throw naoEncontrado('Arquivo não encontrado.');
    await negocioVisivel(deps, membro, arquivo.negocio_id).catch((e: unknown) => {
      if (e instanceof ErroApi && e.status === 404) throw naoEncontrado('Arquivo não encontrado.');
      throw e;
    });
    return arquivo;
  }

  r.patch('/negocio-arquivos/:id', exigir('negocios.editar'), async (req, res) => {
    const membro = membroDe(res);
    const arquivo = await arquivoVisivel(membro, idDe(req));
    const { nome } = validar(corpoNomeArquivo, req.body);
    const linhas = ok(
      await deps.supabase
        .from('negocio_arquivos')
        .update({ nome: nomeDoArquivo(nome, arquivo.mime) })
        .eq('id', arquivo.id)
        .eq('conta_id', membro.contaId)
        .select('*'),
    );
    if (linhas.length === 0) throw naoEncontrado('Arquivo não encontrado.');
    res.json(linhas[0]);
  });

  /** Apaga a linha e depois o objeto (falha no Storage só vai para o log). */
  r.delete('/negocio-arquivos/:id', exigir('negocios.editar'), async (req, res) => {
    const membro = membroDe(res);
    const arquivo = await arquivoVisivel(membro, idDe(req));
    ok(await deps.supabase.from('negocio_arquivos').delete().eq('id', arquivo.id).eq('conta_id', membro.contaId));
    await removerObjetos(deps, [arquivo.path]).catch((e) =>
      deps.log.warn('falha ao remover arquivo do negócio no Storage', { arquivoId: arquivo.id, ...descreverErro(e) }),
    );
    res.status(204).end();
  });

  /**
   * Dashboard da conta. Período [inicio, fim), no máximo 366 dias. Cargo com "só os funis em que está": os números de
   * negócio ficam nos funis do alcance (p_funil_ids) e o funil escolhido precisa estar nele (422 funil_invalido).
   */
  r.get('/dashboard', exigir('dashboard.ver'), async (req, res) => {
    const membro = membroDe(res);
    const q = validar(consultaDashboard, req.query);
    const inicio = new Date(q.inicio);
    const fim = new Date(q.fim);
    if (fim.getTime() <= inicio.getTime()) throw invalido('periodo_invalido', 'O fim do período precisa ser depois do início.');
    if (fim.getTime() - inicio.getTime() > PERIODO_MAXIMO_DIAS * DIA_MS) {
      throw invalido('periodo_longo', `O período pode ter no máximo ${PERIODO_MAXIMO_DIAS} dias.`);
    }
    let funilIds: string[] | undefined;
    if (!membro.acessoTotal) {
      const alcance = await carregarAlcance(deps, membro);
      if (!alcance.todosFunis) {
        // 422 (como funil inexistente), não 403: o front trata 403 como "sem acesso ao Dashboard".
        if (q.funilId && !funilNoAlcance(alcance, q.funilId)) throw invalido('funil_invalido', 'Funil inválido.');
        funilIds = alcance.funilIds;
      }
    }
    const dados = ok(
      await deps.supabase.rpc('dashboard', {
        p_conta_id: membro.contaId,
        p_inicio: inicio.toISOString(),
        p_fim: fim.toISOString(),
        p_funil_id: (q.funilId ?? null) as string,
        ...(funilIds ? { p_funil_ids: funilIds } : {}),
      }),
    );
    res.json(dados);
  });

  return r;
}

/** Remove objetos do bucket `negocios` (em lotes). */
export async function removerObjetos(deps: Deps, paths: readonly string[]): Promise<void> {
  for (let i = 0; i < paths.length; i += 1000) {
    const { error } = await deps.supabase.storage.from(BUCKET_NEGOCIOS).remove(paths.slice(i, i + 1000));
    if (error) throw error;
  }
}
