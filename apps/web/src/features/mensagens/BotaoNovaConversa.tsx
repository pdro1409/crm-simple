import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Search, SquarePen } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import { Dica } from '@/components/ui/tooltip'
import { api, avisarErro } from '@/lib/api'
import { formatarTelefone, nomeOuTelefone } from '@/lib/formato'
import { supabase } from '@/lib/supabase'
import { useEuObrigatorio } from '../auth/sessao'
import { PontoStatus } from '../conexoes/status'
import { useConexoes } from '../conexoes/hooks'
import { useMapaPermissoes } from '../permissoes/hooks'
import { partesBuscaLead } from './filtros'
import type { RespostaIniciar } from './hooks-iniciar'
import { invalidarListaConversas } from './hooks-conversas'

type LeadAchado = {
  id: string
  nome: string | null
  telefone: string
  conversas: { id: string; ultima_mensagem_em: string | null }[]
}

const LIMITE = 8

/** Leads visíveis (a RLS filtra) pela busca de sempre: nome, e-mail ou telefone. */
function useBuscarLeads(termo: string) {
  return useQuery({
    queryKey: ['nova-conversa-leads', termo],
    enabled: termo.trim().length >= 2,
    queryFn: async ({ signal }): Promise<LeadAchado[]> => {
      const partes = partesBuscaLead(termo)
      if (!partes.length) return []
      const { data, error } = await supabase
        .from('leads')
        .select('id, nome, telefone, conversas(id, ultima_mensagem_em)')
        .or(partes.join(','))
        .order('nome')
        .limit(LIMITE)
        .abortSignal(signal)
      if (error) throw error
      return data as unknown as LeadAchado[]
    },
  })
}

/**
 * `SquarePen` do topo da lista: escolhe um lead e abre a conversa dele (a mais recente). Sem conversa, inicia pelo
 * fluxo de sempre (`POST /api/leads/:id/conversas`), escolhendo o número quando há mais de um. A primeira mensagem
 * vai pela caixa do chat. Só com `conversas.iniciar`.
 */
export function BotaoNovaConversa() {
  const [aberto, setAberto] = useState(false)
  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <Dica texto="Nova conversa" lado="bottom">
        <PopoverTrigger asChild>
          <Button variant="fantasma" tamanho="icone" aria-label="Nova conversa">
            <SquarePen />
          </Button>
        </PopoverTrigger>
      </Dica>
      <PopoverContent align="end" aria-label="Nova conversa" className="w-80 p-0">
        {aberto ? <ConteudoNovaConversa aoConcluir={() => setAberto(false)} /> : null}
      </PopoverContent>
    </Popover>
  )
}

function ConteudoNovaConversa({ aoConcluir }: { aoConcluir: () => void }) {
  const navegar = useNavigate()
  const qc = useQueryClient()
  const eu = useEuObrigatorio()
  const permissoes = useMapaPermissoes()
  const { data: conexoes = [] } = useConexoes()
  const [texto, setTexto] = useState('')
  const [termo, setTermo] = useState('')
  const [escolhendoNumero, setEscolhendoNumero] = useState<LeadAchado | null>(null)
  useEffect(() => {
    const t = setTimeout(() => setTermo(texto), 300)
    return () => clearTimeout(t)
  }, [texto])
  const busca = useBuscarLeads(termo)
  // Números por onde o usuário pode iniciar conversa (o mesmo critério do seletor de número do chat).
  const numeros = conexoes.filter(
    (c) => c.status === 'conectado' && (eu.cargo.acessoTotal || permissoes.get(c.id)?.iniciarConversa === true),
  )

  const iniciar = useMutation({
    mutationFn: ({ leadId, conexaoId }: { leadId: string; conexaoId: string }) =>
      api.post<RespostaIniciar>(`/api/leads/${leadId}/conversas`, { conexaoId }),
    onSuccess: (r) => {
      invalidarListaConversas(qc)
      aoConcluir()
      void navegar(`/mensagens/${r.conversaId}`)
    },
    onError: avisarErro,
  })

  function escolher(lead: LeadAchado) {
    const recente = [...lead.conversas].sort((a, b) => (b.ultima_mensagem_em ?? '').localeCompare(a.ultima_mensagem_em ?? ''))[0]
    if (recente) {
      aoConcluir()
      void navegar(`/mensagens/${recente.id}`)
      return
    }
    if (numeros.length === 1) iniciar.mutate({ leadId: lead.id, conexaoId: numeros[0]!.id })
    else setEscolhendoNumero(lead)
  }

  if (escolhendoNumero) {
    return (
      <div className="flex flex-col p-1">
        <div className="flex items-center gap-1 px-1 pb-1">
          <Button variant="fantasma" tamanho="icone-sm" aria-label="Voltar" onClick={() => setEscolhendoNumero(null)}>
            <ArrowLeft />
          </Button>
          <p className="min-w-0 truncate text-[13px] font-semibold">
            Conversar com {nomeOuTelefone(escolhendoNumero.nome, escolhendoNumero.telefone)} pelo número
          </p>
        </div>
        {numeros.length === 0 ? (
          <p className="px-2 py-3 text-[13px] text-texto-3">Nenhum número conectado por onde você possa iniciar conversa.</p>
        ) : (
          numeros.map((c) => (
            <button
              key={c.id}
              type="button"
              disabled={iniciar.isPending}
              onClick={() => iniciar.mutate({ leadId: escolhendoNumero.id, conexaoId: c.id })}
              className="flex min-h-11 items-center gap-2 rounded-[6px] px-2 text-left text-sm hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco disabled:opacity-50"
            >
              <PontoStatus status={c.status} />
              <span className="min-w-0 flex-1 truncate">{c.nome}</span>
              {c.numero ? <span className="text-xs tabular-nums text-texto-3">{formatarTelefone(c.numero)}</span> : null}
            </button>
          ))
        )}
      </div>
    )
  }

  const lista = busca.data ?? []
  return (
    <div className="flex flex-col">
      <div className="relative border-b border-borda">
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-texto-3" />
        <input
          autoFocus
          type="search"
          value={texto}
          maxLength={60}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Nome ou telefone do lead"
          aria-label="Buscar lead para conversar"
          className="h-11 w-full bg-transparent pl-9 pr-3 text-sm outline-none placeholder:text-texto-3 pointer-coarse:text-base [&::-webkit-search-cancel-button]:hidden"
        />
      </div>
      <div className="max-h-72 overflow-y-auto p-1">
        {termo.trim().length < 2 ? (
          <p className="px-2 py-3 text-[13px] text-texto-3">Digite ao menos 2 letras ou números.</p>
        ) : busca.isPending ? (
          <div className="flex flex-col gap-1.5 p-1" aria-busy="true">
            <Skeleton className="h-9" />
            <Skeleton className="h-9" />
          </div>
        ) : busca.isError ? (
          <p className="px-2 py-3 text-[13px] text-perigo-texto">Não foi possível buscar.</p>
        ) : lista.length === 0 ? (
          <p className="px-2 py-3 text-[13px] text-texto-3">Nenhum lead encontrado. O lead entra no CRM quando manda a primeira mensagem.</p>
        ) : (
          <ul aria-label="Leads">
            {lista.map((l) => {
              const nome = nomeOuTelefone(l.nome, l.telefone)
              return (
                <li key={l.id}>
                  <button
                    type="button"
                    disabled={iniciar.isPending}
                    onClick={() => escolher(l)}
                    className="flex min-h-11 w-full items-center gap-2.5 rounded-[6px] px-2 text-left hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco disabled:opacity-50"
                  >
                    <Avatar nome={nome} semente={l.id} className="size-7 text-[10px]" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium">{nome}</span>
                      <span className="block truncate text-xs tabular-nums text-texto-3">{formatarTelefone(l.telefone)}</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
