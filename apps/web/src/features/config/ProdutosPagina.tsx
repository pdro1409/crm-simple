import { useState, type FormEvent } from 'react'
import { Archive, ArchiveRestore, Package, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { EstadoErro, EstadoVazio } from '@/components/estado'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { AvisoErro, Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ApiError, mensagemDeErro } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ERRO_VALOR, formatarBRL, lerValor, valorParaEdicao } from '../negocios/formato'
import {
  filtrarProdutos,
  useArquivarProduto,
  useCriarProduto,
  useEditarProduto,
  useExcluirProduto,
  useProdutos,
  useProdutosTempoReal,
  type Produto,
} from './hooks-produtos'
import { Cartao, TituloSecao } from './partes'

type Aba = 'ativos' | 'arquivados'

export const AVISO_EM_USO = 'Este produto está em negócios e não pode ser excluído. Arquive para tirar da escolha sem mexer nos negócios.'

export function ProdutosPagina() {
  const produtos = useProdutos()
  useProdutosTempoReal()
  const [busca, setBusca] = useState('')
  const [aba, setAba] = useState<Aba>('ativos')
  const [criando, setCriando] = useState(false)
  const [editandoId, setEditandoId] = useState<string | null>(null)
  const [excluindo, setExcluindo] = useState<Produto | null>(null)
  const arquivar = useArquivarProduto()

  const grupos = filtrarProdutos(produtos.data ?? [], busca)
  const lista = aba === 'ativos' ? grupos.ativosFiltrados : grupos.arquivadosFiltrados
  const totalAba = aba === 'ativos' ? grupos.ativos.length : grupos.arquivados.length
  const catalogoVazio = produtos.isSuccess && produtos.data.length === 0

  function novo() {
    setAba('ativos')
    setEditandoId(null)
    setCriando(true)
  }

  function alternarArquivo(p: Produto) {
    const arquivado = !p.arquivado_em
    arquivar.mutate(
      { id: p.id, arquivado },
      { onSuccess: () => toast.success(arquivado ? 'Produto arquivado' : 'Produto desarquivado') },
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <TituloSecao
        titulo="Produtos"
        contagem={produtos.data ? grupos.ativos.length : undefined}
        descricao="Catálogo usado nos negócios. Mudar o preço não altera negócios já feitos."
      >
        {catalogoVazio ? null : (
          <Button tamanho="sm" onClick={novo}>
            <Plus /> Novo produto
          </Button>
        )}
      </TituloSecao>

      {produtos.isSuccess && !catalogoVazio ? (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 basis-56">
            <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-texto-3" />
            <Input
              type="search"
              aria-label="Buscar produto"
              placeholder="Buscar produto"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && busca) {
                  e.preventDefault()
                  setBusca('')
                }
              }}
              className="pl-8"
            />
          </div>
          <Tabs value={aba} onValueChange={(v) => setAba(v as Aba)}>
            <TabsList aria-label="Situação do produto">
              <TabsTrigger value="ativos">
                Ativos <Contagem n={grupos.ativos.length} />
              </TabsTrigger>
              <TabsTrigger value="arquivados">
                Arquivados <Contagem n={grupos.arquivados.length} />
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      ) : null}

      <Cartao>
        {produtos.isPending ? (
          <ul aria-busy="true" aria-label="Carregando produtos" className="divide-y divide-borda">
            {[0, 1, 2, 3].map((i) => (
              <li key={i} className="flex min-h-12 items-center justify-between gap-4 px-4 py-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-4 w-20" />
              </li>
            ))}
          </ul>
        ) : produtos.isError ? (
          <EstadoErro texto="Não foi possível carregar os produtos." aoTentar={() => void produtos.refetch()} />
        ) : (
          <ul className="divide-y divide-borda">
            {criando ? <LinhaProdutoForm aoFechar={() => setCriando(false)} /> : null}
            {lista.map((p) =>
              editandoId === p.id ? (
                <LinhaProdutoForm key={p.id} produto={p} aoFechar={() => setEditandoId(null)} />
              ) : (
                <LinhaProduto
                  key={p.id}
                  produto={p}
                  ocupado={arquivar.isPending && arquivar.variables?.id === p.id}
                  aoEditar={() => {
                    setCriando(false)
                    setEditandoId(p.id)
                  }}
                  aoArquivar={() => alternarArquivo(p)}
                  aoExcluir={() => setExcluindo(p)}
                />
              ),
            )}
            {lista.length === 0 && !criando ? (
              <li>
                {catalogoVazio ? (
                  <EstadoVazio
                    icone={<Package />}
                    titulo="Nenhum produto ainda"
                    texto="Cadastre o que você vende para somar o valor dos negócios."
                    acao={
                      <Button tamanho="sm" onClick={novo}>
                        <Plus /> Novo produto
                      </Button>
                    }
                  />
                ) : totalAba > 0 ? (
                  <EstadoVazio
                    icone={<Search />}
                    titulo="Nenhum produto encontrado"
                    acao={
                      <Button variant="secundaria" tamanho="sm" onClick={() => setBusca('')}>
                        Limpar busca
                      </Button>
                    }
                  />
                ) : aba === 'arquivados' ? (
                  <EstadoVazio icone={<Archive />} titulo="Nenhum produto arquivado" texto="Produto arquivado sai da escolha nos negócios e continua nos que já o têm." />
                ) : (
                  <EstadoVazio
                    icone={<Package />}
                    titulo="Nenhum produto ativo"
                    acao={
                      <Button tamanho="sm" onClick={novo}>
                        <Plus /> Novo produto
                      </Button>
                    }
                  />
                )}
              </li>
            ) : null}
          </ul>
        )}
      </Cartao>

      <ExcluirProdutoDialog produto={excluindo} aoFechar={() => setExcluindo(null)} />
    </div>
  )
}

function Contagem({ n }: { n: number }) {
  return <span className="rounded-full bg-hover px-1.5 text-xs tabular-nums leading-5 text-texto-2">{n}</span>
}

function LinhaProduto({
  produto,
  ocupado,
  aoEditar,
  aoArquivar,
  aoExcluir,
}: {
  produto: Produto
  ocupado: boolean
  aoEditar: () => void
  aoArquivar: () => void
  aoExcluir: () => void
}) {
  const arquivado = Boolean(produto.arquivado_em)
  return (
    <li className="flex min-h-12 items-center gap-2 px-4 py-2">
      <span title={produto.nome} className={cn('min-w-0 flex-1 truncate text-sm font-medium', arquivado && 'text-texto-2')}>
        {produto.nome}
      </span>
      <span className="shrink-0 pr-2 text-[13px] tabular-nums text-texto-2">{formatarBRL(produto.preco)}</span>
      {arquivado ? null : (
        <Button variant="fantasma" tamanho="icone-sm" aria-label={`Editar ${produto.nome}`} onClick={aoEditar}>
          <Pencil />
        </Button>
      )}
      <Button
        variant="fantasma"
        tamanho="icone-sm"
        aria-label={`${arquivado ? 'Desarquivar' : 'Arquivar'} ${produto.nome}`}
        title={arquivado ? 'Desarquivar' : 'Arquivar'}
        carregando={ocupado}
        onClick={aoArquivar}
      >
        {arquivado ? <ArchiveRestore /> : <Archive />}
      </Button>
      <Button variant="perigo-fantasma" tamanho="icone-sm" aria-label={`Excluir ${produto.nome}`} onClick={aoExcluir}>
        <Trash2 />
      </Button>
    </li>
  )
}

/** Criar (sem `produto`) ou editar nome e preço. Enter salva, Esc cancela. */
function LinhaProdutoForm({ produto, aoFechar }: { produto?: Produto; aoFechar: () => void }) {
  const [nome, setNome] = useState(produto?.nome ?? '')
  const [preco, setPreco] = useState(produto ? valorParaEdicao(produto.preco) : '')
  const [erro, setErro] = useState<string | null>(null)
  const criar = useCriarProduto()
  const editar = useEditarProduto()
  const salvando = criar.isPending || editar.isPending
  const limpo = nome.trim()
  const titulo = produto ? `Editar produto ${produto.nome}` : 'Novo produto'

  function salvar(e: FormEvent) {
    e.preventDefault()
    if (!limpo) return setErro('Informe o nome.')
    const valor = lerValor(preco)
    if (valor === undefined) return setErro(ERRO_VALOR)
    if (valor === null) return setErro('Informe o preço.')
    setErro(null)
    const aoErrar = (e: unknown) =>
      setErro(e instanceof ApiError && e.codigo === 'nome_repetido' ? 'Já existe um produto ativo com esse nome.' : mensagemDeErro(e))
    if (!produto) {
      criar.mutate(
        { nome: limpo, preco: valor },
        {
          onSuccess: () => {
            toast.success('Produto criado')
            aoFechar()
          },
          onError: aoErrar,
        },
      )
      return
    }
    const corpo = {
      ...(limpo !== produto.nome ? { nome: limpo } : {}),
      ...(valor !== produto.preco ? { preco: valor } : {}),
    }
    if (Object.keys(corpo).length === 0) return aoFechar()
    editar.mutate(
      { id: produto.id, ...corpo },
      {
        onSuccess: () => {
          toast.success('Produto salvo')
          aoFechar()
        },
        onError: aoErrar,
      },
    )
  }

  return (
    <li className="bg-superficie-2 px-4 py-3">
      <form
        className="flex flex-col gap-2"
        aria-label={titulo}
        onSubmit={salvar}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            aoFechar()
          }
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Input
            autoFocus
            aria-label="Nome do produto"
            placeholder="Nome do produto"
            maxLength={120}
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            className="min-w-0 flex-1 basis-48"
          />
          <div className="relative w-36 shrink-0">
            <span aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[13px] text-texto-3">
              R$
            </span>
            <Input
              aria-label="Preço em reais"
              placeholder="0,00"
              inputMode="decimal"
              value={preco}
              onChange={(e) => setPreco(e.target.value)}
              className="pl-8 tabular-nums"
            />
          </div>
          <div className="flex shrink-0 gap-2">
            <Button variant="secundaria" tamanho="sm" onClick={aoFechar} disabled={salvando}>
              Cancelar
            </Button>
            <Button type="submit" tamanho="sm" carregando={salvando} disabled={!limpo}>
              {produto ? 'Salvar' : 'Criar'}
            </Button>
          </div>
        </div>
        {erro ? <AvisoErro texto={erro} /> : null}
      </form>
    </li>
  )
}

/** Confirmação de exclusão. Com 409 `produto_em_uso`, explica e troca a ação por "Arquivar". */
function ExcluirProdutoDialog({ produto, aoFechar }: { produto: Produto | null; aoFechar: () => void }) {
  const excluir = useExcluirProduto()
  const arquivar = useArquivarProduto()
  const [emUso, setEmUso] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const podeArquivar = emUso && produto && !produto.arquivado_em

  function fechar() {
    setEmUso(false)
    setErro(null)
    aoFechar()
  }

  return (
    <ConfirmarDialog
      aberto={Boolean(produto)}
      aoMudar={(v) => !v && fechar()}
      titulo={`Excluir ${produto?.nome ?? 'produto'}?`}
      descricao={emUso ? undefined : 'Sai do catálogo. Não dá para desfazer.'}
      rotuloConfirmar={podeArquivar ? 'Arquivar' : 'Excluir'}
      destrutivo={!podeArquivar}
      desabilitado={emUso && !podeArquivar}
      carregando={excluir.isPending || arquivar.isPending}
      aoConfirmar={() => {
        if (!produto) return
        if (podeArquivar) {
          arquivar.mutate(
            { id: produto.id, arquivado: true },
            {
              onSuccess: () => {
                toast.success('Produto arquivado')
                fechar()
              },
            },
          )
          return
        }
        setErro(null)
        excluir.mutate(produto.id, {
          onSuccess: () => {
            toast.success('Produto excluído')
            fechar()
          },
          onError: (e) => {
            if (e instanceof ApiError && e.codigo === 'produto_em_uso') setEmUso(true)
            else setErro(mensagemDeErro(e))
          },
        })
      }}
    >
      {emUso ? (
        <AvisoErro texto={produto?.arquivado_em ? 'Este produto está em negócios e não pode ser excluído.' : AVISO_EM_USO} />
      ) : erro ? (
        <AvisoErro texto={erro} />
      ) : null}
    </ConfirmarDialog>
  )
}
