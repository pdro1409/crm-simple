import { useEffect, useId, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Search, X } from 'lucide-react'
import { toast } from 'sonner'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogRodape } from '@/components/ui/dialog'
import { AvisoErro, Campo, Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { mensagemDeErro } from '@/lib/api'
import { formatarTelefone, nomeOuTelefone } from '@/lib/formato'
import { supabase } from '@/lib/supabase'
import type { Negocio } from '@/lib/tipos'
import { filtroBuscaLeads } from '../funil/filtros-funil'
import { useFunis } from '../funil/hooks-funis'
import { sanitizarBusca } from '../mensagens/filtros'
import { SeletorEtapa } from './componentes'
import { etapaInicial } from './etapas'
import { ERRO_VALOR, lerValor } from './formato'
import { useCriarNegocio } from './hooks'

export type LeadEscolhido = { id: string; nome: string | null; telefone: string }

const LIMITE_BUSCA = 8

/** Leads para o seletor: os mais recentes, ou os que batem com nome, telefone ou e-mail. */
function useBuscaLeads(termo: string, ativo: boolean) {
  const busca = sanitizarBusca(termo)
  return useQuery({
    queryKey: ['busca-leads-negocio', busca],
    enabled: ativo,
    staleTime: 30_000,
    queryFn: async ({ signal }): Promise<LeadEscolhido[]> => {
      let q = supabase
        .from('leads')
        .select('id, nome, telefone')
        .abortSignal(signal)
      const filtro = filtroBuscaLeads(busca)
      if (filtro) q = q.or(filtro)
      const { data, error } = await q.order('ultima_mensagem_em', { ascending: false, nullsFirst: false }).limit(LIMITE_BUSCA)
      if (error) throw error
      return data
    },
  })
}

/**
 * "Novo negócio": lead (fixo, quando vem da ficha, ou buscado por nome/telefone), etapa, título e valor.
 * Exige `negocios.editar` (quem chama confere).
 */
export function NovoNegocioDialog({
  aberto,
  aoMudar,
  lead: leadFixo,
  etapaId,
  funilId,
  aoCriado,
}: {
  aberto: boolean
  aoMudar: (aberto: boolean) => void
  /** Lead já escolhido (ficha, Mensagens). */
  lead?: LeadEscolhido | null
  /** Etapa sugerida ("+" da coluna). */
  etapaId?: string | null
  /** Funil sugerido (aba aberta no Funil). */
  funilId?: string | null
  aoCriado?: (negocio: Negocio) => void
}) {
  return (
    <Dialog open={aberto} onOpenChange={aoMudar}>
      {aberto ? (
        <DialogContent titulo="Novo negócio" largura="md">
          <Formulario
            leadFixo={leadFixo ?? null}
            etapaId={etapaId}
            funilId={funilId}
            aoFechar={() => aoMudar(false)}
            aoCriado={aoCriado}
          />
        </DialogContent>
      ) : null}
    </Dialog>
  )
}

function Formulario({
  leadFixo,
  etapaId,
  funilId,
  aoFechar,
  aoCriado,
}: {
  leadFixo: LeadEscolhido | null
  etapaId?: string | null
  funilId?: string | null
  aoFechar: () => void
  aoCriado?: (negocio: Negocio) => void
}) {
  const base = useId()
  const { data: funis = [] } = useFunis()
  const [lead, setLead] = useState<LeadEscolhido | null>(leadFixo)
  // Até escolher, a etapa inicial (os funis podem chegar depois de abrir).
  const [escolhida, setEtapa] = useState<string | null>(null)
  const etapa = escolhida ?? etapaInicial(funis, etapaId, funilId)
  const [titulo, setTitulo] = useState('')
  const [valor, setValor] = useState('')
  const [erroValor, setErroValor] = useState<string | null>(null)
  const criar = useCriarNegocio()

  function enviar(e: FormEvent) {
    e.preventDefault()
    if (!lead || !etapa) return
    const v = lerValor(valor)
    if (v === undefined) {
      setErroValor(ERRO_VALOR)
      return
    }
    criar.mutate(
      { leadId: lead.id, etapaId: etapa, titulo: titulo.trim() || null, valor: v },
      {
        onSuccess: (negocio) => {
          toast.success('Negócio criado')
          aoCriado?.(negocio)
          aoFechar()
        },
      },
    )
  }

  return (
    <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
      <Campo rotulo="Lead" htmlFor={`${base}-lead`}>
        {lead ? (
          <div className="flex min-h-11 items-center gap-2.5 rounded-ui border border-borda bg-superficie-2 px-3 py-1.5">
            <Avatar nome={nomeOuTelefone(lead.nome, lead.telefone)} semente={lead.id} className="size-7 text-[11px]" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{nomeOuTelefone(lead.nome, lead.telefone)}</span>
              {lead.nome?.trim() ? (
                <span className="block text-xs tabular-nums text-texto-3">{formatarTelefone(lead.telefone)}</span>
              ) : null}
            </span>
            {leadFixo ? null : (
              <Button variant="fantasma" tamanho="sm" onClick={() => setLead(null)}>
                Trocar
              </Button>
            )}
          </div>
        ) : (
          <BuscaLead id={`${base}-lead`} aoEscolher={setLead} />
        )}
      </Campo>

      <Campo rotulo="Etapa" htmlFor={`${base}-etapa`}>
        <SeletorEtapa id={`${base}-etapa`} funis={funis} valor={etapa} aoMudar={setEtapa} />
      </Campo>

      <Campo rotulo="Título" htmlFor={`${base}-titulo`} dica="Opcional · vazio mostra o nome do lead">
        <Input
          id={`${base}-titulo`}
          value={titulo}
          maxLength={120}
          onChange={(e) => setTitulo(e.target.value)}
          className="text-base md:text-sm"
        />
      </Campo>

      <Campo rotulo="Valor (R$)" htmlFor={`${base}-valor`} erro={erroValor} dica="Opcional">
        <Input
          id={`${base}-valor`}
          inputMode="decimal"
          placeholder="0,00"
          value={valor}
          aria-invalid={erroValor ? true : undefined}
          onChange={(e) => {
            setValor(e.target.value)
            setErroValor(null)
          }}
          className="text-base tabular-nums md:text-sm"
        />
      </Campo>

      {criar.isError ? <AvisoErro texto={mensagemDeErro(criar.error)} /> : null}

      <DialogRodape>
        <Button type="button" variant="secundaria" onClick={aoFechar}>
          Cancelar
        </Button>
        <Button type="submit" disabled={!lead || !etapa} carregando={criar.isPending}>
          Criar negócio
        </Button>
      </DialogRodape>
    </form>
  )
}

function BuscaLead({ id, aoEscolher }: { id: string; aoEscolher: (lead: LeadEscolhido) => void }) {
  const [texto, setTexto] = useState('')
  const [termo, setTermo] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setTermo(texto.trim()), 250)
    return () => clearTimeout(t)
  }, [texto])
  const busca = useBuscaLeads(termo, true)
  const lista = busca.data ?? []

  return (
    <div className="flex flex-col gap-1.5">
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-texto-3" />
        <Input
          id={id}
          type="search"
          autoComplete="off"
          placeholder="Nome ou telefone"
          value={texto}
          maxLength={60}
          onChange={(e) => setTexto(e.target.value)}
          className="pl-9 pr-9 text-base md:text-sm [&::-webkit-search-cancel-button]:hidden"
        />
        {texto ? (
          <button
            type="button"
            aria-label="Limpar busca"
            onClick={() => setTexto('')}
            className="absolute right-1 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-[5px] text-texto-3 hover:bg-hover pointer-coarse:size-10"
          >
            <X className="size-3.5" />
          </button>
        ) : null}
      </div>
      <ul aria-label="Leads encontrados" className="max-h-56 overflow-y-auto rounded-ui border border-borda">
        {busca.isPending ? (
          [0, 1, 2].map((i) => (
            <li key={i} className="flex items-center gap-2.5 px-3 py-2">
              <Skeleton className="size-7 rounded-full" />
              <Skeleton className="h-3.5 w-40" />
            </li>
          ))
        ) : busca.isError ? (
          <li className="px-3 py-3 text-[13px] text-perigo-texto">Não foi possível buscar.</li>
        ) : lista.length === 0 ? (
          <li className="px-3 py-3 text-[13px] text-texto-3">Nenhum lead encontrado</li>
        ) : (
          lista.map((l) => {
            const nome = nomeOuTelefone(l.nome, l.telefone)
            return (
              <li key={l.id} className="border-b border-borda last:border-b-0">
                <button
                  type="button"
                  onClick={() => aoEscolher(l)}
                  className="flex min-h-11 w-full items-center gap-2.5 px-3 py-1.5 text-left hover:bg-hover focus-visible:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-foco"
                >
                  <Avatar nome={nome} semente={l.id} className="size-7 text-[11px]" />
                  <span className="min-w-0 flex-1 truncate text-sm">{nome}</span>
                  {l.nome?.trim() ? (
                    <span className="shrink-0 text-xs tabular-nums text-texto-3">{formatarTelefone(l.telefone)}</span>
                  ) : null}
                </button>
              </li>
            )
          })
        )}
      </ul>
    </div>
  )
}
