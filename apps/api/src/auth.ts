import type { NextFunction, Request, Response } from 'express';
import type { Deps } from './deps.js';
import { talvez } from './db/cliente.js';
import { ErroApi, proibido } from './erros.js';
import { CHAVES, ehChave, type Chave } from './permissoes.js';

export interface Usuario {
  id: string;
  email: string;
}

export interface Membro {
  usuarioId: string;
  contaId: string;
  nome: string;
  cargoId: string;
  cargoNome: string;
  /** Cargo de sistema (Administrador): passa em toda checagem, sem depender de `permissoes`. */
  acessoTotal: boolean;
  /** Chaves do cargo. Com acesso total, todas as do catálogo. */
  permissoes: ReadonlySet<Chave>;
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

const TODAS: ReadonlySet<Chave> = new Set(CHAVES);

/** Membro + cargo + chaves numa consulta. `contaId` restringe à conta (ex.: destino de uma transferência). */
export async function carregarMembro(deps: Deps, usuarioId: string, contaId?: string): Promise<Membro | null> {
  let q = deps.supabase
    .from('membros')
    .select('conta_id, usuario_id, nome, cargo:cargos!membros_cargo_fk(id, nome, acesso_total, cargo_permissoes(chave))')
    .eq('usuario_id', usuarioId);
  if (contaId) q = q.eq('conta_id', contaId);
  const linha = talvez(await q.maybeSingle());
  if (!linha) return null;
  const cargo = linha.cargo;
  return {
    usuarioId: linha.usuario_id,
    contaId: linha.conta_id,
    nome: linha.nome,
    cargoId: cargo.id,
    cargoNome: cargo.nome,
    acessoTotal: cargo.acesso_total,
    permissoes: cargo.acesso_total
      ? TODAS
      : new Set(cargo.cargo_permissoes.map((p) => p.chave).filter(ehChave)),
  };
}

/**
 * Valida o Bearer JWT do Supabase e carrega o membro com o cargo (null se o usuário ainda não tem conta).
 * Sem cache: troca de cargo ou de chaves vale na próxima requisição.
 */
export function autenticar(deps: Deps) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const cab = req.header('authorization') ?? '';
    const m = /^Bearer\s+(.+)$/i.exec(cab);
    if (!m) throw naoAutenticado();
    const { data, error } = await deps.supabase.auth.getUser(m[1]!.trim());
    if (error || !data.user) throw naoAutenticado();

    res.locals.usuario = { id: data.user.id, email: data.user.email ?? '' };
    res.locals.membro = await carregarMembro(deps, data.user.id);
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

/** O cargo do membro tem a chave (ou acesso total)? */
export function pode(membro: Pick<Membro, 'acessoTotal' | 'permissoes'>, chave: Chave): boolean {
  return membro.acessoTotal || membro.permissoes.has(chave);
}

export function exigirMembro(_req: Request, res: Response, next: NextFunction) {
  membroDe(res);
  next();
}

/** Exige ao menos uma das chaves (acesso total sempre passa). */
export function exigir(...chaves: [Chave, ...Chave[]]) {
  return (_req: Request, res: Response, next: NextFunction) => {
    const membro = membroDe(res);
    if (!chaves.some((c) => pode(membro, c))) throw proibido('Seu cargo não permite esta ação.');
    next();
  };
}

/** Só o Administrador (cargo com acesso total): gestão de cargos e usuários. */
export function exigirAdmin(_req: Request, res: Response, next: NextFunction) {
  if (!membroDe(res).acessoTotal) throw proibido('Apenas administradores podem fazer isso.');
  next();
}
