/** Erro de aplicação que vira `{ erro: { codigo, mensagem } }` com o status HTTP. */
export class ErroApi extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    mensagem: string,
    opcoes?: { cause?: unknown; extra?: Record<string, unknown> },
  ) {
    super(mensagem, opcoes);
    this.name = 'ErroApi';
    this.extra = opcoes?.extra;
  }
  /** Campos extras no corpo da resposta, ao lado de `erro` (ex.: `erros` do grafo). */
  readonly extra?: Record<string, unknown>;
}

export const naoEncontrado = (mensagem = 'Não encontrado.') => new ErroApi(404, 'nao_encontrado', mensagem);
export const proibido = (mensagem = 'Sem permissão para esta ação.') => new ErroApi(403, 'proibido', mensagem);
export const conflito = (codigo: string, mensagem: string) => new ErroApi(409, codigo, mensagem);
export const invalido = (codigo: string, mensagem: string) => new ErroApi(422, codigo, mensagem);

interface ErroPostgrest {
  code?: string;
  message?: string;
}

const MENSAGENS: Record<string, string> = {
  lead_inexistente: 'Lead não encontrado.',
  conversa_inexistente: 'Conversa não encontrada.',
  conexao_inexistente: 'Conexão não encontrada.',
  etapa_inexistente: 'Etapa não encontrada.',
  etapa_invalida: 'Etapa inválida.',
  ordem_invalida: 'A ordem precisa conter exatamente as etapas do funil.',
  funil_sem_etapas: 'O funil precisa ter ao menos uma etapa.',
  entrada_precisa_ser_normal: 'A primeira etapa do funil precisa ser do tipo normal.',
  funil_inexistente: 'Funil não encontrado.',
  mensagem_inexistente: 'Mensagem não encontrada.',
  mensagem_invalida: 'Mensagem inválida.',
  caminho_invalido: 'Caminho de mídia inválido.',
  etapa_com_leads: 'A etapa tem negócios. Escolha para qual etapa movê-los.',
  negocio_inexistente: 'Negócio não encontrado.',
  periodo_invalido: 'Período inválido.',
  periodo_longo: 'O período pode ter no máximo 366 dias.',
  funil_invalido: 'Funil inválido.',
  automacao_inexistente: 'Automação não encontrada.',
  execucao_inexistente: 'Execução não encontrada.',
  automacao_ativa: 'Pause a automação antes de excluí-la.',
  automacao_inativa: 'A automação não está ativa.',
  automacao_nao_publicada: 'A automação ainda não foi publicada.',
  execucao_ativa: 'Esta automação já está rodando para este lead.',
  gatilho_nao_manual: 'Esta automação não tem gatilho manual.',
  conversa_invalida: 'A conversa não é deste lead.',
  faixas_invalidas: 'Faixas de horário inválidas.',
  faixas_sobrepostas: 'Há faixas de horário sobrepostas no mesmo dia.',
  grafo_invalido: 'O fluxo é inválido.',
  versao_imutavel: 'Uma versão publicada não pode ser alterada.',
  citacao_invalida: 'A mensagem citada não pode ser respondida.',
  telefone_inexistente: 'Telefone não encontrado.',
  anotacao_inexistente: 'Anotação não encontrada.',
  limite_telefones: 'O lead já tem 10 telefones extras.',
  sem_permissao: 'Sem permissão para esta ação.',
  dados_invalidos: 'Dados inválidos.',
  cargo_inexistente: 'Cargo não encontrado.',
  cargo_sistema: 'O cargo Administrador não pode ser alterado nem excluído.',
  chave_invalida: 'Permissão desconhecida.',
  cargo_com_membros: 'O cargo tem usuários. Escolha para qual cargo movê-los.',
  substituto_invalido: 'O cargo substituto precisa ser outro cargo desta conta.',
  lead_conversas_mudaram: 'O lead recebeu uma conversa nova. Confira e tente de novo.',
  conta_sem_administrador: 'A conta precisa de ao menos um usuário no cargo Administrador.',
  rascunho_alterado: 'Este fluxo foi alterado por outra pessoa depois que você o abriu.',
  sem_itens: 'O negócio não tem produtos para somar.',
  produto_em_uso: 'O produto está em negócios. Arquive-o em vez de excluir.',
  nome_repetido: 'Já existe um registro com esse nome.',
  valor_grande: 'O valor passa do limite de R$ 999.999.999.999,99.',
  situacao_invalida: 'A conversa não está numa situação que permita isso.',
  desfazer_expirado: 'Não dá mais para desfazer: o prazo passou.',
  prazo_invalido: 'Escolha um prazo no futuro, até 1 ano à frente.',
  conversa_arquivada: 'Conversa arquivada. Desarquive para enviar mensagens.',
  limite_excedido: 'Envie no máximo 1000 conversas por vez.',
};

const POR_CODIGO: Record<string, { status: number; codigo: string; mensagem: string }> = {
  '42501': { status: 403, codigo: 'proibido', mensagem: 'Sem permissão para esta ação.' },
  P0002: { status: 404, codigo: 'nao_encontrado', mensagem: 'Não encontrado.' },
  '22023': { status: 422, codigo: 'parametro_invalido', mensagem: 'Parâmetro inválido.' },
  '22P02': { status: 422, codigo: 'parametro_invalido', mensagem: 'Parâmetro inválido.' },
  '55000': { status: 409, codigo: 'estado_invalido', mensagem: 'A operação não é possível no estado atual.' },
  '23514': { status: 409, codigo: 'regra_violada', mensagem: 'A operação viola uma regra do funil.' },
  '23503': { status: 409, codigo: 'em_uso', mensagem: 'O registro está em uso por outros dados.' },
  '23505': { status: 409, codigo: 'duplicado', mensagem: 'Já existe um registro com esses dados.' },
  // numeric fora do tipo (ex.: soma dos itens além de numeric(14,2)).
  '22003': { status: 422, codigo: 'valor_grande', mensagem: 'O valor passa do limite de R$ 999.999.999.999,99.' },
};

/** Converte erro do PostgREST/RPC em ErroApi. Desconhecido vira 500. O original fica em `cause`, para o log. */
export function erroDoBanco(e: ErroPostgrest, mensagens: Record<string, string> = {}): ErroApi {
  const cause = { code: e.code, message: e.message };
  const base = (e.code && POR_CODIGO[e.code]) || null;
  if (!base) {
    return new ErroApi(500, 'erro_interno', 'Erro interno.', { cause });
  }
  const chave = (e.message ?? '').trim();
  const mensagem = mensagens[e.code ?? ''] ?? MENSAGENS[chave] ?? base.mensagem;
  const codigo = MENSAGENS[chave] ? chave : base.codigo;
  return new ErroApi(base.status, codigo, mensagem, { cause });
}
