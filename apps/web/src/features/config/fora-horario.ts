/** Resposta automática fora do horário: texto, variáveis e prévia. Lógica pura. */

export const MENSAGEM_PADRAO =
  'Olá, {nome}! Nosso horário de atendimento já encerrou. Voltamos {proxima_abertura} e respondemos assim que possível.'
export const MAX_MENSAGEM = 1000

export type RespostaForaHorario = { ativo: boolean; mensagem: string; atualizadoEm: string | null }

/** Linha de `respostas_fora_horario` (sem linha = desligada, com o texto padrão). */
export type LinhaResposta = { ativo: boolean; mensagem: string; atualizado_em: string }

export function deLinha(linha: LinhaResposta | null): RespostaForaHorario {
  return linha
    ? { ativo: linha.ativo, mensagem: linha.mensagem, atualizadoEm: linha.atualizado_em }
    : { ativo: false, mensagem: MENSAGEM_PADRAO, atualizadoEm: null }
}

export const VARIAVEIS = [
  { chave: '{nome}', rotulo: 'Nome', exemplo: 'Maria', dica: 'primeiro nome do lead (sem nome: "tudo bem")' },
  {
    chave: '{proxima_abertura}',
    rotulo: 'Próxima abertura',
    exemplo: 'amanhã às 8h',
    dica: 'quando a empresa abre, como "amanhã às 8h" ou "segunda às 8h"',
  },
] as const

/** Texto da prévia, com os valores de exemplo (lead "Maria", abre amanhã às 8h). */
export function previaResposta(mensagem: string): string {
  return VARIAVEIS.reduce((t, v) => t.replaceAll(v.chave, v.exemplo), mensagem)
}

/** Insere a variável no lugar da seleção. Null se passaria do limite. */
export function inserirVariavel(
  texto: string,
  inicio: number,
  fim: number,
  variavel: string,
): { texto: string; cursor: number } | null {
  const a = Math.max(0, Math.min(inicio, texto.length))
  const b = Math.max(a, Math.min(fim, texto.length))
  const novo = texto.slice(0, a) + variavel + texto.slice(b)
  if (novo.length > MAX_MENSAGEM) return null
  return { texto: novo, cursor: a + variavel.length }
}

/** Erro do campo, ou null. */
export function validarMensagem(texto: string): string | null {
  if (!texto.trim()) return 'Escreva a mensagem.'
  if (texto.length > MAX_MENSAGEM) return `Use até ${MAX_MENSAGEM} caracteres.`
  return null
}
