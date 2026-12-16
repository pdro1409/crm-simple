import type { Database } from '@/lib/tipos-db'

/**
 * Formato do grafo igual ao da API (`apps/api/src/automacoes/grafo.ts`):
 *   { nos: [{ id, tipo, config, posicao }], arestas: [{ id, origem, saida, destino }] }
 * A config de cada nó só leva as chaves do esquema zod do tipo (a publicação remove o resto).
 */

export const TIPOS_NO = [
  'gatilho',
  'enviar_mensagem',
  'mover_etapa',
  'rodizio',
  'definir_responsavel',
  'finalizar_atendimento',
  'aplicar_tag',
  'remover_tag',
  'esperar_tempo',
  'esperar_resposta',
  'esperar_horario_comercial',
  'condicao',
  'menu',
] as const
export type TipoNo = (typeof TIPOS_NO)[number]

/** Saídas fixas. O nó `menu` tem também uma saída por opção: `opcao:<id da opção>`. */
export const SAIDAS = ['padrao', 'sim', 'nao', 'respondeu', 'nao_respondeu', 'nao_entendeu'] as const
export type SaidaFixa = (typeof SAIDAS)[number]
export type SaidaOpcao = `opcao:${string}`
export type Saida = SaidaFixa | SaidaOpcao

export const RE_ID_OPCAO = /^[A-Za-z0-9_-]{1,32}$/
const RE_SAIDA_OPCAO = /^opcao:[A-Za-z0-9_-]{1,32}$/

export function ehSaida(s: unknown): s is Saida {
  return typeof s === 'string' && ((SAIDAS as readonly string[]).includes(s) || RE_SAIDA_OPCAO.test(s))
}

export const saidaDaOpcao = (id: string): SaidaOpcao => `opcao:${id}`

export const SAIDAS_POR_TIPO: Readonly<Record<TipoNo, readonly SaidaFixa[]>> = {
  gatilho: ['padrao'],
  enviar_mensagem: ['padrao'],
  mover_etapa: ['padrao'],
  rodizio: ['padrao'],
  definir_responsavel: ['padrao'],
  finalizar_atendimento: ['padrao'],
  aplicar_tag: ['padrao'],
  remover_tag: ['padrao'],
  esperar_tempo: ['padrao'],
  esperar_resposta: ['respondeu', 'nao_respondeu'],
  esperar_horario_comercial: ['padrao'],
  condicao: ['sim', 'nao'],
  menu: ['nao_entendeu'],
}

export type OpcaoMenu = { id: string; texto: string }

/** Opções do menu lidas da config solta (só as de id válido). */
export function opcoesDoMenu(config: Config | null | undefined): OpcaoMenu[] {
  const l = Array.isArray(config?.opcoes) ? (config.opcoes as unknown[]) : []
  return l.flatMap((o) => {
    const x = o as Partial<OpcaoMenu> | null
    return x && typeof x.id === 'string' && RE_ID_OPCAO.test(x.id) ? [{ id: x.id, texto: typeof x.texto === 'string' ? x.texto : '' }] : []
  })
}

/** Saídas do nó: as fixas do tipo e, no menu, uma por opção (na ordem das opções) + "não entendeu". */
export function saidasDoNo(tipo: TipoNo, config?: Config | null): readonly Saida[] {
  if (tipo !== 'menu') return SAIDAS_POR_TIPO[tipo]
  return [...opcoesDoMenu(config).map((o) => saidaDaOpcao(o.id)), ...SAIDAS_POR_TIPO.menu]
}

export const TIPOS_GATILHO = ['lead_entrou_etapa', 'lead_novo', 'mensagem_recebida', 'tag_aplicada', 'manual'] as const
export type TipoGatilho = (typeof TIPOS_GATILHO)[number]

export const MOTIVOS_MOVIMENTO = ['entrada', 'reentrada_automatica', 'manual', 'automacao'] as const
export type MotivoMovimento = (typeof MOTIVOS_MOVIMENTO)[number]

export const REENTRADAS = ['apos_terminar', 'uma_vez', 'reiniciar'] as const
export type Reentrada = (typeof REENTRADAS)[number]

export const MAX_TEXTO = 4096
export const MAX_TEXTO_SEM_NOME = 200
export const MAX_RODIZIO = 50
export const MAX_PALAVRA_CHAVE = 100
export const MAX_OPCOES_MENU = 10
export const MAX_TEXTO_OPCAO = 100
export const ESPERA_MIN_MS = 60_000
export const ESPERA_MAX_MS = 30 * 24 * 60 * 60_000

export type Unidade = 'minutos' | 'horas' | 'dias'
export const MS_UNIDADE: Record<Unidade, number> = { minutos: 60_000, horas: 3_600_000, dias: 86_400_000 }

export type ConfigGatilho =
  | { tipo: 'lead_entrou_etapa'; etapaId?: string; motivos?: MotivoMovimento[] }
  | { tipo: 'lead_novo'; conexaoId?: string | null }
  | { tipo: 'mensagem_recebida'; conexaoId?: string | null; palavraChave?: string | null }
  | { tipo: 'tag_aplicada'; tagId?: string }
  | { tipo: 'manual' }

export type Midia = { path: string; mime: string; nome: string }

export type ConfigEnviarMensagem = {
  tipo: 'texto' | 'imagem' | 'documento'
  texto?: string | null
  midia?: Midia | null
  textoSemNome?: string | null
  soHorarioComercial: boolean
}

export type ConfigEspera = { quantidade: number; unidade: Unidade }

export type ConfigCondicao =
  | { teste: 'tem_tag'; tagId?: string }
  | { teste: 'esta_na_etapa'; etapaId?: string }
  | { teste: 'tem_responsavel' }
  | { teste: 'horario_comercial' }

export type ConfigPorTipo = {
  gatilho: ConfigGatilho
  enviar_mensagem: ConfigEnviarMensagem
  mover_etapa: { etapaId?: string }
  rodizio: { usuarioIds: string[]; soSemResponsavel: boolean }
  definir_responsavel: { usuarioId?: string; soSemResponsavel: boolean }
  finalizar_atendimento: Record<string, never>
  aplicar_tag: { tagId?: string }
  remover_tag: { tagId?: string }
  esperar_tempo: ConfigEspera
  esperar_resposta: ConfigEspera
  esperar_horario_comercial: Record<string, never>
  condicao: ConfigCondicao
  menu: ConfigMenu
}

export type ConfigMenu = {
  texto: string
  textoSemNome?: string | null
  opcoes: OpcaoMenu[]
  quantidade: number
  unidade: Unidade
  soHorarioComercial: boolean
}

/** Config solta, como vem do banco (o rascunho pode estar incompleto). */
export type Config = Record<string, unknown>

export type NoGrafo = { id: string; tipo: TipoNo; config: Config; posicao?: { x: number; y: number } }
export type ArestaGrafo = { id: string; origem: string; saida: Saida; destino: string }
export type Grafo = { nos: NoGrafo[]; arestas: ArestaGrafo[] }

export type OpcoesSaida = {
  etapaFinal?: boolean
  saiuEtapaGatilho?: boolean
  humanoRespondeu?: boolean
  tagId?: string | null
}

export type ErroGrafo = { noId?: string; mensagem: string }

type T = Database['public']['Tables']
export type AutomacaoLinha = T['automacoes']['Row']
export type GrupoAutomacao = T['automacao_grupos']['Row']
export type StatusAutomacao = Database['public']['Enums']['automacao_status']
export type RascunhoLinha = T['automacao_rascunhos']['Row']

/** Linha da lista (admin vê rascunho e versão; o atendente, só a automação). */
export type AutomacaoLista = AutomacaoLinha & {
  rascunho: Pick<RascunhoLinha, 'atualizado_em' | 'atualizado_por' | 'gatilho_tipo' | 'grafo'> | null
  versao: { numero: number; publicado_em: string } | null
}

/** Automação aberta no editor. */
export type AutomacaoEditor = AutomacaoLinha & {
  rascunho: RascunhoLinha | null
  versao: { numero: number; publicado_em: string } | null
}
