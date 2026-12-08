/** Erro de aplicação que vira `{ erro: { codigo, mensagem } }` com o status HTTP. */
export class ErroApi extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    mensagem: string,
    opcoes?: { cause?: unknown },
  ) {
    super(mensagem, opcoes);
    this.name = 'ErroApi';
  }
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
  etapa_com_leads: 'A etapa tem leads. Informe para qual etapa movê-los (moverPara).',
};

const POR_CODIGO: Record<string, { status: number; codigo: string; mensagem: string }> = {
  P0002: { status: 404, codigo: 'nao_encontrado', mensagem: 'Não encontrado.' },
  '22023': { status: 422, codigo: 'parametro_invalido', mensagem: 'Parâmetro inválido.' },
  '22P02': { status: 422, codigo: 'parametro_invalido', mensagem: 'Parâmetro inválido.' },
  '23514': { status: 409, codigo: 'regra_violada', mensagem: 'A operação viola uma regra do funil.' },
  '23503': { status: 409, codigo: 'em_uso', mensagem: 'O registro está em uso por outros dados.' },
  '23505': { status: 409, codigo: 'duplicado', mensagem: 'Já existe um registro com esses dados.' },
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
