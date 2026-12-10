import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { chaveAlcance, funisNoAlcance } from '@/lib/alcance'
import { api } from '@/lib/api'
import { supabase } from '@/lib/supabase'
import { useAlcance } from '../auth/sessao'
import { paraNumero } from './formato'
import type { Periodo } from './periodo'

export type QtdValor = { quantidade: number; valor: number }

export type Atendente = {
  usuarioId: string
  nome: string
  mensagensEnviadas: number
  conversasAtendidas: number
  ganhos: QtdValor
  primeiraRespostaMediana: number | null
}

export type DiaDashboard = { dia: string; recebidas: number; enviadas: number; atendimentos: number }

export type EtapaAgora = { etapaId: string; nome: string; posicao: number; quantidade: number; valor: number }

export type Dashboard = {
  numeros: {
    leadsNovos: number
    atendimentos: number
    ganhos: QtdValor
    perdidos: number
    ticketMedio: number | null
    conversao: number | null
    emAberto: QtdValor
  }
  atendentes: Atendente[]
  primeiraResposta: { mediana: number | null; respostas: number; esperas: number }
  porDia: DiaDashboard[]
  funilAgora: { funilId: string; etapas: EtapaAgora[] } | null
}

type Bruto = Record<string, unknown>

const obj = (v: unknown): Bruto => (typeof v === 'object' && v !== null ? (v as Bruto) : {})
const lista = (v: unknown): Bruto[] => (Array.isArray(v) ? v.map(obj) : [])
const num = (v: unknown): number => paraNumero(v) ?? 0
const qtdValor = (v: unknown): QtdValor => ({ quantidade: num(obj(v).quantidade), valor: num(obj(v).valor) })

/** Resposta da API → tipos do front. Números do Postgres (`numeric`, `bigint`) podem vir como string. */
export function normalizarDashboard(resposta: unknown): Dashboard {
  const r = obj(resposta)
  const n = obj(r.numeros)
  const pr = obj(r.primeira_resposta)
  const fa = r.funil_agora ? obj(r.funil_agora) : null
  return {
    numeros: {
      leadsNovos: num(n.leads_novos),
      atendimentos: num(n.atendimentos),
      ganhos: qtdValor(n.ganhos),
      perdidos: num(n.perdidos),
      ticketMedio: paraNumero(n.ticket_medio),
      conversao: paraNumero(n.conversao),
      emAberto: qtdValor(n.em_aberto),
    },
    atendentes: lista(r.atendentes).map((a) => ({
      usuarioId: String(a.usuario_id ?? ''),
      nome: String(a.nome ?? ''),
      mensagensEnviadas: num(a.mensagens_enviadas),
      conversasAtendidas: num(a.conversas_atendidas),
      ganhos: qtdValor(a.ganhos),
      primeiraRespostaMediana: paraNumero(a.primeira_resposta_mediana_segundos),
    })),
    primeiraResposta: { mediana: paraNumero(pr.mediana_segundos), respostas: num(pr.respostas), esperas: num(pr.esperas) },
    porDia: lista(r.por_dia).map((d) => ({
      dia: String(d.dia ?? ''),
      recebidas: num(d.recebidas),
      enviadas: num(d.enviadas),
      atendimentos: num(d.atendimentos),
    })),
    funilAgora:
      fa && fa.funil_id
        ? {
            funilId: String(fa.funil_id),
            etapas: lista(fa.etapas).map((e) => ({
              etapaId: String(e.etapa_id ?? ''),
              nome: String(e.nome ?? ''),
              posicao: num(e.posicao),
              quantidade: num(e.quantidade),
              valor: num(e.valor),
            })),
          }
        : null,
  }
}

/** Nada aconteceu no período e não há negócio aberto: a tela mostra o estado vazio no lugar dos blocos. */
export function semDados(d: Dashboard): boolean {
  const n = d.numeros
  const periodoVazio =
    n.leadsNovos === 0 &&
    n.atendimentos === 0 &&
    n.ganhos.quantidade === 0 &&
    n.perdidos === 0 &&
    d.primeiraResposta.esperas === 0 &&
    d.porDia.every((x) => x.recebidas === 0 && x.enviadas === 0)
  return periodoVazio && n.emAberto.quantidade === 0
}

export function caminhoDashboard(periodo: Periodo, funilId: string | null): string {
  const p = new URLSearchParams({ inicio: periodo.inicio.toISOString(), fim: periodo.fim.toISOString() })
  if (funilId) p.set('funilId', funilId)
  return `/api/dashboard?${p.toString()}`
}

/**
 * Sem tempo real: carrega ao abrir, ao trocar filtro e no botão atualizar. Troca de filtro mantém o quadro anterior.
 * A API aplica o alcance de funis do cargo; ele entra na chave para recarregar quando muda.
 */
export function useDashboard(periodo: Periodo | null, funilId: string | null) {
  const chave = chaveAlcance(useAlcance())
  return useQuery({
    queryKey: ['dashboard', periodo?.inicio.toISOString(), periodo?.fim.toISOString(), funilId, chave],
    queryFn: async ({ signal }) => normalizarDashboard(await api.get(caminhoDashboard(periodo!, funilId), signal)),
    enabled: periodo !== null,
    placeholderData: keepPreviousData,
    staleTime: 0,
    refetchOnWindowFocus: false,
  })
}

export type FunilOpcao = { id: string; nome: string }

/**
 * Funis do filtro, na ordem de criação (o primeiro é o padrão do "Funil agora"): os do alcance do cargo. A RLS também
 * deixa ler o funil de um negócio cuja conversa a pessoa vê; esse fica fora (a API recusaria os números dele).
 */
export function useFunisDashboard() {
  const alcance = useAlcance()
  return useQuery({
    queryKey: ['dashboard', 'funis', chaveAlcance(alcance)],
    queryFn: async (): Promise<FunilOpcao[]> => {
      const { data, error } = await supabase.from('funis').select('id, nome').order('criado_em').order('id')
      if (error) throw error
      return funisNoAlcance(data, alcance)
    },
  })
}
