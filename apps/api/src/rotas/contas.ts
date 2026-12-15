import { Router, type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { permissoesDoMembro } from '../acesso.js';
import { carregarAlcance } from '../alcance.js';
import { nomeNaAssinatura, perfilAssinatura } from '../assinatura.js';
import { exigirAdmin, exigirMembro, membroDe, usuarioDe, type Membro } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok, talvez } from '../db/cliente.js';
import { conflito, ErroApi, invalido, naoEncontrado } from '../erros.js';
import { descreverErro } from '../log.js';
import {
  caminhoFotoMembro,
  LIMITE_UPLOAD_FOTO,
  MIMES_FOTO_UPLOAD,
  recortarFotoMembro,
  versaoArquivo,
} from '../imagem.js';
import { mimeAceito } from '../midia.js';
import { CHAVES } from '../permissoes.js';
import { esquemaUuid, idDe, texto, validar } from '../validacao.js';

/** Mesma resposta para "já tem cadastro" e "já é de outra conta", para não revelar quem usa o sistema. */
const naoConvidavel = () => conflito('convite_recusado', 'Não foi possível convidar este e-mail.');

export const BUCKET_AVATARES = 'avatares';
const MIME_WEBP = 'image/webp';

const corpoPerfil = z
  .object({
    /** Nome do membro (aparece na equipe, nas bolhas e na assinatura quando `nomeAssinatura` está vazio). */
    nome: texto(120).optional(),
    /** null ou vazio: a assinatura usa o nome do membro. */
    nomeAssinatura: z
      .string()
      .trim()
      .max(60)
      .refine((v) => !/[*\r\n]/.test(v), 'não pode ter asterisco nem quebra de linha')
      .nullable()
      .optional(),
  })
  .refine((c) => c.nome !== undefined || c.nomeAssinatura !== undefined, { message: 'Informe nome ou nomeAssinatura.' });

/** Recorte da foto em pixels da imagem orientada (como o navegador mostra), em JSON no campo `recorte`. */
const esquemaRecorte = z.object({
  x: z.number().min(0),
  y: z.number().min(0),
  largura: z.number().positive(),
  altura: z.number().positive(),
});
const corpoFoto = z.object({
  recorte: z.string().max(500).transform((v, ctx) => {
    try {
      return JSON.parse(v) as unknown;
    } catch {
      ctx.addIssue({ code: 'custom', message: 'recorte inválido' });
      return z.NEVER;
    }
  }).pipe(esquemaRecorte),
});

const uploadFoto = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITE_UPLOAD_FOTO, files: 1 } });

/** Multipart da foto com 413 próprio (5 MB). */
function receberFoto(req: Request, res: Response, next: NextFunction) {
  uploadFoto.single('arquivo')(req, res, (err?: unknown) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      next(new ErroApi(413, 'arquivo_grande', 'A imagem passa do limite de 5 MB.'));
      return;
    }
    next(err);
  });
}

const corpoConta = z.object({ assinaturaPadrao: z.boolean() });

const corpoConvite = z.object({
  email: z.email().transform((e) => e.trim().toLowerCase()),
  nome: texto(120),
  cargoId: esquemaUuid,
});

const corpoMembro = z.object({ cargoId: esquemaUuid });

/** Cargo como aparece nas respostas de membros. */
export interface CargoResumo {
  id: string;
  nome: string;
  acessoTotal: boolean;
}

/** Cargo da conta; 422 `cargo_invalido` se não existe nela. */
async function cargoDaConta(deps: Deps, contaId: string, cargoId: string): Promise<CargoResumo> {
  const c = talvez(
    await deps.supabase.from('cargos').select('id, nome, acesso_total').eq('id', cargoId).eq('conta_id', contaId).maybeSingle(),
  );
  if (!c) throw invalido('cargo_invalido', 'Cargo não encontrado nesta conta.');
  return { id: c.id, nome: c.nome, acessoTotal: c.acesso_total };
}

export function rotasContas(deps: Deps): Router {
  const r = Router();

  /**
   * O membro, o cargo, as chaves e o alcance. `alcance.funilIds`: os funis do seletor, do quadro e dos filtros
   * (null = todos os funis da conta). O front aplica `alcance.leads` na tela de Leads e nos cards do Funil.
   */
  r.get('/eu', exigirMembro, async (_req, res) => {
    const m = membroDe(res);
    // Já sai em `autenticar`, junto com o membro.
    const alcance = await (res.locals.alcance ?? carregarAlcance(deps, m));
    res.json({
      usuarioId: m.usuarioId,
      contaId: m.contaId,
      nome: m.nome,
      cargo: { id: m.cargoId, nome: m.cargoNome, acessoTotal: m.acessoTotal },
      permissoes: CHAVES.filter((c) => m.permissoes.has(c)),
      alcance: { leads: alcance.leads, funilIds: alcance.todosFunis ? null : alcance.funilIds },
    });
  });

  /**
   * Permissões do usuário por número que atende, calculadas do cargo. Acesso total: todos os números da conta,
   * com tudo liberado.
   */
  r.get('/eu/permissoes', exigirMembro, async (_req, res) => {
    res.json(await permissoesDoMembro(deps, membroDe(res)));
  });

  /** Perfil do usuário: nome, foto, assinatura e a regra de assinatura da conta. */
  r.get('/eu/perfil', exigirMembro, async (_req, res) => {
    res.json(await respostaPerfil(deps, membroDe(res)));
  });

  /** Nome e/ou nome da assinatura do próprio membro. */
  r.patch('/eu/perfil', exigirMembro, async (req, res) => {
    const m = membroDe(res);
    const corpo = validar(corpoPerfil, req.body);
    const mudancas: { nome?: string; nome_assinatura?: string | null } = {};
    if (corpo.nome !== undefined) mudancas.nome = corpo.nome;
    if (corpo.nomeAssinatura !== undefined) mudancas.nome_assinatura = corpo.nomeAssinatura || null;
    ok(await deps.supabase.from('membros').update(mudancas).eq('conta_id', m.contaId).eq('usuario_id', m.usuarioId));
    res.json(await respostaPerfil(deps, m));
  });

  /**
   * Foto do próprio membro: multipart `arquivo` (PNG, JPG ou WebP até 5 MB) e `recorte` (JSON com x, y, largura e
   * altura em pixels da imagem orientada). Corta, gera WebP 256×256 e grava em
   * `avatares/{conta}/avatares/{usuario}-{versao}.webp`; a foto anterior sai do bucket.
   */
  r.post('/eu/foto', exigirMembro, receberFoto, async (req, res) => {
    const m = membroDe(res);
    const arquivo = req.file;
    if (!arquivo || arquivo.size === 0) throw invalido('arquivo_ausente', 'Envie uma imagem.');
    if (!MIMES_FOTO_UPLOAD.has(mimeAceito(arquivo.mimetype))) {
      throw invalido('formato_invalido', 'Formato não aceito. Use PNG, JPG ou WebP.');
    }
    const { recorte } = validar(corpoFoto, req.body);
    const foto = await recortarFotoMembro(arquivo.buffer, recorte);
    const caminho = caminhoFotoMembro(m.contaId, m.usuarioId, versaoArquivo(foto));
    const { error } = await deps.supabase.storage
      .from(BUCKET_AVATARES)
      .upload(caminho, foto, { contentType: MIME_WEBP, upsert: true });
    if (error) throw new Error(`Falha no upload da foto: ${error.message}`);
    const anterior = await trocarFoto(deps, m, caminho);
    if (anterior && anterior !== caminho) await removerFoto(deps, anterior);
    res.json(await respostaPerfil(deps, m));
  });

  /** Remove a foto do próprio membro (volta às iniciais). */
  r.delete('/eu/foto', exigirMembro, async (_req, res) => {
    const m = membroDe(res);
    const anterior = await trocarFoto(deps, m, null);
    if (anterior) await removerFoto(deps, anterior);
    res.json(await respostaPerfil(deps, m));
  });

  /**
   * Cancela a troca de e-mail pendente do próprio usuário (pedida pelo front com `auth.updateUser({ email })`):
   * o link enviado ao endereço novo deixa de valer. 204 mesmo sem troca pendente.
   * Atenção: o Auth não tem rota para isso, e `cancelar_troca_email` mexe direto no esquema interno do GoTrue
   * (`auth.users.email_change*` e `auth.one_time_tokens`). Atualização do Supabase Auth pode mudar essas colunas:
   * confira o teste da rota (perfil-conversas.test.ts) depois de subir a versão do Auth.
   */
  r.delete('/eu/email-pendente', exigirMembro, async (_req, res) => {
    const u = usuarioDe(res);
    ok(await deps.supabase.rpc('cancelar_troca_email', { p_usuario_id: u.id }));
    res.status(204).end();
  });

  /**
   * Configurações da conta, só para o cargo com acesso total (conferido aqui, no servidor). Hoje: a regra de
   * assinatura (ligada, toda mensagem digitada por um atendente sai assinada).
   */
  r.patch('/conta', exigirAdmin, async (req, res) => {
    const m = membroDe(res);
    const { assinaturaPadrao } = validar(corpoConta, req.body);
    const conta = ok(
      await deps.supabase
        .from('contas')
        .update({ assinatura_padrao: assinaturaPadrao })
        .eq('id', m.contaId)
        .select('id, nome, assinatura_padrao')
        .single(),
    );
    res.json({ id: conta.id, nome: conta.nome, assinaturaPadrao: conta.assinatura_padrao });
  });

  r.post('/convites', exigirAdmin, async (req, res) => {
    const membro = membroDe(res);
    const corpo = validar(corpoConvite, req.body);
    const cargo = await cargoDaConta(deps, membro.contaId, corpo.cargoId);

    const existente = ok(
      await deps.supabase.from('membros').select('conta_id').ilike('email', escaparLike(corpo.email)).limit(1),
    );
    if (existente.length > 0) {
      if (existente[0]!.conta_id === membro.contaId) {
        throw conflito('email_ja_membro', 'Este e-mail já é membro desta conta.');
      }
      throw naoConvidavel();
    }

    const convite = await deps.supabase.auth.admin.inviteUserByEmail(corpo.email, {
      redirectTo: `${deps.config.webOrigin}/definir-senha`,
    });
    if (convite.error || !convite.data.user) {
      const status = convite.error?.status;
      if (status === 422 || convite.error?.code === 'email_exists') {
        throw naoConvidavel();
      }
      deps.log.error('convite falhou', descreverErro(convite.error));
      throw new ErroApi(502, 'convite_falhou', 'Não foi possível enviar o convite.');
    }
    const usuarioId = convite.data.user.id;

    const ins = await deps.supabase.from('membros').insert({
      conta_id: membro.contaId,
      usuario_id: usuarioId,
      cargo_id: cargo.id,
      nome: corpo.nome,
      email: corpo.email,
    });
    if (ins.error) {
      if (ins.error.code === '23505') {
        // Corrida: virou membro de outra conta entre a checagem e o insert. O usuário não é nosso.
        throw naoConvidavel();
      }
      await deps.supabase.auth.admin.deleteUser(usuarioId);
      ok(ins);
    }

    const conexoes = ok(await deps.supabase.from('conexoes').select('id').eq('conta_id', membro.contaId));
    if (conexoes.length > 0) {
      ok(
        await deps.supabase.from('usuario_conexoes').upsert(
          conexoes.map((c) => ({ conta_id: membro.contaId, usuario_id: usuarioId, conexao_id: c.id })),
          { onConflict: 'usuario_id,conexao_id', ignoreDuplicates: true },
        ),
      );
    }

    res.status(201).json({ usuarioId, email: corpo.email, nome: corpo.nome, cargo });
  });

  r.get('/membros', exigirAdmin, async (_req, res) => {
    const membro = membroDe(res);
    const linhas = ok(
      await deps.supabase
        .from('membros')
        .select('usuario_id, nome, email, criado_em, cargo:cargos!membros_cargo_fk(id, nome, acesso_total)')
        .eq('conta_id', membro.contaId)
        .order('criado_em'),
    );
    const usuarios = await Promise.all(
      linhas.map(async (l) => {
        const u = await deps.supabase.auth.admin.getUserById(l.usuario_id);
        if (u.error) {
          deps.log.error('falha ao ler usuário do Auth', descreverErro(u.error));
          throw new ErroApi(502, 'auth_indisponivel', 'Não foi possível carregar os usuários.');
        }
        return u.data.user;
      }),
    );
    res.json(
      linhas.map((l, i) => ({
        usuarioId: l.usuario_id,
        nome: l.nome,
        email: l.email,
        cargo: { id: l.cargo.id, nome: l.cargo.nome, acessoTotal: l.cargo.acesso_total },
        status: usuarios[i]?.last_sign_in_at ? 'ativo' : 'pendente',
        criadoEm: l.criado_em,
      })),
    );
  });

  /** Troca o cargo de um membro. O banco recusa tirar o último Administrador da conta (409). */
  r.patch('/membros/:usuarioId', exigirAdmin, async (req, res) => {
    const membro = membroDe(res);
    const usuarioId = idDe(req, 'usuarioId');
    const { cargoId } = validar(corpoMembro, req.body);
    const cargo = await cargoDaConta(deps, membro.contaId, cargoId);
    const linhas = ok(
      await deps.supabase
        .from('membros')
        .update({ cargo_id: cargo.id })
        .eq('conta_id', membro.contaId)
        .eq('usuario_id', usuarioId)
        .select('usuario_id'),
    );
    if (linhas.length === 0) throw naoEncontrado('Usuário não encontrado.');
    res.json({ usuarioId, cargo });
  });

  r.post('/convites/:usuarioId/reenviar', exigirAdmin, async (req, res) => {
    const membro = membroDe(res);
    const usuarioId = idDe(req, 'usuarioId');
    const alvo = talvez(
      await deps.supabase
        .from('membros')
        .select('email')
        .eq('conta_id', membro.contaId)
        .eq('usuario_id', usuarioId)
        .maybeSingle(),
    );
    if (!alvo) throw naoEncontrado('Usuário não encontrado.');

    const falhou = () => new ErroApi(502, 'convite_falhou', 'Não foi possível reenviar o convite.');
    const u = await deps.supabase.auth.admin.getUserById(usuarioId);
    if (u.error || !u.data.user) {
      deps.log.error('reenvio de convite: falha ao ler usuário', descreverErro(u.error));
      throw falhou();
    }
    if (u.data.user.last_sign_in_at) throw conflito('convite_ja_aceito', 'Este usuário já entrou no sistema.');

    const email = u.data.user.email ?? alvo.email;
    const convite = await deps.supabase.auth.admin.inviteUserByEmail(email, {
      redirectTo: `${deps.config.webOrigin}/definir-senha`,
    });
    if (convite.error) {
      deps.log.error('reenvio de convite falhou', descreverErro(convite.error));
      throw falhou();
    }
    res.json({ usuarioId, email, status: 'pendente' });
  });

  return r;
}

/** Formato de `GET /api/eu/perfil` (também devolvido pelas rotas que mudam o perfil). */
async function respostaPerfil(deps: Deps, m: Membro) {
  const [p, fotoPath] = await Promise.all([perfilAssinatura(deps, m.contaId, m.usuarioId), fotoDoMembro(deps, m)]);
  return {
    usuarioId: m.usuarioId,
    contaId: m.contaId,
    cargo: { id: m.cargoId, nome: m.cargoNome, acessoTotal: m.acessoTotal },
    nome: p.nome,
    nomeAssinatura: p.nomeAssinatura,
    assinatura: nomeNaAssinatura(p),
    assinaturaPadrao: p.assinaturaPadrao,
    fotoPath,
  };
}

/**
 * `membros.foto_path`, em consulta própria: fora do caminho do envio (que usa `perfilAssinatura`). Se a API subir
 * antes da migration que cria a coluna (42703), o perfil sai sem foto em vez de falhar.
 */
async function fotoDoMembro(deps: Deps, m: Membro): Promise<string | null> {
  const r = await deps.supabase
    .from('membros')
    .select('foto_path')
    .eq('conta_id', m.contaId)
    .eq('usuario_id', m.usuarioId)
    .maybeSingle();
  if (r.error?.code === '42703') return null;
  return talvez(r)?.foto_path ?? null;
}

/** Grava a foto nova (ou null) e devolve a anterior. */
async function trocarFoto(deps: Deps, m: Membro, caminho: string | null): Promise<string | null> {
  const atual = talvez(
    await deps.supabase
      .from('membros')
      .select('foto_path')
      .eq('conta_id', m.contaId)
      .eq('usuario_id', m.usuarioId)
      .maybeSingle(),
  );
  if (!atual) throw naoEncontrado('Membro não encontrado.');
  ok(await deps.supabase.from('membros').update({ foto_path: caminho }).eq('conta_id', m.contaId).eq('usuario_id', m.usuarioId));
  return atual.foto_path;
}

/** Remove um arquivo de foto; falha só vira aviso (o arquivo órfão não aparece em lugar nenhum). */
async function removerFoto(deps: Deps, caminho: string): Promise<void> {
  const { error } = await deps.supabase.storage.from(BUCKET_AVATARES).remove([caminho]);
  if (error) deps.log.warn('falha ao remover a foto anterior do membro', descreverErro(error));
}

/** Escapa curingas do ILIKE para comparar o texto inteiro sem diferenciar maiúsculas. */
export function escaparLike(v: string): string {
  return v.replace(/[\\%_]/g, (c) => `\\${c}`);
}
