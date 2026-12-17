import { useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Download, FileText, MessageCircle, MoreHorizontal, Pencil, Trash2, Upload, X } from 'lucide-react'
import { toast } from 'sonner'
import { EstadoErro, EstadoVazio } from '@/components/estado'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/dropdown-menu'
import { AvisoErro } from '@/components/ui/input'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { mensagemDeErro } from '@/lib/api'
import { dataHora, descreverMovimento, formatarTelefone, nomeOuTelefone, tamanhoArquivo } from '@/lib/formato'
import { useFotoLead } from '@/lib/fotos-leads'
import type { NegocioArquivo } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { usePode } from '../auth/sessao'
import { useMapaMembros } from '../config/hooks'
import { CampoEditavel } from '../ficha/CampoEditavel'
import { useFunis, useFunisDoAlcance } from '../funil/hooks-funis'
import { useCardNegocioTempoReal } from '../funil/tempo-real-card'
import { conversaMaisRecente } from '../leads/filtros'
import { BlocoRecolhivel } from '../mensagens/BlocoRecolhivel'
import { useConversasDoLead } from '../mensagens/hooks-iniciar'
import { AtividadesNegocio } from './AtividadesNegocio'
import { CamposNegocio } from './CamposNegocio'
import { BolinhaEtapa, PilulaSituacao, SeletorEtapa } from './componentes'
import { useLocalizarEtapa } from './etapas'
import { ExcluirNegocioDialog } from './ExcluirNegocioDialog'
import { ProdutosNegocio } from './ProdutosNegocio'
import { ERRO_VALOR, formatarBRL, lerValor, tituloDoNegocio, valorParaEdicao } from './formato'
import {
  ACCEPT_ARQUIVOS,
  baixarArquivoNegocio,
  erroDoArquivo,
  useApagarArquivo,
  useArquivosNegocio,
  useEditarNegocio,
  useEnviarArquivo,
  useMoverNegocio,
  useMovimentosNegocio,
  useNegocio,
  useNegocioNaUrl,
  useRenomearArquivo,
  type NegocioDetalhe,
} from './hooks'

/** Painel do negócio aberto pela URL (`?negocio=<id>`). Montado no Funil, em Leads e em Mensagens. */
export function PainelNegocioDaUrl() {
  const [negocioId, abrir] = useNegocioNaUrl()
  return <PainelNegocio negocioId={negocioId} aoFechar={() => abrir(null)} />
}

/** Painel lateral do negócio (tela cheia no celular): dados, lead, arquivos e histórico. */
export function PainelNegocio({ negocioId, aoFechar }: { negocioId: string | null; aoFechar: () => void }) {
  return (
    <Sheet open={Boolean(negocioId)} onOpenChange={(aberto) => !aberto && aoFechar()}>
      <SheetContent showCloseButton={false} className="w-full gap-0 p-0 sm:max-w-[440px]">
        <div className="flex h-14 shrink-0 items-center gap-1 border-b border-borda px-2">
          <SheetTitle className="flex-1 px-2 text-[15px] font-semibold">Negócio</SheetTitle>
          <SheetDescription className="sr-only">Valor, etapa, lead, arquivos e histórico do negócio.</SheetDescription>
          <Button variant="fantasma" tamanho="icone-sm" aria-label="Fechar painel" onClick={aoFechar}>
            <X />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
          {negocioId ? <ConteudoNegocio key={negocioId} negocioId={negocioId} aoFechar={aoFechar} /> : null}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function ConteudoNegocio({ negocioId, aoFechar }: { negocioId: string; aoFechar: () => void }) {
  const consulta = useNegocio(negocioId)
  // Itens, atividades e campos mudados por outras pessoas (as colunas do quadro ficam com o Funil).
  useCardNegocioTempoReal({ quadro: false })
  const podeExcluir = usePode('negocios.excluir')
  const [excluindo, setExcluindo] = useState(false)
  if (consulta.isPending) return <PainelCarregando />
  if (consulta.isError) {
    return <EstadoErro texto="Não foi possível carregar o negócio." aoTentar={() => void consulta.refetch()} />
  }
  const n = consulta.data
  if (!n) {
    return (
      <EstadoVazio
        titulo="Negócio não encontrado"
        texto="Pode ter sido excluído."
        acao={
          <Button variant="secundaria" tamanho="sm" onClick={aoFechar}>
            Fechar
          </Button>
        }
      />
    )
  }
  const titulo = tituloDoNegocio(n.titulo, n.lead)
  return (
    <div className="min-w-0">
      <CabecalhoNegocio negocio={n} />
      <BlocoLead negocio={n} />
      <BlocosDoCard negocio={n} />
      <BlocoArquivos negocioId={n.id} />
      <BlocoHistorico negocioId={n.id} />
      {podeExcluir ? (
        <div className="px-5 py-4">
          <Button variant="perigo-fantasma" tamanho="sm" onClick={() => setExcluindo(true)}>
            <Trash2 /> Excluir negócio
          </Button>
          <ExcluirNegocioDialog
            negocio={excluindo ? { id: n.id, titulo } : null}
            aoFechar={() => setExcluindo(false)}
            aoExcluir={aoFechar}
          />
        </div>
      ) : null}
    </div>
  )
}

function PainelCarregando() {
  return (
    <div aria-busy="true" aria-label="Carregando negócio" className="flex flex-col gap-3 px-5 py-4">
      <Skeleton className="h-6 w-3/4" />
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  )
}

function Linha({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[72px_1fr] items-center gap-3 max-[360px]:grid-cols-1 max-[360px]:gap-1">
      <span className="text-[13px] text-texto-2">{rotulo}</span>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

function CabecalhoNegocio({ negocio: n }: { negocio: NegocioDetalhe }) {
  const podeEditar = usePode('negocios.editar')
  const podeMover = usePode('funil.mover')
  const editar = useEditarNegocio()
  const mover = useMoverNegocio()
  const { data: funis = [] } = useFunis()
  // Destinos do "mover": os funis do alcance do cargo e o funil atual do negócio (a API recusa os outros).
  const { data: destinos = [] } = useFunisDoAlcance(n.funil_id)
  const etapas = useLocalizarEtapa(funis)
  const etapa = etapas.get(n.etapa_id)

  return (
    <div className="flex flex-col gap-3 border-b border-borda px-5 py-4">
      <div className="flex min-w-0 items-start gap-2">
        <h2 className="min-w-0 flex-1 break-words text-lg font-semibold leading-7 tracking-tight">
          {tituloDoNegocio(n.titulo, n.lead)}
        </h2>
        {typeof n.numero === 'number' ? (
          <span className="mt-1 shrink-0 text-sm tabular-nums text-texto-3" data-numero>
            #{n.numero}
          </span>
        ) : null}
        {etapa ? <PilulaSituacao tipo={etapa.tipo} className="mt-1.5" /> : null}
      </div>
      <Linha rotulo="Título">
        <CampoEditavel
          rotulo="Título"
          valor={n.titulo}
          vazio="Adicionar título"
          maxLength={120}
          somenteLeitura={!podeEditar}
          aoSalvar={(t) => editar.mutateAsync({ id: n.id, titulo: t.trim() || null })}
        />
      </Linha>
      <Linha rotulo="Valor">
        <CampoEditavel
          rotulo="Valor"
          valor={n.valor === null ? null : String(n.valor)}
          vazio="Adicionar valor"
          exibir={() => <span className="tabular-nums">{formatarBRL(n.valor ?? 0)}</span>}
          valorInicial={valorParaEdicao(n.valor)}
          inputMode="decimal"
          placeholder="0,00"
          somenteLeitura={!podeEditar}
          validar={(t) => (lerValor(t) === undefined ? ERRO_VALOR : null)}
          aoSalvar={(t) => editar.mutateAsync({ id: n.id, valor: lerValor(t) ?? null })}
        />
      </Linha>
      <Linha rotulo="Etapa">
        <div className="flex min-w-0 flex-col gap-1">
          <SeletorEtapa
            funis={destinos}
            valor={n.etapa_id}
            desabilitado={!podeMover || mover.isPending}
            rotulo="Mover para etapa"
            className="h-9"
            aoMudar={(etapaId) => {
              if (etapaId === n.etapa_id) return
              const destino = etapas.get(etapaId)
              mover.mutate(
                { id: n.id, etapaId },
                {
                  onSuccess: () =>
                    toast.success(destino ? `Negócio movido para ${destino.funil.nome} · ${destino.nome}` : 'Negócio movido'),
                  onError: (e) => toast.error(mensagemDeErro(e)),
                },
              )
            }}
          />
          {etapa ? <span className="truncate text-xs text-texto-3">{etapa.funil.nome}</span> : null}
        </div>
      </Linha>
    </div>
  )
}

function BlocoLead({ negocio: n }: { negocio: NegocioDetalhe }) {
  const lead = n.lead
  const podeAbrir = usePode('mensagens.ver')
  const podeVerLeads = usePode('leads.ver')
  const conversas = useConversasDoLead(podeAbrir ? n.lead_id : undefined)
  const foto = useFotoLead(lead?.foto_path)
  // A conversa mais recente do lead (a consulta já vem ordenada; conferido aqui para não depender da ordem).
  const conversa = conversaMaisRecente(conversas.data ?? [])
  if (!lead) return null
  const nome = nomeOuTelefone(lead.nome, lead.telefone)
  return (
    <BlocoRecolhivel titulo="Lead">
      <div className="flex min-w-0 items-center gap-3">
        <Avatar nome={nome} semente={lead.id} src={foto} className="size-10 text-xs" />
        <div className="min-w-0 flex-1">
          {podeVerLeads ? (
            <Link
              to={`/leads?lead=${lead.id}`}
              className="block truncate text-sm font-medium text-texto hover:underline focus-visible:outline-2 focus-visible:outline-foco"
            >
              {nome}
            </Link>
          ) : (
            <span className="block truncate text-sm font-medium">{nome}</span>
          )}
          {lead.nome?.trim() ? (
            <span className="block text-xs tabular-nums text-texto-3">{formatarTelefone(lead.telefone)}</span>
          ) : null}
        </div>
      </div>
      {podeAbrir && conversa ? (
        <Button asChild variant="secundaria" tamanho="sm" className="mt-3">
          <Link to={`/mensagens/${conversa.id}`}>
            <MessageCircle /> Abrir conversa
          </Link>
        </Button>
      ) : null}
    </BlocoRecolhivel>
  )
}

/* ---------- Produtos, atividades e campos (mesmos componentes dos popovers do card) ---------- */

function BlocosDoCard({ negocio: n }: { negocio: NegocioDetalhe }) {
  const podeEditar = usePode('negocios.editar')
  return (
    <>
      <BlocoRecolhivel titulo="Produtos">
        <ProdutosNegocio negocioId={n.id} valorManual={n.valor_manual ?? true} podeEditar={podeEditar} />
      </BlocoRecolhivel>
      <BlocoRecolhivel titulo="Atividades">
        <AtividadesNegocio negocioId={n.id} podeEditar={podeEditar} />
      </BlocoRecolhivel>
      <BlocoRecolhivel titulo="Campos adicionais">
        <CamposNegocio negocioId={n.id} funilId={n.funil_id} podeEditar={podeEditar} />
      </BlocoRecolhivel>
    </>
  )
}

/* ---------- Arquivos ---------- */

function BlocoArquivos({ negocioId }: { negocioId: string }) {
  const podeEditar = usePode('negocios.editar')
  const arquivos = useArquivosNegocio(negocioId)
  const enviar = useEnviarArquivo(negocioId)
  const input = useRef<HTMLInputElement>(null)
  const [erro, setErro] = useState<string | null>(null)
  const [sobre, setSobre] = useState(false)
  const [enviando, setEnviando] = useState(0)
  const lista = arquivos.data ?? []

  async function enviarTodos(files: FileList | File[]) {
    setErro(null)
    for (const f of Array.from(files)) {
      const local = erroDoArquivo(f)
      if (local) {
        setErro(`${f.name}: ${local}`)
        continue
      }
      setEnviando((n) => n + 1)
      try {
        await enviar.mutateAsync(f)
      } catch (e) {
        setErro(`${f.name}: ${mensagemDeErro(e)}`)
      } finally {
        setEnviando((n) => n - 1)
      }
    }
  }

  const soltar = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setSobre(false)
    if (podeEditar && e.dataTransfer.files.length) void enviarTodos(e.dataTransfer.files)
  }

  return (
    <BlocoRecolhivel titulo="Arquivos" extra={lista.length > 0 ? lista.length : undefined}>
      <div
        data-testid="zona-arquivos"
        onDragOver={(e) => {
          if (!podeEditar) return
          e.preventDefault()
          setSobre(true)
        }}
        onDragLeave={() => setSobre(false)}
        onDrop={soltar}
        className={cn('flex flex-col gap-2 rounded-ui', sobre && 'outline-2 outline-offset-4 outline-dashed outline-primaria-traco')}
      >
        {podeEditar ? (
          <div className="flex flex-wrap items-center gap-2 rounded-ui border border-dashed border-borda-forte px-3 py-2.5">
            <Button variant="secundaria" tamanho="sm" onClick={() => input.current?.click()} carregando={enviando > 0}>
              <Upload /> Enviar arquivo
            </Button>
            <span className="text-xs text-texto-3">ou arraste aqui · até 20 MB</span>
            <input
              ref={input}
              type="file"
              multiple
              hidden
              accept={ACCEPT_ARQUIVOS}
              data-testid="input-arquivo"
              onChange={(e) => {
                if (e.target.files?.length) void enviarTodos(e.target.files)
                e.target.value = ''
              }}
            />
          </div>
        ) : null}
        {erro ? <AvisoErro texto={erro} /> : null}
        {arquivos.isPending ? (
          <Skeleton className="h-10" />
        ) : arquivos.isError ? (
          <p className="text-[13px] text-texto-3">Não foi possível carregar os arquivos.</p>
        ) : lista.length === 0 ? (
          <p className="text-[13px] text-texto-3">Sem arquivos</p>
        ) : (
          <ul className="flex flex-col">
            {lista.map((a) => (
              <ItemArquivo key={a.id} arquivo={a} podeEditar={podeEditar} />
            ))}
          </ul>
        )}
      </div>
    </BlocoRecolhivel>
  )
}

function ItemArquivo({ arquivo: a, podeEditar }: { arquivo: NegocioArquivo; podeEditar: boolean }) {
  const membros = useMapaMembros()
  const renomear = useRenomearArquivo()
  const apagar = useApagarArquivo()
  const [editando, setEditando] = useState(false)
  const [nome, setNome] = useState(a.nome)
  const [confirmando, setConfirmando] = useState(false)
  const [baixando, setBaixando] = useState(false)
  const quem = a.enviado_por ? (membros.get(a.enviado_por)?.nome ?? 'Ex-atendente') : null

  async function baixar() {
    setBaixando(true)
    try {
      await baixarArquivoNegocio(a)
    } catch {
      toast.error('Não foi possível baixar o arquivo.')
    } finally {
      setBaixando(false)
    }
  }

  function salvarNome() {
    const novo = nome.trim()
    if (!novo || novo === a.nome) {
      setNome(a.nome)
      setEditando(false)
      return
    }
    renomear.mutate(
      { id: a.id, nome: novo, negocioId: a.negocio_id },
      {
        onSuccess: () => setEditando(false),
        onError: (e) => toast.error(mensagemDeErro(e)),
      },
    )
  }

  function aoTeclar(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault()
      salvarNome()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setNome(a.nome)
      setEditando(false)
    }
  }

  return (
    <li className="flex min-w-0 items-center gap-2.5 border-b border-borda py-2 last:border-b-0">
      <span aria-hidden className="inline-flex size-8 shrink-0 items-center justify-center rounded-ui bg-hover text-texto-3">
        <FileText className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        {editando ? (
          <input
            autoFocus
            aria-label="Nome do arquivo"
            value={nome}
            maxLength={200}
            readOnly={renomear.isPending}
            onChange={(e) => setNome(e.target.value)}
            onBlur={salvarNome}
            onKeyDown={aoTeclar}
            className="h-8 w-full rounded-ui border border-primaria-traco bg-superficie px-2 text-sm outline-none ring-3 ring-primaria/15 pointer-coarse:h-11 pointer-coarse:text-base"
          />
        ) : (
          <button
            type="button"
            onClick={() => void baixar()}
            title={`Baixar ${a.nome}`}
            className="block max-w-full truncate text-left text-sm font-medium text-texto hover:underline focus-visible:outline-2 focus-visible:outline-foco"
          >
            {a.nome}
          </button>
        )}
        <p className="truncate text-xs tabular-nums text-texto-3">
          {[tamanhoArquivo(a.tamanho), dataHora(a.criado_em), quem].filter(Boolean).join(' · ')}
        </p>
      </div>
      {baixando || renomear.isPending ? <Spinner className="size-4" /> : null}
      <Menu>
        <MenuTrigger asChild>
          <Button variant="fantasma" tamanho="icone-sm" aria-label={`Ações de ${a.nome}`}>
            <MoreHorizontal />
          </Button>
        </MenuTrigger>
        <MenuContent align="end" className="w-44">
          <MenuItem onSelect={() => void baixar()}>
            <Download /> Baixar
          </MenuItem>
          {podeEditar ? (
            <>
              <MenuItem
                onSelect={() => {
                  setNome(a.nome)
                  setEditando(true)
                }}
              >
                <Pencil /> Renomear
              </MenuItem>
              <MenuSeparator />
              <MenuItem destrutivo onSelect={() => setConfirmando(true)}>
                <Trash2 /> Apagar
              </MenuItem>
            </>
          ) : null}
        </MenuContent>
      </Menu>
      <ConfirmarDialog
        aberto={confirmando}
        aoMudar={(v) => !v && !apagar.isPending && setConfirmando(false)}
        titulo={`Apagar ${a.nome}?`}
        descricao="O arquivo sai do negócio. Não dá para desfazer."
        rotuloConfirmar="Apagar arquivo"
        destrutivo
        carregando={apagar.isPending}
        aoConfirmar={() =>
          apagar.mutate(
            { id: a.id, negocioId: a.negocio_id },
            {
              onSuccess: () => {
                setConfirmando(false)
                toast.success('Arquivo apagado')
              },
              onError: (e) => toast.error(mensagemDeErro(e)),
            },
          )
        }
      />
    </li>
  )
}

/* ---------- Histórico ---------- */

const HISTORICO_INICIAL = 5

function BlocoHistorico({ negocioId }: { negocioId: string }) {
  const movimentos = useMovimentosNegocio(negocioId)
  const mapa = useMapaMembros()
  const { data: funis = [] } = useFunis()
  const etapas = useLocalizarEtapa(funis)
  const [todos, setTodos] = useState(false)
  const lista = movimentos.data ?? []
  const visiveis = todos ? lista : lista.slice(0, HISTORICO_INICIAL)
  return (
    <BlocoRecolhivel titulo="Histórico" extra={lista.length > 0 ? lista.length : undefined}>
      {movimentos.isPending ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
        </div>
      ) : movimentos.isError ? (
        <p className="text-[13px] text-texto-3">Não foi possível carregar o histórico.</p>
      ) : lista.length === 0 ? (
        <p className="text-[13px] text-texto-3">Sem movimentos ainda.</p>
      ) : (
        <>
          <ol className="relative flex flex-col gap-3 border-l border-borda pl-4">
            {visiveis.map((m, i) => {
              const etapa = m.para_etapa_id ? etapas.get(m.para_etapa_id) : undefined
              return (
                <li key={m.id} className="relative">
                  <span
                    aria-hidden
                    className={`absolute -left-[21px] top-1.5 size-2.5 rounded-full border-2 border-superficie ${i === 0 ? 'bg-primaria' : 'bg-borda-forte'}`}
                  />
                  <p className="flex items-center gap-1.5 text-[13px] leading-5">
                    {etapa ? <BolinhaEtapa etapa={etapa} /> : null}
                    <span className="min-w-0">{descreverMovimento(m, m.usuario_id ? mapa.get(m.usuario_id)?.nome : null)}</span>
                  </p>
                  <p className="text-[11px] tabular-nums text-texto-3">{dataHora(m.criado_em)}</p>
                </li>
              )
            })}
          </ol>
          {lista.length > HISTORICO_INICIAL ? (
            <Button variant="link" tamanho="sm" className="mt-3 text-[13px] pointer-coarse:min-h-11" onClick={() => setTodos((v) => !v)}>
              {todos ? 'Ver menos' : `Ver todos (${lista.length})`}
            </Button>
          ) : null}
        </>
      )}
    </BlocoRecolhivel>
  )
}
