import { invalido } from './erros.js';

/**
 * Catálogo de permissões (docs/plano-cargos.md, "Catálogo v1"). Precisa ser igual ao check
 * `cargo_permissoes_chave_valida` do banco e ao catálogo do web (apps/web/src/lib/permissoes.ts).
 * Permissão nova entra com a feature, numa migration que troca o check.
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
] as const;

export type Chave = (typeof CHAVES)[number];

export interface GrupoPermissoes {
  nome: string;
  /** Pré-requisito das outras chaves do grupo. Configurações não tem: cada chave é a própria seção. */
  ver: Chave | null;
  chaves: readonly Chave[];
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
];

const CONJUNTO: ReadonlySet<string> = new Set(CHAVES);

export function ehChave(v: string): v is Chave {
  return CONJUNTO.has(v);
}

/**
 * Confere um conjunto de chaves para salvar num cargo: toda chave existe no catálogo e toda ação vem com o
 * `ver` do seu grupo. Devolve as chaves sem repetição, na ordem do catálogo. Erro: 422 `chave_invalida`
 * ou `chave_sem_ver`.
 */
export function validarChaves(chaves: readonly string[]): Chave[] {
  const desconhecidas = chaves.filter((c) => !ehChave(c));
  if (desconhecidas.length > 0) {
    throw invalido('chave_invalida', `Permissão desconhecida: ${[...new Set(desconhecidas)].join(', ')}.`);
  }
  const escolhidas = new Set(chaves);
  for (const g of GRUPOS) {
    if (!g.ver || escolhidas.has(g.ver)) continue;
    const semVer = g.chaves.filter((c) => c !== g.ver && escolhidas.has(c));
    if (semVer.length > 0) {
      throw invalido('chave_sem_ver', `Para dar ações de ${g.nome}, o cargo precisa poder ver ${g.nome}.`);
    }
  }
  return CHAVES.filter((c) => escolhidas.has(c));
}
