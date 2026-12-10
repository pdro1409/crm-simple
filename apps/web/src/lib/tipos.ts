import type { Database } from './tipos-db'

type T = Database['public']['Tables']
type E = Database['public']['Enums']

export type Conexao = T['conexoes']['Row']
export type Funil = T['funis']['Row']
export type Etapa = T['etapas']['Row']
export type Lead = T['leads']['Row']
export type Conversa = T['conversas']['Row']
export type Mensagem = T['mensagens']['Row']
export type LeadMovimento = T['lead_movimentos']['Row']
export type Tag = T['tags']['Row']
export type Membro = T['membros']['Row']
export type MensagemReacao = T['mensagem_reacoes']['Row']
export type MensagemAgendada = T['mensagens_agendadas']['Row']
export type LeadTelefone = T['lead_telefones']['Row']
export type LeadAnotacao = T['lead_anotacoes']['Row']
export type Negocio = T['negocios']['Row']
export type NegocioArquivo = T['negocio_arquivos']['Row']
export type LeadTotais = Database['public']['Views']['lead_totais']['Row']
export type FunilGrupo = T['funil_grupos']['Row']

export type EtapaTipo = E['etapa_tipo']
export type ConexaoStatus = E['conexao_status']
export type MensagemTipo = E['mensagem_tipo']
export type MensagemStatus = E['mensagem_status']
export type MovimentoMotivo = E['movimento_motivo']
export type AgendadaStatus = E['agendada_status']
export type LeadEventoTipo = E['lead_evento_tipo']

export const CORES_TAG = ['cinza', 'vermelho', 'laranja', 'amarelo', 'verde', 'azul', 'roxo', 'rosa'] as const
export type CorTag = (typeof CORES_TAG)[number]
