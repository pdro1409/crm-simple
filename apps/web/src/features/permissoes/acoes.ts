import { pode, type ComPermissoes } from '@/lib/permissoes'
import type { PermissaoConexao } from './hooks'
import { trocaAtendente, type SituacaoConversa } from '../atendimento/situacao'

/**
 * Botões do responsável, pela mesma regra da API: assumir = conversa sem responsável que o usuário vê
 * (acesso total ou com o número); transferir = `mensagens.ver` e (acesso total, responsável atual ou
 * `transferir` no número, que já vem calculado do cargo). Conversa finalizada ou arquivada não troca de
 * atendente (a API responde 409): nenhum dos dois.
 */
export function acoesResponsavel(
  eu: ComPermissoes & { usuarioId: string },
  conversa: { responsavel_id: string | null; situacao?: SituacaoConversa },
  permissao: PermissaoConexao | undefined,
): { podeAssumir: boolean; podeTransferir: boolean } {
  if (!trocaAtendente(conversa.situacao)) return { podeAssumir: false, podeTransferir: false }
  const total = eu.cargo.acessoTotal
  return {
    podeAssumir: !conversa.responsavel_id && (total || Boolean(permissao)),
    podeTransferir:
      pode(eu, 'mensagens.ver') &&
      (total || conversa.responsavel_id === eu.usuarioId || permissao?.transferir === true),
  }
}

/** Cargo como o front lê da tabela `cargos` (RLS: a própria conta). */
export type CargoResumo = { acessoTotal: boolean; chaves: readonly string[] }

/** Quem pode receber uma conversa transferida: acesso total, ou com o número e `mensagens.ver`. */
export function podeReceberConversa(cargo: CargoResumo | undefined, temNumero: boolean): boolean {
  if (!cargo) return false
  return cargo.acessoTotal || (temNumero && cargo.chaves.includes('mensagens.ver'))
}
