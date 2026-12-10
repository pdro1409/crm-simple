import {
  ArrowRightLeft,
  CalendarClock,
  Hourglass,
  MessageCircleReply,
  MessageSquareText,
  Repeat,
  Split,
  Tag,
  TagX,
  UserCheck,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import type { Config, ConfigGatilho, Reentrada, Saida, TipoGatilho, TipoNo } from './tipos'

export type GrupoPaleta = 'acoes' | 'controle'

export type ItemCatalogo = {
  tipo: TipoNo
  rotulo: string
  icone: LucideIcon
  grupo: GrupoPaleta | null
  /** Config inicial, só com as chaves do esquema (padrões da API já aplicados). */
  padrao: () => Config
}

export const CATALOGO: Readonly<Record<TipoNo, ItemCatalogo>> = {
  gatilho: { tipo: 'gatilho', rotulo: 'Gatilho', icone: Zap, grupo: null, padrao: () => ({ tipo: 'manual' }) },
  enviar_mensagem: {
    tipo: 'enviar_mensagem',
    rotulo: 'Enviar mensagem',
    icone: MessageSquareText,
    grupo: 'acoes',
    padrao: () => ({ tipo: 'texto', texto: '', soHorarioComercial: true }),
  },
  mover_etapa: { tipo: 'mover_etapa', rotulo: 'Mover negócio para etapa', icone: ArrowRightLeft, grupo: 'acoes', padrao: () => ({}) },
  rodizio: {
    tipo: 'rodizio',
    rotulo: 'Rodízio',
    icone: Repeat,
    grupo: 'acoes',
    padrao: () => ({ usuarioIds: [], soSemResponsavel: true }),
  },
  definir_responsavel: {
    tipo: 'definir_responsavel',
    rotulo: 'Definir responsável',
    icone: UserCheck,
    grupo: 'acoes',
    padrao: () => ({ soSemResponsavel: false }),
  },
  aplicar_tag: { tipo: 'aplicar_tag', rotulo: 'Aplicar tag', icone: Tag, grupo: 'acoes', padrao: () => ({}) },
  remover_tag: { tipo: 'remover_tag', rotulo: 'Remover tag', icone: TagX, grupo: 'acoes', padrao: () => ({}) },
  esperar_tempo: {
    tipo: 'esperar_tempo',
    rotulo: 'Esperar tempo',
    icone: Hourglass,
    grupo: 'controle',
    padrao: () => ({ quantidade: 1, unidade: 'dias' }),
  },
  esperar_resposta: {
    tipo: 'esperar_resposta',
    rotulo: 'Esperar resposta',
    icone: MessageCircleReply,
    grupo: 'controle',
    padrao: () => ({ quantidade: 1, unidade: 'horas' }),
  },
  esperar_horario_comercial: {
    tipo: 'esperar_horario_comercial',
    rotulo: 'Esperar horário comercial',
    icone: CalendarClock,
    grupo: 'controle',
    padrao: () => ({}),
  },
  condicao: { tipo: 'condicao', rotulo: 'Condição', icone: Split, grupo: 'controle', padrao: () => ({ teste: 'tem_tag' }) },
}

export const PALETA: { grupo: GrupoPaleta; titulo: string; tipos: TipoNo[] }[] = [
  {
    grupo: 'acoes',
    titulo: 'Ações',
    tipos: ['enviar_mensagem', 'mover_etapa', 'rodizio', 'definir_responsavel', 'aplicar_tag', 'remover_tag'],
  },
  { grupo: 'controle', titulo: 'Controle', tipos: ['esperar_tempo', 'esperar_resposta', 'esperar_horario_comercial', 'condicao'] },
]

export const ROTULO_SAIDA: Record<Saida, string> = {
  padrao: 'Próximo',
  sim: 'Sim',
  nao: 'Não',
  respondeu: 'Respondeu',
  nao_respondeu: 'Não respondeu',
}

export const GATILHOS: { tipo: TipoGatilho; rotulo: string; descricao: string }[] = [
  { tipo: 'lead_entrou_etapa', rotulo: 'Negócio entrou na etapa', descricao: 'Um negócio chega a uma etapa do funil.' },
  { tipo: 'lead_novo', rotulo: 'Lead novo', descricao: 'Alguém escreve pela primeira vez.' },
  { tipo: 'mensagem_recebida', rotulo: 'Mensagem recebida', descricao: 'O lead manda mensagem, com palavra-chave opcional.' },
  { tipo: 'tag_aplicada', rotulo: 'Tag aplicada', descricao: 'Uma tag é colocada no lead.' },
  { tipo: 'manual', rotulo: 'Disparo manual', descricao: 'O atendente dispara na conversa.' },
]

export const ROTULO_GATILHO: Record<TipoGatilho, string> = Object.fromEntries(
  GATILHOS.map((g) => [g.tipo, g.rotulo]),
) as Record<TipoGatilho, string>

export function configGatilhoPadrao(tipo: TipoGatilho): ConfigGatilho {
  return { tipo } as ConfigGatilho
}

export const REENTRADA_OPCOES: { valor: Reentrada; rotulo: string; descricao: string }[] = [
  {
    valor: 'apos_terminar',
    rotulo: 'Depois de terminar',
    descricao: 'Ignora o gatilho enquanto o lead está no fluxo; depois, pode entrar de novo.',
  },
  { valor: 'uma_vez', rotulo: 'Só uma vez', descricao: 'Quem já passou pelo fluxo nunca entra de novo.' },
  { valor: 'reiniciar', rotulo: 'Reiniciar', descricao: 'Cancela a execução em andamento e começa do início.' },
]

export const ROTULO_MOTIVO: Record<string, string> = {
  entrada: 'Entrada pelo WhatsApp',
  reentrada_automatica: 'Volta automática',
  manual: 'Movido à mão',
  automacao: 'Movido por automação',
}

export const ROTULO_TESTE: Record<string, string> = {
  tem_tag: 'Tem a tag',
  esta_na_etapa: 'Está na etapa',
  tem_responsavel: 'Tem responsável',
  horario_comercial: 'Horário comercial aberto',
}

export const ROTULO_UNIDADE = {
  minutos: ['minuto', 'minutos'],
  horas: ['hora', 'horas'],
  dias: ['dia', 'dias'],
} as const
