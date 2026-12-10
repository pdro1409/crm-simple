import { z } from 'zod';
import type { Membro } from './auth.js';
import type { Deps } from './deps.js';
import { ok } from './db/cliente.js';

/**
 * Alcance do cargo (migration 20261210080159_acesso_por_funil.sql). Igual aos checks `cargos_alcance_*` do banco e ao
 * web (apps/web/src/lib/alcance.ts).
 *   funis: 'todos' (padrão) ou 'proprios' (só os funis em que a pessoa está, em `funil_membros`).
 *   leads: 'todos' (padrão), 'funis' (lead com negócio num funil do alcance) ou 'meus' (atendente principal).
 * O alcance só estreita a regra de hoje: quem vê a conversa continua vendo o lead dela (ficha dentro da conversa).
 */
export const ALCANCES_FUNIS = ['todos', 'proprios'] as const;
export const ALCANCES_LEADS = ['todos', 'funis', 'meus'] as const;
export type AlcanceFunis = (typeof ALCANCES_FUNIS)[number];
export type AlcanceLeads = (typeof ALCANCES_LEADS)[number];

export const esquemaAlcanceFunis = z.enum(ALCANCES_FUNIS);
export const esquemaAlcanceLeads = z.enum(ALCANCES_LEADS);

export function alcanceFunis(v: string): AlcanceFunis {
  return (ALCANCES_FUNIS as readonly string[]).includes(v) ? (v as AlcanceFunis) : 'todos';
}

export function alcanceLeads(v: string): AlcanceLeads {
  return (ALCANCES_LEADS as readonly string[]).includes(v) ? (v as AlcanceLeads) : 'todos';
}

/** Alcance efetivo de um membro. `funilIds`: os funis da listagem (todos os da conta quando vê todos). */
export interface Alcance {
  leads: AlcanceLeads;
  todosFunis: boolean;
  funilIds: string[];
}

/** Lê `alcance_do_membro` (a mesma função que a RLS e o front usam). Sem cache: mudança vale na hora. */
export async function carregarAlcance(deps: Deps, membro: Pick<Membro, 'usuarioId'>): Promise<Alcance> {
  const [linha] = ok(await deps.supabase.rpc('alcance_do_membro', { p_usuario_id: membro.usuarioId }));
  if (!linha) return { leads: 'todos', todosFunis: false, funilIds: [] };
  return { leads: alcanceLeads(linha.leads), todosFunis: linha.todos_funis, funilIds: linha.funil_ids ?? [] };
}

/** O funil está no alcance (seletor, quadro, filtros e destino de mover)? */
export function funilNoAlcance(alcance: Alcance, funilId: string): boolean {
  return alcance.todosFunis || alcance.funilIds.includes(funilId);
}
