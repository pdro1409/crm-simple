/** Permissões extras de um usuário numa conexão (além de "ver conversas", que é ter a linha). */
export type FlagsAcesso = { verTodas: boolean; iniciarConversa: boolean; transferir: boolean }

/** Permissões do usuário logado numa conexão (`GET /api/eu/permissoes`). */
export type PermissaoConexao = FlagsAcesso & { conexaoId: string }

export type Perfil = 'atendente' | 'supervisor' | 'personalizado'

export const PERFIS: { valor: Perfil; rotulo: string; descricao: string }[] = [
  { valor: 'atendente', rotulo: 'Atendente', descricao: 'Vê e responde as conversas dele e as sem responsável.' },
  {
    valor: 'supervisor',
    rotulo: 'Supervisor',
    descricao: 'Vê todas as conversas do número, transfere e inicia conversas.',
  },
  { valor: 'personalizado', rotulo: 'Personalizado', descricao: 'Escolha cada permissão.' },
]

export const FLAGS: { chave: keyof FlagsAcesso; rotulo: string }[] = [
  { chave: 'verTodas', rotulo: 'Ver todas as conversas' },
  { chave: 'iniciarConversa', rotulo: 'Iniciar conversa' },
  { chave: 'transferir', rotulo: 'Transferir' },
]

const ATENDENTE: FlagsAcesso = { verTodas: false, iniciarConversa: false, transferir: false }
const SUPERVISOR: FlagsAcesso = { verTodas: true, iniciarConversa: true, transferir: true }

/** Flags de um perfil. Personalizado mantém as flags atuais. */
export function flagsDoPerfil(perfil: Perfil, atuais: FlagsAcesso = ATENDENTE): FlagsAcesso {
  if (perfil === 'atendente') return { ...ATENDENTE }
  if (perfil === 'supervisor') return { ...SUPERVISOR }
  return { verTodas: atuais.verTodas, iniciarConversa: atuais.iniciarConversa, transferir: atuais.transferir }
}

/** Perfil que corresponde às flags: tudo desligado = Atendente, tudo ligado = Supervisor, o resto = Personalizado. */
export function perfilDasFlags(f: FlagsAcesso): Perfil {
  if (!f.verTodas && !f.iniciarConversa && !f.transferir) return 'atendente'
  if (f.verTodas && f.iniciarConversa && f.transferir) return 'supervisor'
  return 'personalizado'
}

/**
 * Botões do responsável, pela mesma regra da API: assumir = conversa sem responsável que o usuário vê
 * (admin ou com o número); transferir = admin, responsável atual ou `transferir` no número.
 */
export function acoesResponsavel(
  eu: { papel: string; usuarioId: string },
  conversa: { responsavel_id: string | null },
  permissao: PermissaoConexao | undefined,
): { podeAssumir: boolean; podeTransferir: boolean } {
  const admin = eu.papel === 'admin'
  return {
    podeAssumir: !conversa.responsavel_id && (admin || Boolean(permissao)),
    podeTransferir: admin || conversa.responsavel_id === eu.usuarioId || permissao?.transferir === true,
  }
}
