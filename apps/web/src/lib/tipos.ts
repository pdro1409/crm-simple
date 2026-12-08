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

export type Papel = E['papel_membro']
export type EtapaTipo = E['etapa_tipo']
export type ConexaoStatus = E['conexao_status']
export type MensagemTipo = E['mensagem_tipo']
export type MensagemStatus = E['mensagem_status']
export type MovimentoMotivo = E['movimento_motivo']

export const CORES_TAG = ['cinza', 'vermelho', 'laranja', 'amarelo', 'verde', 'azul', 'roxo', 'rosa'] as const
export type CorTag = (typeof CORES_TAG)[number]
