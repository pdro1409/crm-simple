import { useState, type KeyboardEvent } from 'react'
import { Command } from 'cmdk'
import { Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { avisarErro } from '@/lib/api'
import { cn } from '@/lib/utils'
import { filtrarProdutos, useProdutos } from '../config/hooks-produtos'
import { ERRO_VALOR, formatarBRL, lerValor } from './formato'
import { subtotal, totalItens } from './formato-card'
import { useAdicionarItem, useEditarItem, useItensNegocio, useRemoverItem, useUsarSoma, type ItemNegocio } from './hooks-card'

const ESTILO_MINI =
  'h-7 rounded-ui border border-borda bg-superficie px-1.5 text-[13px] tabular-nums outline-none hover:border-borda-forte focus-visible:border-primaria-traco focus-visible:ring-3 focus-visible:ring-primaria/15 pointer-coarse:h-11 pointer-coarse:text-base'

/**
 * Itens do negócio (produto × quantidade × preço, subtotal), adicionar do catálogo, remover, total e
 * "Usar soma dos produtos" quando o valor foi digitado. Usado no popover do card e no painel do negócio.
 */
export function ProdutosNegocio({
  negocioId,
  valorManual,
  podeEditar,
}: {
  negocioId: string
  valorManual: boolean
  podeEditar: boolean
}) {
  const itens = useItensNegocio(negocioId)
  const usarSoma = useUsarSoma()
  const [adicionando, setAdicionando] = useState(false)
  const lista = itens.data ?? []

  if (itens.isPending) {
    return (
      <div aria-busy="true" aria-label="Carregando produtos" className="flex flex-col gap-2">
        <Skeleton className="h-9" />
        <Skeleton className="h-9" />
      </div>
    )
  }
  if (itens.isError) {
    return (
      <p className="text-[13px] text-texto-3">
        Não foi possível carregar os produtos.{' '}
        <button type="button" onClick={() => void itens.refetch()} className="text-primaria-texto underline underline-offset-2">
          Tentar de novo
        </button>
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      {lista.length === 0 ? (
        <p className="text-[13px] text-texto-3">Sem produtos</p>
      ) : (
        <ul aria-label="Produtos do negócio" className="flex flex-col">
          {lista.map((i) => (
            <LinhaItem key={i.id} item={i} podeEditar={podeEditar} />
          ))}
        </ul>
      )}

      {lista.length > 0 ? (
        <div className="flex items-center justify-between gap-2 border-t border-borda pt-2 text-[13px]">
          <span className="font-medium text-texto-2">Total</span>
          <span className="font-semibold tabular-nums" data-total-itens>
            {formatarBRL(totalItens(lista))}
          </span>
        </div>
      ) : null}

      {podeEditar && valorManual && lista.length > 0 ? (
        <div className="flex flex-col gap-0.5">
          <Button
            variant="link"
            tamanho="sm"
            className="self-start text-[13px] pointer-coarse:min-h-11"
            carregando={usarSoma.isPending}
            onClick={() =>
              usarSoma.mutate(negocioId, {
                onSuccess: (r) => toast.success(`Valor atualizado para ${formatarBRL(r.valor)}`),
                onError: avisarErro,
              })
            }
          >
            Usar soma dos produtos
          </Button>
          <span className="text-xs text-texto-3">O valor do negócio foi digitado e não segue os produtos.</span>
        </div>
      ) : null}

      {podeEditar ? (
        adicionando ? (
          <EscolherProduto negocioId={negocioId} aoFechar={() => setAdicionando(false)} />
        ) : (
          <Button variant="secundaria" tamanho="sm" className="self-start" onClick={() => setAdicionando(true)}>
            <Plus /> Adicionar produto
          </Button>
        )
      ) : null}
    </div>
  )
}

function LinhaItem({ item, podeEditar }: { item: ItemNegocio; podeEditar: boolean }) {
  const editar = useEditarItem()
  const remover = useRemoverItem()
  const nome = item.produto?.nome ?? 'Produto'
  const arquivado = Boolean(item.produto?.arquivado_em)

  return (
    <li className="flex min-w-0 items-center gap-2 border-b border-borda py-1.5 last:border-b-0" data-item={item.id}>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[13px] font-medium" title={nome}>
          {nome}
          {arquivado ? <span className="ml-1 font-normal text-texto-3">(arquivado)</span> : null}
        </p>
        {podeEditar ? (
          <div className="mt-0.5 flex items-center gap-1 text-xs text-texto-3">
            <CampoMini
              rotulo={`Quantidade de ${nome}`}
              valor={String(item.quantidade)}
              className="w-12 text-right"
              inputMode="numeric"
              aoSalvar={(t) => {
                const q = Number(t)
                if (!Number.isInteger(q) || q < 1 || q > 99999) return 'Quantidade de 1 a 99.999.'
                if (q !== item.quantidade) editar.mutate({ id: item.id, negocioId: item.negocio_id, quantidade: q }, { onError: avisarErro })
                return null
              }}
            />
            <span aria-hidden>×</span>
            <CampoMini
              rotulo={`Preço de ${nome}`}
              valor={precoParaCampo(Number(item.preco))}
              className="w-24 text-right"
              inputMode="decimal"
              aoSalvar={(t) => {
                const p = lerValor(t)
                if (p === undefined || p === null) return ERRO_VALOR
                if (p !== Number(item.preco)) editar.mutate({ id: item.id, negocioId: item.negocio_id, preco: p }, { onError: avisarErro })
                return null
              }}
            />
          </div>
        ) : (
          <p className="text-xs tabular-nums text-texto-3">
            {item.quantidade} × {formatarBRL(Number(item.preco))}
          </p>
        )}
      </div>
      <span className="shrink-0 text-[13px] tabular-nums" data-subtotal>
        {formatarBRL(subtotal(item))}
      </span>
      {podeEditar ? (
        <Button
          variant="fantasma"
          tamanho="icone-sm"
          aria-label={`Remover ${nome}`}
          disabled={remover.isPending}
          onClick={() => remover.mutate({ id: item.id, negocioId: item.negocio_id }, { onError: avisarErro })}
          className="-mr-1 size-7"
        >
          <X />
        </Button>
      ) : null}
    </li>
  )
}

/** Campo pequeno que salva no Enter ou ao sair; Esc volta. Erro de validação volta o valor e avisa. */
function CampoMini({
  rotulo,
  valor,
  aoSalvar,
  className,
  inputMode,
}: {
  rotulo: string
  valor: string
  aoSalvar: (texto: string) => string | null
  className?: string
  inputMode: 'numeric' | 'decimal'
}) {
  const [texto, setTexto] = useState(valor)
  const [base, setBase] = useState(valor)
  // O valor de fora mudou (recarga): acompanha.
  if (valor !== base) {
    setBase(valor)
    setTexto(valor)
  }
  const salvar = () => {
    if (texto.trim() === valor) return
    const erro = aoSalvar(texto.trim())
    if (erro) {
      toast.error(erro)
      setTexto(valor)
    }
  }
  const teclar = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      e.currentTarget.blur()
    } else if (e.key === 'Escape') {
      e.stopPropagation()
      setTexto(valor)
    }
  }
  return (
    <input
      aria-label={rotulo}
      value={texto}
      inputMode={inputMode}
      onChange={(e) => setTexto(e.target.value)}
      onBlur={salvar}
      onKeyDown={teclar}
      className={cn(ESTILO_MINI, className)}
    />
  )
}

/** Combobox do catálogo (produtos não arquivados), com busca. */
function EscolherProduto({ negocioId, aoFechar }: { negocioId: string; aoFechar: () => void }) {
  const produtos = useProdutos()
  const adicionar = useAdicionarItem()
  const [busca, setBusca] = useState('')
  const { ativos } = filtrarProdutos(produtos.data ?? [], '')

  return (
    <Command className="flex flex-col rounded-ui border border-borda" label="Escolher produto">
      <Command.Input
        autoFocus
        value={busca}
        onValueChange={setBusca}
        placeholder="Buscar produto"
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation()
            aoFechar()
          }
        }}
        className="h-9 border-b border-borda bg-transparent px-3 text-sm outline-none placeholder:text-texto-3 pointer-coarse:h-11 pointer-coarse:text-base"
      />
      <Command.List className="max-h-52 overflow-y-auto p-1">
        {produtos.isPending ? (
          <Command.Loading>
            <p className="px-2 py-2 text-[13px] text-texto-3">Carregando…</p>
          </Command.Loading>
        ) : ativos.length === 0 ? (
          <p className="px-2 py-2 text-[13px] text-texto-3">Nenhum produto no catálogo. Cadastre em Configurações › Produtos.</p>
        ) : (
          <>
            <Command.Empty className="px-2 py-2 text-[13px] text-texto-3">Nenhum produto encontrado</Command.Empty>
            {ativos.map((p) => (
              <Command.Item
                key={p.id}
                value={`${p.nome} ${p.id}`}
                disabled={adicionar.isPending}
                onSelect={() =>
                  adicionar.mutate(
                    { negocioId, produtoId: p.id },
                    { onSuccess: aoFechar, onError: avisarErro },
                  )
                }
                className="flex h-8 cursor-default items-center justify-between gap-2 rounded-[6px] px-2 text-sm data-[selected=true]:bg-hover data-[disabled=true]:opacity-50 pointer-coarse:h-11"
              >
                <span className="truncate">{p.nome}</span>
                <span className="shrink-0 text-xs tabular-nums text-texto-3">{formatarBRL(Number(p.preco))}</span>
              </Command.Item>
            ))}
          </>
        )}
      </Command.List>
      <div className="flex justify-end border-t border-borda p-1">
        <Button variant="fantasma" tamanho="sm" onClick={aoFechar}>
          Cancelar
        </Button>
      </div>
    </Command>
  )
}

const precoBR = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Preço no campo sempre visível do item: "1.200,00" (lerValor aceita o milhar com ponto). */
function precoParaCampo(v: number): string {
  return precoBR.format(v)
}
