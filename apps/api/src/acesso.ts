import type { Membro } from './auth.js';
import type { Deps } from './deps.js';
import { ok, talvez, type Linha } from './db/cliente.js';
import { naoEncontrado } from './erros.js';

/** Permissões de um usuário numa conexão (a existência da linha em `usuario_conexoes` é "ver conversas"). */
export interface PermissaoConexao {
  conexaoId: string;
  verTodas: boolean;
  iniciarConversa: boolean;
  transferir: boolean;
}

/** Membro com as linhas de `usuario_conexoes` carregadas (vazio para admin, que tem tudo). */
export interface MembroComAcesso extends Pick<Membro, 'papel' | 'usuarioId'> {
  conexoes: ReadonlyMap<string, PermissaoConexao>;
}

type ConversaAcesso = Pick<Linha<'conversas'>, 'responsavel_id' | 'conexao_id'>;

/**
 * Mesma regra de `pode_ver_conversa` da RLS: admin; ou responsável é o usuário; ou o usuário tem a
 * conexão e (a conversa está sem responsável ou ele tem `ver_todas`).
 */
export function podeVerConversa(membro: MembroComAcesso, conversa: ConversaAcesso): boolean {
  if (membro.papel === 'admin') return true;
  if (conversa.responsavel_id === membro.usuarioId) return true;
  const uc = membro.conexoes.get(conversa.conexao_id);
  if (!uc) return false;
  return conversa.responsavel_id === null || uc.verTodas;
}

/** Admin, ou `iniciar_conversa` na conexão. */
export function podeIniciar(membro: MembroComAcesso, conexaoId: string): boolean {
  if (membro.papel === 'admin') return true;
  return membro.conexoes.get(conexaoId)?.iniciarConversa === true;
}

/** Admin, ou responsável atual, ou `transferir` na conexão da conversa. */
export function podeTransferir(membro: MembroComAcesso, conversa: ConversaAcesso): boolean {
  if (membro.papel === 'admin') return true;
  if (conversa.responsavel_id === membro.usuarioId) return true;
  return membro.conexoes.get(conversa.conexao_id)?.transferir === true;
}

/** Carrega as permissões do membro por conexão. Admin não precisa (tem tudo). */
export async function carregarAcesso(deps: Deps, membro: Membro): Promise<MembroComAcesso> {
  if (membro.papel === 'admin') return { papel: membro.papel, usuarioId: membro.usuarioId, conexoes: new Map() };
  const linhas = ok(
    await deps.supabase
      .from('usuario_conexoes')
      .select('conexao_id, ver_todas, iniciar_conversa, transferir')
      .eq('conta_id', membro.contaId)
      .eq('usuario_id', membro.usuarioId),
  );
  return {
    papel: membro.papel,
    usuarioId: membro.usuarioId,
    conexoes: new Map(
      linhas.map((l) => [
        l.conexao_id,
        { conexaoId: l.conexao_id, verTodas: l.ver_todas, iniciarConversa: l.iniciar_conversa, transferir: l.transferir },
      ]),
    ),
  };
}

/** Permissões efetivas do membro em cada conexão da conta (admin: todas, com tudo liberado). */
export async function permissoesDoMembro(deps: Deps, membro: Membro): Promise<PermissaoConexao[]> {
  if (membro.papel === 'admin') {
    const conexoes = ok(
      await deps.supabase.from('conexoes').select('id').eq('conta_id', membro.contaId).order('criado_em'),
    );
    return conexoes.map((c) => ({ conexaoId: c.id, verTodas: true, iniciarConversa: true, transferir: true }));
  }
  return [...(await carregarAcesso(deps, membro)).conexoes.values()];
}

/** Carrega a conversa da conta do membro; 404 se não existe ou não é visível para ele. */
export async function conversaVisivel(deps: Deps, membro: Membro, conversaId: string): Promise<Linha<'conversas'>> {
  const conversa = talvez(
    await deps.supabase.from('conversas').select('*').eq('id', conversaId).eq('conta_id', membro.contaId).maybeSingle(),
  );
  if (!conversa) throw naoEncontrado('Conversa não encontrada.');
  if (membro.papel === 'admin' || conversa.responsavel_id === membro.usuarioId) return conversa;
  if (podeVerConversa(await carregarAcesso(deps, membro), conversa)) return conversa;
  throw naoEncontrado('Conversa não encontrada.');
}

/** Lead visível = admin, ou ao menos uma conversa do lead visível. 404 caso contrário. */
export async function leadVisivel(deps: Deps, membro: Membro, leadId: string): Promise<Linha<'leads'>> {
  const lead = talvez(
    await deps.supabase.from('leads').select('*').eq('id', leadId).eq('conta_id', membro.contaId).maybeSingle(),
  );
  if (!lead) throw naoEncontrado('Lead não encontrado.');
  if (membro.papel === 'admin') return lead;
  const conversas = ok(
    await deps.supabase
      .from('conversas')
      .select('responsavel_id, conexao_id')
      .eq('lead_id', lead.id)
      .eq('conta_id', membro.contaId),
  );
  const acesso = await carregarAcesso(deps, membro);
  if (conversas.some((c) => podeVerConversa(acesso, c))) return lead;
  throw naoEncontrado('Lead não encontrado.');
}

/** Conversas do lead visíveis ao membro, da mais recente para a mais antiga. */
export async function conversasVisiveisDoLead(deps: Deps, membro: Membro, leadId: string): Promise<Linha<'conversas'>[]> {
  const conversas = ok(
    await deps.supabase
      .from('conversas')
      .select('*')
      .eq('lead_id', leadId)
      .eq('conta_id', membro.contaId)
      .order('ultima_mensagem_em', { ascending: false, nullsFirst: false }),
  );
  if (membro.papel === 'admin') return conversas;
  const acesso = await carregarAcesso(deps, membro);
  return conversas.filter((c) => podeVerConversa(acesso, c));
}
