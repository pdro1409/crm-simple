import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './tipos.js';
import { erroDoBanco } from '../erros.js';

export type Supabase = SupabaseClient<Database>;
type Tabelas = Database['public']['Tables'];
/**
 * Linha como `select('*')` devolve: sem os campos calculados do PostgREST (ex.: `leads.aniversario_md`), que os
 * tipos gerados põem em `Row` mas só vêm quando pedidos pelo nome.
 */
export type Linha<T extends keyof Tabelas> = Tabelas[T] extends { ComputedFields: infer C extends string }
  ? Omit<Tabelas[T]['Row'], C>
  : Tabelas[T]['Row'];
export type Enum<T extends keyof Database['public']['Enums']> = Database['public']['Enums'][T];

export function criarSupabaseAdmin(url: string, serviceRoleKey: string): Supabase {
  return createClient<Database>(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

interface RespostaDb {
  data: unknown;
  error: { code?: string; message?: string } | null;
}

/** Desembrulha uma resposta do supabase-js; erro vira ErroApi. Para `.single()`, rpc, listas. */
export function ok<R extends RespostaDb>(r: R, mensagens?: Record<string, string>): NonNullable<R['data']> {
  if (r.error) throw erroDoBanco(r.error, mensagens);
  return r.data as NonNullable<R['data']>;
}

/** Como `ok`, para `.maybeSingle()`: o dado pode não existir. */
export function talvez<R extends RespostaDb>(r: R, mensagens?: Record<string, string>): R['data'] | null {
  if (r.error) throw erroDoBanco(r.error, mensagens);
  return r.data;
}

export type Atualizacao<T extends keyof Database['public']['Tables']> = Database['public']['Tables'][T]['Update'];
