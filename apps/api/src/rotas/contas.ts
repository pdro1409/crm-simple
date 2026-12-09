import { Router } from 'express';
import { z } from 'zod';
import { permissoesDoMembro } from '../acesso.js';
import { nomeNaAssinatura, perfilAssinatura } from '../assinatura.js';
import { exigirAdmin, exigirMembro, membroDe } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok, talvez } from '../db/cliente.js';
import { conflito, ErroApi, invalido, naoEncontrado } from '../erros.js';
import { descreverErro } from '../log.js';
import { CHAVES } from '../permissoes.js';
import { esquemaUuid, idDe, texto, validar } from '../validacao.js';

/** Mesma resposta para "já tem cadastro" e "já é de outra conta", para não revelar quem usa o sistema. */
const naoConvidavel = () => conflito('convite_recusado', 'Não foi possível convidar este e-mail.');

const corpoPerfil = z.object({
  /** null ou vazio: a assinatura usa o nome do membro. */
  nomeAssinatura: z
    .string()
    .trim()
    .max(60)
    .refine((v) => !/[*\r\n]/.test(v), 'não pode ter asterisco nem quebra de linha')
    .nullable(),
});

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

  r.get('/eu', exigirMembro, (_req, res) => {
    const m = membroDe(res);
    res.json({
      usuarioId: m.usuarioId,
      contaId: m.contaId,
      nome: m.nome,
      cargo: { id: m.cargoId, nome: m.cargoNome, acessoTotal: m.acessoTotal },
      permissoes: CHAVES.filter((c) => m.permissoes.has(c)),
    });
  });

  /**
   * Permissões do usuário por número que atende, calculadas do cargo. Acesso total: todos os números da conta,
   * com tudo liberado.
   */
  r.get('/eu/permissoes', exigirMembro, async (_req, res) => {
    res.json(await permissoesDoMembro(deps, membroDe(res)));
  });

  /** Perfil do usuário: nome, assinatura e o padrão de assinatura da conta. */
  r.get('/eu/perfil', exigirMembro, async (_req, res) => {
    const m = membroDe(res);
    const p = await perfilAssinatura(deps, m.contaId, m.usuarioId);
    res.json({
      usuarioId: m.usuarioId,
      contaId: m.contaId,
      cargo: { id: m.cargoId, nome: m.cargoNome, acessoTotal: m.acessoTotal },
      nome: p.nome,
      nomeAssinatura: p.nomeAssinatura,
      assinatura: nomeNaAssinatura(p),
      assinaturaPadrao: p.assinaturaPadrao,
    });
  });

  r.patch('/eu/perfil', exigirMembro, async (req, res) => {
    const m = membroDe(res);
    const { nomeAssinatura } = validar(corpoPerfil, req.body);
    ok(
      await deps.supabase
        .from('membros')
        .update({ nome_assinatura: nomeAssinatura || null })
        .eq('conta_id', m.contaId)
        .eq('usuario_id', m.usuarioId),
    );
    const p = await perfilAssinatura(deps, m.contaId, m.usuarioId);
    res.json({
      usuarioId: m.usuarioId,
      contaId: m.contaId,
      cargo: { id: m.cargoId, nome: m.cargoNome, acessoTotal: m.acessoTotal },
      nome: p.nome,
      nomeAssinatura: p.nomeAssinatura,
      assinatura: nomeNaAssinatura(p),
      assinaturaPadrao: p.assinaturaPadrao,
    });
  });

  /** Configurações da conta (admin). Hoje: assinatura padrão dos envios. */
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

/** Escapa curingas do ILIKE para comparar o texto inteiro sem diferenciar maiúsculas. */
export function escaparLike(v: string): string {
  return v.replace(/[\\%_]/g, (c) => `\\${c}`);
}
