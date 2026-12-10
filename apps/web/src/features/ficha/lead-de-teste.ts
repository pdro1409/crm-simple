import type { LeadDetalhe } from '../mensagens/hooks-lead'

/** Lead completo para testes, com a ficha vazia. */
export function leadDeTeste(extra: Partial<LeadDetalhe> = {}): LeadDetalhe {
  return {
    id: 'l1',
    nome: 'Ana Souza',
    telefone: '5511987654321',
    funil_id: 'f1',
    etapa_id: 'e1',
    foto_path: null,
    criado_em: '2026-03-05T13:00:00Z',
    email: null,
    aniversario_dia: null,
    aniversario_mes: null,
    aniversario_ano: null,
    documento_mascarado: null,
    empresa: null,
    cep: null,
    logradouro: null,
    numero: null,
    complemento: null,
    bairro: null,
    cidade: null,
    uf: null,
    responsavel_id: null,
    lead_tags: [],
    ...extra,
  }
}
