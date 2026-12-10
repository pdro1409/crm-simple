import { useQuery } from '@tanstack/react-query'
import { aplicarAlcanceLeads, embedAlcanceLeads } from '@/lib/alcance'
import { supabase } from '@/lib/supabase'
import { useAlcanceLeads } from '../auth/sessao'
import { filtroBuscaLeads } from '../funil/filtros-funil'
import { sanitizarBusca } from '../mensagens/filtros'

export type LeadEscolhido = { id: string; nome: string | null; telefone: string }

const LIMITE_BUSCA = 8

/**
 * Leads para o seletor: os mais recentes, ou os que batem com nome, telefone ou e-mail. Com o alcance de leads do
 * cargo, como a tela de Leads.
 */
export function useBuscaLeads(termo: string, ativo: boolean) {
  const busca = sanitizarBusca(termo)
  const { alcance, usuarioId, chave } = useAlcanceLeads()
  return useQuery({
    queryKey: ['busca-leads-negocio', busca, chave],
    enabled: ativo,
    staleTime: 30_000,
    queryFn: async ({ signal }): Promise<LeadEscolhido[]> => {
      let q = aplicarAlcanceLeads(
        supabase.from('leads').select(`id, nome, telefone${embedAlcanceLeads(alcance)}`),
        alcance,
        usuarioId,
      ).abortSignal(signal)
      const filtro = filtroBuscaLeads(busca)
      if (filtro) q = q.or(filtro)
      const { data, error } = await q.order('ultima_mensagem_em', { ascending: false, nullsFirst: false }).limit(LIMITE_BUSCA)
      if (error) throw error
      return (data as unknown as LeadEscolhido[]).map(({ id, nome, telefone }) => ({ id, nome, telefone }))
    },
  })
}
