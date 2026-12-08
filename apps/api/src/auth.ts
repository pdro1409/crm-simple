import type { NextFunction, Request, Response } from 'express';
import type { Deps } from './deps.js';
import { talvez, type Enum } from './db/cliente.js';
import { ErroApi, proibido } from './erros.js';

export interface Usuario {
  id: string;
  email: string;
}

export interface Membro {
  usuarioId: string;
  contaId: string;
  papel: Enum<'papel_membro'>;
  nome: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Locals {
      usuario?: Usuario;
      membro?: Membro | null;
    }
  }
}

const naoAutenticado = () => new ErroApi(401, 'nao_autenticado', 'Sessão inválida ou expirada.');

/** Valida o Bearer JWT do Supabase e carrega o membro (null se o usuário ainda não tem conta). */
export function autenticar(deps: Deps) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const cab = req.header('authorization') ?? '';
    const m = /^Bearer\s+(.+)$/i.exec(cab);
    if (!m) throw naoAutenticado();
    const { data, error } = await deps.supabase.auth.getUser(m[1]!.trim());
    if (error || !data.user) throw naoAutenticado();

    const linha = talvez(
      await deps.supabase
        .from('membros')
        .select('conta_id, usuario_id, papel, nome')
        .eq('usuario_id', data.user.id)
        .maybeSingle(),
    );
    res.locals.usuario = { id: data.user.id, email: data.user.email ?? '' };
    res.locals.membro = linha
      ? { usuarioId: linha.usuario_id, contaId: linha.conta_id, papel: linha.papel, nome: linha.nome }
      : null;
    next();
  };
}

export function usuarioDe(res: Response): Usuario {
  if (!res.locals.usuario) throw naoAutenticado();
  return res.locals.usuario;
}

export function membroDe(res: Response): Membro {
  const m = res.locals.membro;
  if (!m) throw proibido('Usuário não pertence a nenhuma conta.');
  return m;
}

export function exigirMembro(_req: Request, res: Response, next: NextFunction) {
  membroDe(res);
  next();
}

export function exigirAdmin(_req: Request, res: Response, next: NextFunction) {
  if (membroDe(res).papel !== 'admin') throw proibido('Apenas administradores podem fazer isso.');
  next();
}
