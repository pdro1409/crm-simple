import type { NextFunction, Request, Response } from 'express';
import { carregarAlcance, type Alcance } from './alcance.js';
import type { Deps } from './deps.js';
import { talvez, type Supabase } from './db/cliente.js';
import { ErroApi, proibido } from './erros.js';
import { antecipar } from './paralelo.js';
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
      /** Alcance de `GET /api/eu`, lido junto com o membro (ver `autenticar`). */
      alcance?: Promise<Alcance>;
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
 * Confere o JWT do Supabase sem ida à rede. `getClaims` verifica a assinatura com a chave pública do projeto
 * (`/auth/v1/.well-known/jwks.json`, guardada em memória pelo cliente por 10 min) quando o token é assimétrico, como
 * em produção (ES256). Token HS256 (chave legada) cai no servidor de Auth, como antes.
 * Só vale sessão de usuário: `sub` presente, `role` authenticated e `exp` no futuro. Token anon e service_role não
 * passam como usuário.
 * Consequência de não perguntar ao Auth: usuário apagado ou com a sessão encerrada (sair, troca de senha) continua
 * válido até o token expirar (`jwt_expiry`, 1 h). Quem saiu da conta é barrado mesmo assim: `carregarMembro` não acha
 * o membro e as rotas respondem 403.
 */
export async function usuarioDoToken(supabase: Supabase, token: string): Promise<Usuario | null> {
  let claims: Record<string, unknown>;
  try {
    const { data, error } = await supabase.auth.getClaims(token);
    if (error || !data) return null;
    claims = data.claims;
  } catch {
    // `alg` desconhecido no cabeçalho ou chave que não casa com o algoritmo: token inválido, não erro do servidor.
    return null;
  }
  const { sub, role, exp, email } = claims;
  if (typeof sub !== 'string' || sub === '') return null;
  if (role !== 'authenticated') return null;
  // getClaims já recusa token vencido; conferido de novo aqui para a regra não depender da biblioteca.
  if (typeof exp !== 'number' || exp <= Math.floor(Date.now() / 1000)) return null;
  return { id: sub, email: typeof email === 'string' ? email : '' };
}

/**
 * Valida o Bearer JWT do Supabase (localmente, ver `usuarioDoToken`) e carrega o membro com o cargo (null se o
 * usuário ainda não tem conta). Sem cache: troca de cargo ou de chaves vale na próxima requisição.
 * `GET /api/eu` precisa do alcance, que só depende do usuário: sai junto com o membro, numa ida só.
 */
export function autenticar(deps: Deps) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const cab = req.header('authorization') ?? '';
    const m = /^Bearer\s+(.+)$/i.exec(cab);
    if (!m) throw naoAutenticado();
    const usuario = await usuarioDoToken(deps.supabase, m[1]!.trim());
    if (!usuario) throw naoAutenticado();

    res.locals.usuario = usuario;
    if (req.method === 'GET' && req.path === '/eu') {
      res.locals.alcance = antecipar(carregarAlcance(deps, { usuarioId: usuario.id }));
    }
    res.locals.membro = await carregarMembro(deps, usuario.id);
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
