import type { Conexao, ConexaoStatus } from '@/lib/tipos'
import type { PermissaoConexao } from '../permissoes/perfis'

/**
 * Uma linha do seletor de número no cabeçalho do chat.
 * - `abrir`: o lead já tem conversa visível por este número;
 * - `iniciar`: sem conversa, o usuário pode iniciar e o número está conectado;
 * - `indisponivel`: sem conversa, o usuário poderia iniciar, mas o número não está conectado (`motivo`).
 */
export type OpcaoNumero = {
  conexaoId: string
  nome: string
  numero: string | null
  status: ConexaoStatus
  acao: 'abrir' | 'iniciar' | 'indisponivel'
  conversaId?: string
  motivo?: string
}

export const MOTIVO_STATUS: Record<Exclude<ConexaoStatus, 'conectado'>, string> = {
  desconectado: 'Número desconectado',
  aguardando_qr: 'Aguardando QR',
}

/**
 * Monta as opções na ordem das conexões. `conversasDoLead` já vem filtrado pela RLS (só as visíveis).
 * Número sem conversa só aparece se o usuário pode iniciar ali (admin ou `iniciarConversa`).
 */
export function montarOpcoesNumero({
  conexoes,
  conversasDoLead,
  permissoes,
  admin,
}: {
  conexoes: Pick<Conexao, 'id' | 'nome' | 'numero' | 'status'>[]
  conversasDoLead: { id: string; conexao_id: string }[]
  permissoes: Map<string, PermissaoConexao>
  admin: boolean
}): OpcaoNumero[] {
  const porConexao = new Map(conversasDoLead.map((c) => [c.conexao_id, c.id]))
  const opcoes: OpcaoNumero[] = []
  for (const c of conexoes) {
    const base = { conexaoId: c.id, nome: c.nome, numero: c.numero, status: c.status }
    const conversaId = porConexao.get(c.id)
    if (conversaId) {
      opcoes.push({ ...base, acao: 'abrir', conversaId })
      continue
    }
    const podeIniciar = admin || permissoes.get(c.id)?.iniciarConversa === true
    if (!podeIniciar) continue
    if (c.status === 'conectado') opcoes.push({ ...base, acao: 'iniciar' })
    else opcoes.push({ ...base, acao: 'indisponivel', motivo: MOTIVO_STATUS[c.status] })
  }
  return opcoes
}
