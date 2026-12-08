import type { Membro } from './auth.js';
import type { Deps } from './deps.js';
import { ok, talvez, type Linha } from './db/cliente.js';
import { naoEncontrado } from './erros.js';

/**
 * Mesma regra de `pode_ver_conversa` da RLS: admin; ou responsável é o usuário;
 * ou sem responsável e o usuário tem acesso à conexão.
 */
export function podeVerConversa(
  membro: Pick<Membro, 'papel' | 'usuarioId'>,
  conversa: Pick<Linha<'conversas'>, 'responsavel_id'>,
  temAcessoConexao: boolean,
): boolean {
  if (membro.papel === 'admin') return true;
  if (conversa.responsavel_id === membro.usuarioId) return true;
  return conversa.responsavel_id === null && temAcessoConexao;
}

async function conexoesDoUsuario(deps: Deps, membro: Membro): Promise<Set<string>> {
  const linhas = ok(
    await deps.supabase
      .from('usuario_conexoes')
      .select('conexao_id')
      .eq('conta_id', membro.contaId)
      .eq('usuario_id', membro.usuarioId),
  );
  return new Set(linhas.map((l) => l.conexao_id));
}

/** Carrega a conversa da conta do membro; 404 se não existe ou não é visível para ele. */
export async function conversaVisivel(deps: Deps, membro: Membro, conversaId: string): Promise<Linha<'conversas'>> {
  const conversa = talvez(
    await deps.supabase.from('conversas').select('*').eq('id', conversaId).eq('conta_id', membro.contaId).maybeSingle(),
  );
  if (!conversa) throw naoEncontrado('Conversa não encontrada.');
  if (membro.papel !== 'admin' && conversa.responsavel_id === null) {
    const acesso = await conexoesDoUsuario(deps, membro);
    if (podeVerConversa(membro, conversa, acesso.has(conversa.conexao_id))) return conversa;
    throw naoEncontrado('Conversa não encontrada.');
  }
  if (!podeVerConversa(membro, conversa, false)) throw naoEncontrado('Conversa não encontrada.');
  return conversa;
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
  const acesso = await conexoesDoUsuario(deps, membro);
  if (conversas.some((c) => podeVerConversa(membro, c, acesso.has(c.conexao_id)))) return lead;
  throw naoEncontrado('Lead não encontrado.');
}
