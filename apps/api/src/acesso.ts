import { pode, type Membro } from './auth.js';
import type { Deps } from './deps.js';
import { ok, talvez, type Linha } from './db/cliente.js';
import { naoEncontrado } from './erros.js';
import { emOrdem } from './paralelo.js';

/** Permissões efetivas de um usuário numa conexão: ter o número e o cargo ter a chave (ou acesso total). */
export interface PermissaoConexao {
  conexaoId: string;
  verTodas: boolean;
  iniciarConversa: boolean;
  transferir: boolean;
}

/** Membro com os números que atende (`usuario_conexoes`; vazio para acesso total, que vê tudo). */
export interface MembroComAcesso extends Pick<Membro, 'usuarioId' | 'acessoTotal' | 'permissoes'> {
  conexoes: ReadonlySet<string>;
}

type ConversaAcesso = Pick<Linha<'conversas'>, 'responsavel_id' | 'conexao_id' | 'situacao' | 'ultimo_responsavel_id'>;
/** Colunas que `podeVerConversa` lê (para os selects parciais). */
export const COLUNAS_ACESSO_CONVERSA = 'responsavel_id, conexao_id, situacao, ultimo_responsavel_id';
type Cargo = Pick<Membro, 'acessoTotal' | 'permissoes'>;

/** Algum "ver" que dá acesso a conversas (Mensagens, Funil ou Leads). */
function veConversas(membro: Cargo): boolean {
  return pode(membro, 'mensagens.ver') || pode(membro, 'funil.ver') || pode(membro, 'leads.ver');
}

/**
 * Mesma regra de `pode_ver_conversa` e da policy de conversas: acesso total; ou algum "ver" e
 * [responsável é o usuário, ou (finalizada/arquivada sem responsável e ele é o último responsável), ou o número é
 * dele e (aberta/em espera sem responsável, ou `conversas.ver_todas`)]. Finalizada/arquivada sem responsável não é
 * fila: não aparece para os outros atendentes do número.
 */
export function podeVerConversa(membro: MembroComAcesso, conversa: ConversaAcesso): boolean {
  if (membro.acessoTotal) return true;
  if (!veConversas(membro)) return false;
  if (conversa.responsavel_id === membro.usuarioId) return true;
  const encerrada = conversa.situacao === 'finalizada' || conversa.situacao === 'arquivada';
  if (conversa.responsavel_id === null && encerrada && conversa.ultimo_responsavel_id === membro.usuarioId) return true;
  if (!membro.conexoes.has(conversa.conexao_id)) return false;
  if (pode(membro, 'conversas.ver_todas')) return true;
  return conversa.responsavel_id === null && !encerrada;
}

/** Acesso total, ou o número e `conversas.iniciar`. */
export function podeIniciar(membro: MembroComAcesso, conexaoId: string): boolean {
  if (membro.acessoTotal) return true;
  return pode(membro, 'conversas.iniciar') && membro.conexoes.has(conexaoId);
}

/** Acesso total, ou responsável atual, ou o número da conversa e `conversas.transferir`. */
export function podeTransferir(membro: MembroComAcesso, conversa: ConversaAcesso): boolean {
  if (membro.acessoTotal) return true;
  if (conversa.responsavel_id === membro.usuarioId) return true;
  return pode(membro, 'conversas.transferir') && membro.conexoes.has(conversa.conexao_id);
}

/**
 * Pode ser responsável por conversas do número (destino de transferência, mesma regra do rodízio e do nó
 * definir responsável): acesso total, ou o número e `mensagens.ver`.
 */
export function podeAtender(membro: MembroComAcesso, conexaoId: string): boolean {
  if (membro.acessoTotal) return true;
  return pode(membro, 'mensagens.ver') && membro.conexoes.has(conexaoId);
}

/** Carrega os números do membro. Acesso total não precisa (vê todos). */
export async function carregarAcesso(deps: Deps, membro: Membro): Promise<MembroComAcesso> {
  const base = { usuarioId: membro.usuarioId, acessoTotal: membro.acessoTotal, permissoes: membro.permissoes };
  if (membro.acessoTotal) return { ...base, conexoes: new Set() };
  const linhas = ok(
    await deps.supabase
      .from('usuario_conexoes')
      .select('conexao_id')
      .eq('conta_id', membro.contaId)
      .eq('usuario_id', membro.usuarioId),
  );
  return { ...base, conexoes: new Set(linhas.map((l) => l.conexao_id)) };
}

/** Permissões efetivas do membro em cada número que atende (acesso total: todos os números da conta, com tudo). */
export async function permissoesDoMembro(deps: Deps, membro: Membro): Promise<PermissaoConexao[]> {
  if (membro.acessoTotal) {
    const conexoes = ok(
      await deps.supabase.from('conexoes').select('id').eq('conta_id', membro.contaId).order('criado_em'),
    );
    return conexoes.map((c) => ({ conexaoId: c.id, verTodas: true, iniciarConversa: true, transferir: true }));
  }
  const linhas = ok(
    await deps.supabase
      .from('usuario_conexoes')
      .select('conexao_id, conexao:conexoes!inner(criado_em)')
      .eq('conta_id', membro.contaId)
      .eq('usuario_id', membro.usuarioId),
  );
  linhas.sort((a, b) => a.conexao.criado_em.localeCompare(b.conexao.criado_em));
  return linhas.map((l) => ({
    conexaoId: l.conexao_id,
    verTodas: pode(membro, 'conversas.ver_todas'),
    iniciarConversa: pode(membro, 'conversas.iniciar'),
    transferir: pode(membro, 'conversas.transferir'),
  }));
}

/**
 * Carrega a conversa da conta do membro; 404 se não existe ou não é visível para ele. Sem acesso total, os números
 * do membro (`carregarAcesso`) saem junto com a conversa: uma ida ao Supabase em vez de duas.
 */
export async function conversaVisivel(deps: Deps, membro: Membro, conversaId: string): Promise<Linha<'conversas'>> {
  const consulta = deps.supabase
    .from('conversas')
    .select('*')
    .eq('id', conversaId)
    .eq('conta_id', membro.contaId)
    .maybeSingle()
    .then((r) => talvez(r));
  const precisaAcesso = !membro.acessoTotal && veConversas(membro);
  const [conversa, acesso] = await emOrdem(consulta, precisaAcesso ? carregarAcesso(deps, membro) : Promise.resolve(null));
  if (!conversa) throw naoEncontrado('Conversa não encontrada.');
  if (membro.acessoTotal) return conversa;
  if (acesso && podeVerConversa(acesso, conversa)) return conversa;
  throw naoEncontrado('Conversa não encontrada.');
}

/** Lead visível = acesso total, ou ao menos uma conversa do lead visível. 404 caso contrário. */
export async function leadVisivel(deps: Deps, membro: Membro, leadId: string): Promise<Linha<'leads'>> {
  const lead = talvez(
    await deps.supabase.from('leads').select('*').eq('id', leadId).eq('conta_id', membro.contaId).maybeSingle(),
  );
  if (!lead) throw naoEncontrado('Lead não encontrado.');
  if (membro.acessoTotal) return lead;
  if (veConversas(membro)) {
    const conversas = ok(
      await deps.supabase
        .from('conversas')
        .select(COLUNAS_ACESSO_CONVERSA)
        .eq('lead_id', lead.id)
        .eq('conta_id', membro.contaId),
    );
    const acesso = await carregarAcesso(deps, membro);
    if (conversas.some((c) => podeVerConversa(acesso, c))) return lead;
  }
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
      .order('ultima_mensagem_em', { ascending: false, nullsFirst: false })
      .order('criado_em', { ascending: false }),
  );
  if (membro.acessoTotal) return conversas;
  const acesso = await carregarAcesso(deps, membro);
  return conversas.filter((c) => podeVerConversa(acesso, c));
}
