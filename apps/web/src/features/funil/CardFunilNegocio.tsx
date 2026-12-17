import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { Building2, CirclePlus, User } from 'lucide-react'
import { toast } from 'sonner'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { mensagemDeErro } from '@/lib/api'
import { cn } from '@/lib/utils'
import { AtividadesNegocio, NovaAtividadeForm } from '../negocios/AtividadesNegocio'
import { CamposNegocio } from '../negocios/CamposNegocio'
import { ERRO_VALOR, formatarBRL, lerValor, valorParaEdicao } from '../negocios/formato'
import { atrasada, ehEmpresa, rotuloProdutos, rotuloVencimento } from '../negocios/formato-card'
import { useEditarNegocio } from '../negocios/hooks'
import { ProdutosNegocio } from '../negocios/ProdutosNegocio'
import { bloquear, ESTILO_ICONE_CARD, ESTILO_LINK_CARD } from './card-util'
import type { CardNegocio } from './hooks-quadro'

/** Selo "Pessoa" (CPF ou sem documento) ou "Empresa" (CNPJ). */
export function SeloTipo({ documento }: { documento: string | null | undefined }) {
  const empresa = ehEmpresa(documento)
  const Icone = empresa ? Building2 : User
  return (
    <span
      data-selo={empresa ? 'empresa' : 'pessoa'}
      className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full border border-primaria/25 bg-primaria-suave px-1.5 text-[11px] font-medium leading-none text-primaria-texto"
    >
      <Icone aria-hidden className="size-3" />
      {empresa ? 'Empresa' : 'Pessoa'}
    </span>
  )
}

/** Popover do card: não abre o painel nem inicia o arrasto; Esc fecha (Radix). */
function PopoverCard({
  gatilho,
  titulo,
  children,
  aberto,
  aoMudar,
  largura = 'w-80',
}: {
  gatilho: ReactNode
  titulo: string
  children: ReactNode
  aberto: boolean
  aoMudar: (v: boolean) => void
  largura?: string
}) {
  return (
    <Popover open={aberto} onOpenChange={aoMudar}>
      <PopoverTrigger asChild>{gatilho}</PopoverTrigger>
      <PopoverContent
        {...bloquear}
        aria-label={titulo}
        align="start"
        className={cn(largura, 'flex max-h-[min(480px,var(--radix-popover-content-available-height))] max-w-[calc(100vw-16px)] flex-col gap-2.5 overflow-y-auto p-3')}
      >
        <p className="text-[13px] font-semibold">{titulo}</p>
        {aberto ? children : null}
      </PopoverContent>
    </Popover>
  )
}

type PropsLinha = { card: CardNegocio; nome: string; podeEditar: boolean; interativo: boolean }

/** "Sem produto", "Plano anual" ou "Plano anual +2" → popover de produtos. */
export function LinkProdutos({ card, nome, podeEditar, interativo }: PropsLinha) {
  const [aberto, setAberto] = useState(false)
  const rotulo = rotuloProdutos(card.itens)
  if (!interativo) return <span className="block truncate text-[13px] leading-5 text-primaria-traco underline underline-offset-2">{rotulo}</span>
  return (
    <PopoverCard
      titulo={`Produtos de ${nome}`}
      aberto={aberto}
      aoMudar={setAberto}
      gatilho={
        <button
          type="button"
          {...bloquear}
          title={card.itens && card.itens.length > 1 ? card.itens.map((i) => i.produto?.nome ?? 'Produto').join(', ') : rotulo}
          aria-label={`Produtos: ${rotulo}`}
          data-link-produtos
          className={cn(ESTILO_LINK_CARD, 'block max-w-full text-[13px] leading-5')}
        >
          {rotulo}
        </button>
      }
    >
      <ProdutosNegocio negocioId={card.id} valorManual={card.valor_manual ?? true} podeEditar={podeEditar} />
    </PopoverCard>
  )
}

/**
 * Valor do negócio: link "R$ 0,00" que vira campo no próprio card (Enter ou sair salva, Esc cancela; erro volta o
 * valor e avisa). Sem `negocios.editar`, texto comum.
 */
export function ValorNoCard({ card, podeEditar, interativo }: Omit<PropsLinha, 'nome'>) {
  const editar = useEditarNegocio()
  const [editando, setEditando] = useState(false)
  const [texto, setTexto] = useState('')
  // Valor salvo enquanto o quadro não recarrega (some quando o card traz outro valor ou a API recusa).
  const [otimista, setOtimista] = useState<{ valor: number | null; de: number | null } | null>(null)
  if (otimista && card.valor !== otimista.de) setOtimista(null)
  const valor = otimista ? otimista.valor : card.valor
  const exibido = formatarBRL(valor ?? 0)

  if (!interativo || !podeEditar) {
    return (
      <span className="truncate tabular-nums text-texto-2" data-valor>
        {exibido}
      </span>
    )
  }

  const fechar = () => setEditando(false)
  const salvar = () => {
    if (!editando) return
    fechar()
    const novo = lerValor(texto)
    if (novo === undefined) {
      toast.error(ERRO_VALOR)
      return
    }
    if (novo === valor) return
    setOtimista({ valor: novo, de: card.valor })
    editar.mutate(
      { id: card.id, valor: novo },
      {
        onError: (e) => {
          setOtimista(null)
          toast.error(`Valor não salvo. ${mensagemDeErro(e)}`)
        },
      },
    )
  }
  const teclar = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      salvar()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      fechar()
    }
  }

  if (editando) {
    return (
      <span className="relative flex min-w-0 flex-1 items-center" {...bloquear}>
        <span aria-hidden className="pointer-events-none absolute left-2 text-[13px] text-texto-3">
          R$
        </span>
        <input
          autoFocus
          aria-label="Valor do negócio"
          inputMode="decimal"
          placeholder="0,00"
          value={texto}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setTexto(e.target.value)}
          onBlur={salvar}
          onKeyDown={teclar}
          className="-my-1 h-7 w-full min-w-0 rounded-ui border border-primaria-traco bg-superficie pl-8 pr-2 text-[13px] tabular-nums outline-none ring-3 ring-primaria/15 pointer-coarse:h-11 pointer-coarse:text-base"
        />
      </span>
    )
  }
  return (
    <button
      type="button"
      {...bloquear}
      onClick={(e) => {
        e.stopPropagation()
        setTexto(valorParaEdicao(valor))
        setEditando(true)
      }}
      aria-label={`Valor: ${exibido}. Editar`}
      data-valor
      className={cn(ESTILO_LINK_CARD, 'tabular-nums')}
    >
      {exibido}
    </button>
  )
}

/** Próxima atividade pendente ("Ligar · amanhã 14:00", vermelha se atrasada) ou "Sem atividades" → popover. */
export function LinkAtividades({ card, nome, podeEditar, interativo, agora }: PropsLinha & { agora: Date }) {
  const [aberto, setAberto] = useState(false)
  const p = card.proxima_atividade
  const vencida = p ? atrasada(p.vence_em, agora) : false
  const rotulo = p ? `${p.titulo} · ${rotuloVencimento(p.vence_em, agora)}` : 'Sem atividades'
  const cor = !p ? 'text-texto-3' : vencida ? 'font-medium text-perigo-traco' : 'text-texto-2'
  if (!interativo) return <span className={cn('truncate', cor)}>{rotulo}</span>
  return (
    <PopoverCard
      titulo={`Atividades de ${nome}`}
      aberto={aberto}
      aoMudar={setAberto}
      gatilho={
        <button
          type="button"
          {...bloquear}
          title={p ? rotulo : undefined}
          aria-label={p ? `Próxima atividade: ${rotulo}${vencida ? ' (atrasada)' : ''}` : 'Sem atividades. Ver atividades'}
          data-atividade={p ? (vencida ? 'atrasada' : 'pendente') : 'nenhuma'}
          className={cn(
            'relative min-w-0 truncate rounded-sm text-left hover:underline hover:underline-offset-2',
            'after:absolute after:-inset-x-1 after:-inset-y-1.5 pointer-coarse:after:-inset-y-3',
            'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco',
            cor,
          )}
        >
          {rotulo}
        </button>
      }
    >
      <AtividadesNegocio negocioId={card.id} podeEditar={podeEditar} agora={agora} />
    </PopoverCard>
  )
}

/** "Campos adicionais" (com a contagem dos preenchidos) → popover com os campos do funil. */
export function LinkCampos({ card, nome, podeEditar, interativo }: PropsLinha) {
  const [aberto, setAberto] = useState(false)
  const n = card.campos_preenchidos ?? 0
  const rotulo = n > 0 ? `Campos adicionais (${n})` : 'Campos adicionais'
  if (!interativo) return <span className="truncate text-primaria-traco underline underline-offset-2">{rotulo}</span>
  return (
    <PopoverCard
      titulo={`Campos adicionais de ${nome}`}
      aberto={aberto}
      aoMudar={setAberto}
      gatilho={
        <button type="button" {...bloquear} className={ESTILO_LINK_CARD}>
          {rotulo}
        </button>
      }
    >
      <CamposNegocio negocioId={card.id} funilId={card.funil_id} podeEditar={podeEditar} />
    </PopoverCard>
  )
}

/** "+" da linha de campos: nova atividade (título, data e hora). Só com `negocios.editar`. */
export function BotaoNovaAtividade({ card, nome, agora }: { card: CardNegocio; nome: string; agora: Date }) {
  const [aberto, setAberto] = useState(false)
  return (
    <PopoverCard
      titulo="Nova atividade"
      aberto={aberto}
      aoMudar={setAberto}
      largura="w-72"
      gatilho={
        <button
          type="button"
          {...bloquear}
          aria-label={`Nova atividade para ${nome}`}
          title="Nova atividade"
          className={cn(ESTILO_ICONE_CARD, '-my-1.5 -mr-2')}
        >
          <CirclePlus className="size-[18px]" aria-hidden />
        </button>
      }
    >
      <NovaAtividadeForm
        negocioId={card.id}
        agora={agora}
        aoConcluir={() => setAberto(false)}
        aoCancelar={() => setAberto(false)}
      />
    </PopoverCard>
  )
}
