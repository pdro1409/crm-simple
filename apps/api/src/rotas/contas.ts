import { Router } from 'express';
import { z } from 'zod';
import { exigirAdmin, exigirMembro, membroDe, usuarioDe } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok } from '../db/cliente.js';
import { conflito, ErroApi } from '../erros.js';
import { descreverErro } from '../log.js';
import { texto, validar } from '../validacao.js';

/** Mesma resposta para "já tem cadastro" e "já é de outra conta", para não revelar quem usa o sistema. */
const naoConvidavel = () => conflito('convite_recusado', 'Não foi possível convidar este e-mail.');

const corpoConta = z.object({ nomeConta: texto(120), nome: texto(120) });
const corpoConvite = z.object({
  email: z.email().transform((e) => e.trim().toLowerCase()),
  nome: texto(120),
  papel: z.enum(['admin', 'atendente']),
});

export function rotasContas(deps: Deps): Router {
  const r = Router();

  r.post('/contas', async (req, res) => {
    const usuario = usuarioDe(res);
    if (res.locals.membro) throw conflito('ja_tem_conta', 'Este usuário já pertence a uma conta.');
    const corpo = validar(corpoConta, req.body);
    const contaId = ok(
      await deps.supabase.rpc('criar_conta', {
        p_usuario_id: usuario.id,
        p_email: usuario.email,
        p_nome_conta: corpo.nomeConta,
        p_nome: corpo.nome,
      }),
      { '23505': 'Este usuário já pertence a uma conta.' },
    );
    res.status(201).json({ contaId, usuarioId: usuario.id, papel: 'admin', nome: corpo.nome });
  });

  r.get('/eu', exigirMembro, (_req, res) => {
    const m = membroDe(res);
    res.json({ usuarioId: m.usuarioId, contaId: m.contaId, papel: m.papel, nome: m.nome });
  });

  r.post('/convites', exigirAdmin, async (req, res) => {
    const membro = membroDe(res);
    const corpo = validar(corpoConvite, req.body);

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
      papel: corpo.papel,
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

    res.status(201).json({ usuarioId, email: corpo.email, nome: corpo.nome, papel: corpo.papel });
  });

  return r;
}

/** Escapa curingas do ILIKE para comparar o texto inteiro sem diferenciar maiúsculas. */
export function escaparLike(v: string): string {
  return v.replace(/[\\%_]/g, (c) => `\\${c}`);
}
