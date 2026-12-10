/**
 * Catálogo de permissões (docs/plano-cargos.md, "Catálogo v1"). Precisa ser igual ao da API
 * (apps/api/src/permissoes.ts): o teste `permissoes.test.ts` compara os dois.
 */
export const CHAVES = [
  'mensagens.ver',
  'mensagens.enviar',
  'conversas.ver_todas',
  'conversas.iniciar',
  'conversas.transferir',
  'funil.ver',
  'funil.mover',
  'negocios.editar',
  'negocios.excluir',
  'leads.ver',
  'leads.editar',
  'leads.excluir',
  'automacoes.ver',
  'automacoes.editar',
  'dashboard.ver',
  'conexoes.gerenciar',
  'funis.gerenciar',
  'tags.gerenciar',
  'produtos.gerenciar',
] as const

export type Chave = (typeof CHAVES)[number]

export type GrupoPermissoes = {
  nome: string
  /** Pré-requisito das outras chaves do grupo. Configurações não tem: cada chave é a própria seção. */
  ver: Chave | null
  chaves: readonly Chave[]
}

export const GRUPOS: readonly GrupoPermissoes[] = [
  {
    nome: 'Mensagens',
    ver: 'mensagens.ver',
    chaves: ['mensagens.ver', 'mensagens.enviar', 'conversas.ver_todas', 'conversas.iniciar', 'conversas.transferir'],
  },
  { nome: 'Funil', ver: 'funil.ver', chaves: ['funil.ver', 'funil.mover', 'negocios.editar', 'negocios.excluir'] },
  { nome: 'Leads', ver: 'leads.ver', chaves: ['leads.ver', 'leads.editar', 'leads.excluir'] },
  { nome: 'Automações', ver: 'automacoes.ver', chaves: ['automacoes.ver', 'automacoes.editar'] },
  { nome: 'Dashboard', ver: 'dashboard.ver', chaves: ['dashboard.ver'] },
  { nome: 'Configurações', ver: null, chaves: ['conexoes.gerenciar', 'funis.gerenciar', 'tags.gerenciar', 'produtos.gerenciar'] },
]

/** Rótulos curtos do editor de cargo. */
export const ROTULOS: Record<Chave, string> = {
  'mensagens.ver': 'Ver Mensagens',
  'mensagens.enviar': 'Responder',
  'conversas.ver_todas': 'Ver conversas de outros',
  'conversas.iniciar': 'Iniciar conversa',
  'conversas.transferir': 'Transferir conversas de outros',
  'funil.ver': 'Ver Funil',
  'funil.mover': 'Mover negócios',
  'negocios.editar': 'Criar e editar negócios',
  'negocios.excluir': 'Excluir negócios',
  'leads.ver': 'Ver Leads',
  'leads.editar': 'Editar lead e tags',
  'leads.excluir': 'Excluir lead',
  'automacoes.ver': 'Ver Automações',
  'automacoes.editar': 'Criar e editar fluxos',
  'dashboard.ver': 'Ver dashboard',
  'conexoes.gerenciar': 'Conexões',
  'funis.gerenciar': 'Funis',
  'tags.gerenciar': 'Tags',
  'produtos.gerenciar': 'Gerenciar produtos',
}

const CONJUNTO: ReadonlySet<string> = new Set(CHAVES)

export function ehChave(v: string): v is Chave {
  return CONJUNTO.has(v)
}

/** Quem tem as permissões: o cargo com acesso total libera tudo. */
export type ComPermissoes = { cargo: { acessoTotal: boolean }; permissoes: readonly Chave[] }

export function pode(eu: ComPermissoes | null | undefined, chave: Chave): boolean {
  if (!eu) return false
  return eu.cargo.acessoTotal || eu.permissoes.includes(chave)
}

/** Chaves na ordem do catálogo, sem repetição. */
export function emOrdem(chaves: Iterable<Chave>): Chave[] {
  const s = new Set(chaves)
  return CHAVES.filter((c) => s.has(c))
}

/**
 * Liga ou desliga uma chave respeitando o `ver` do grupo: desligar o `ver` tira as ações do grupo;
 * uma ação só liga se o `ver` estiver ligado.
 */
export function alternarChave(atuais: readonly Chave[], chave: Chave, ligada: boolean): Chave[] {
  const s = new Set(atuais)
  const grupo = GRUPOS.find((g) => g.chaves.includes(chave))
  if (!ligada) {
    s.delete(chave)
    if (grupo?.ver === chave) for (const c of grupo.chaves) s.delete(c)
  } else if (!grupo?.ver || grupo.ver === chave || s.has(grupo.ver)) {
    s.add(chave)
  }
  return emOrdem(s)
}
