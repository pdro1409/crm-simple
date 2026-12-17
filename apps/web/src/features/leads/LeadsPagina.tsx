import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { ArrowDownWideNarrow, Cake, CalendarDays, Search, SlidersHorizontal, Users, X } from 'lucide-react'
import { Cabecalho, EstadoErro, EstadoVazio } from '@/components/estado'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { useFotosLeads } from '@/lib/fotos-leads'
import { useMidiaQuery } from '@/lib/midia-query'
import { cn } from '@/lib/utils'
import { useEhAdmin, usePode } from '../auth/sessao'
import { useMapaMembros } from '../config/hooks'
import { useMapaConexoes } from '../conexoes/hooks'
import { useFunisDoAlcance, useMapaEtapas } from '../funil/hooks-funis'
import { useMapaTags, useTags } from '../tags/hooks'
import {
  FILTROS_INICIAIS,
  filtrosAtivos,
  filtrosDaUrl,
  ROTULO_ANIVERSARIO,
  ROTULO_ORDEM,
  ROTULO_PERIODO,
  rotuloContagem,
  rotuloIntervalo,
  totalPaginas,
  urlDosFiltros,
  type FiltroAniversario,
  type FiltrosLeads,
  type Ordem,
  type Periodo,
} from './filtros'
import { ExcluirLeadDialog } from './ExcluirLeadDialog'
import { PainelNegocioDaUrl } from '../negocios/PainelNegocio'
import { FichaLeadSheet } from './FichaLeadSheet'
import { useLeads } from './hooks'
import { CartoesLeads } from './CartoesLeads'
import { TabelaLeads, type AcoesLinha, type MapasLeads } from './TabelaLeads'

const TODOS = '__todos__'

export function LeadsPagina() {
  const [params, setParams] = useSearchParams()
  const { filtros, pagina } = useMemo(() => filtrosDaUrl(params), [params])
  const consulta = useLeads(filtros, pagina)
  const admin = useEhAdmin()
  // Abaixo de `md`, cartões no lugar da tabela e filtros num sheet.
  const celular = useMidiaQuery('(max-width: 767px)')
  const podeExcluir = usePode('leads.excluir')
  const [excluindo, setExcluindo] = useState<{ id: string; nome: string } | null>(null)
  const podeAtribuir = usePode('mensagens.ver')
  const acoes = useMemo<AcoesLinha>(
    () => ({ aoExcluir: podeExcluir ? (l, nome) => setExcluindo({ id: l.id, nome }) : undefined, podeAtribuir }),
    [podeExcluir, podeAtribuir],
  )
  const [clique, setClique] = useState<'anterior' | 'proxima' | null>(null)

  const mapas: MapasLeads = {
    tags: useMapaTags(),
    membros: useMapaMembros(),
    conexoes: useMapaConexoes(),
  }

  const irPara = useCallback(
    (f: FiltrosLeads, p: number) => setParams(urlDosFiltros(f, p), { replace: true }),
    [setParams],
  )
  // Ficha aberta: ?lead=<id> (também é o destino do link "Já existe um lead com este CPF").
  const leadAberto = params.get('lead')
  const abrirFicha = useCallback(
    (leadId: string | null) =>
      setParams((atual) => {
        const p = new URLSearchParams(atual)
        if (leadId) p.set('lead', leadId)
        else p.delete('lead')
        return p
      }),
    [setParams],
  )
  /** Mudar filtro sempre volta para a página 1. */
  const filtrar = useCallback(
    (parcial: Partial<FiltrosLeads>) => irPara({ ...filtros, ...parcial }, 1),
    [irPara, filtros],
  )

  const dados = consulta.data
  const fotos = useFotosLeads((dados?.itens ?? []).map((l) => l.foto_path))
  const total = dados?.total ?? 0
  const paginas = totalPaginas(total)

  // Página além do fim (leads saíram do filtro ou URL antiga): volta para a primeira.
  const foraDoFim = Boolean(dados?.foraDoFim) && !consulta.isPlaceholderData
  useEffect(() => {
    if (foraDoFim) irPara(filtros, 1)
  }, [foraDoFim, filtros, irPara])

  const trocando = consulta.isPlaceholderData && consulta.isFetching
  const primeiraCarga = consulta.isPending

  let conteudo
  if (consulta.isError && !dados) {
    conteudo = <EstadoErro texto="Não foi possível carregar os leads." aoTentar={() => void consulta.refetch()} />
  } else if (dados && dados.total === 0 && !dados.foraDoFim) {
    conteudo = filtrosAtivos(filtros) ? (
      <EstadoVazio
        icone={<Search />}
        titulo="Nenhum lead encontrado."
        acao={
          <Button variant="secundaria" tamanho="sm" onClick={() => irPara({ ...FILTROS_INICIAIS, ordem: filtros.ordem }, 1)}>
            Limpar filtros
          </Button>
        }
      />
    ) : (
      <EstadoVazio
        icone={<Users />}
        titulo="Nenhum lead ainda."
        texto="Leads são criados quando alguém manda mensagem para uma conexão."
      />
    )
  } else {
    conteudo = celular ? (
      <CartoesLeads
        itens={dados?.itens ?? []}
        mapas={{ ...mapas, fotos }}
        carregando={primeiraCarga}
        className={trocando ? 'opacity-60 transition-opacity' : undefined}
        aoAbrir={abrirFicha}
      />
    ) : (
      <TabelaLeads
        itens={dados?.itens ?? []}
        mapas={{ ...mapas, fotos }}
        carregando={primeiraCarga}
        acoes={acoes}
        className={trocando ? 'opacity-60 transition-opacity' : undefined}
        aoAbrir={abrirFicha}
        ordem={filtros.ordem}
        aoOrdenar={(ordem) => filtrar({ ordem })}
      />
    )
  }

  const mostrarRodape = primeiraCarga || (dados && dados.total > 0)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Cabecalho
        titulo="Leads"
        descricao={
          dados ? (
            <span aria-live="polite">{rotuloContagem(total, admin)}</span>
          ) : (
            <span aria-hidden className="inline-block h-3.5 w-28 animate-pulse rounded-[4px] bg-esqueleto align-middle" />
          )
        }
      />
      <BarraFiltros filtros={filtros} filtrar={filtrar} celular={celular} total={dados ? total : null} />
      <div
        aria-busy={primeiraCarga || trocando}
        className="min-h-0 flex-1 overflow-y-auto bg-superficie [&>[data-slot=table-container]]:h-full [&>[data-slot=table-container]]:overflow-auto"
      >
        {conteudo}
      </div>
      {mostrarRodape ? (
        <footer className="flex min-h-12 shrink-0 items-center justify-between gap-3 border-t border-borda bg-superficie px-4 py-2 md:px-5">
          <p className="text-[13px] tabular-nums text-texto-2">
            {dados ? (
              rotuloIntervalo(pagina, total)
            ) : (
              <span aria-hidden className="inline-block h-3.5 w-24 animate-pulse rounded-[4px] bg-esqueleto align-middle" />
            )}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="secundaria"
              tamanho="sm"
              disabled={!dados || pagina <= 1}
              carregando={trocando && clique === 'anterior'}
              onClick={() => {
                setClique('anterior')
                irPara(filtros, pagina - 1)
              }}
            >
              Anterior
            </Button>
            <Button
              variant="secundaria"
              tamanho="sm"
              disabled={!dados || pagina >= paginas}
              carregando={trocando && clique === 'proxima'}
              onClick={() => {
                setClique('proxima')
                irPara(filtros, pagina + 1)
              }}
            >
              Próxima
            </Button>
          </div>
        </footer>
      ) : null}
      <FichaLeadSheet leadId={leadAberto} aoFechar={() => abrirFicha(null)} />
      <PainelNegocioDaUrl />
      <ExcluirLeadDialog lead={excluindo} aoFechar={() => setExcluindo(null)} />
    </div>
  )
}

/** Filtros que contam no botão "Filtros" do celular (a ordem não é filtro, a busca fica à mostra). */
function contarFiltrosLeads(f: FiltrosLeads): number {
  return [f.funilId || f.etapaId, f.tagId, f.periodo !== 'todos', f.aniversario !== 'todos'].filter(Boolean).length
}

function BarraFiltros({
  filtros,
  filtrar,
  celular,
  total,
}: {
  filtros: FiltrosLeads
  filtrar: (p: Partial<FiltrosLeads>) => void
  /** Abaixo de `md`: só a busca e o botão "Filtros", que abre os seletores num sheet. */
  celular: boolean
  total: number | null
}) {
  const [painel, setPainel] = useState(false)
  const ativos = contarFiltrosLeads(filtros)
  const { data: funis = [] } = useFunisDoAlcance()
  const { data: tags = [] } = useTags()
  const mapaEtapas = useMapaEtapas()

  // Busca com debounce: o texto é local e vai para a URL 300 ms depois de parar de digitar.
  const [texto, setTexto] = useState(filtros.busca)
  const [buscaAplicada, setBuscaAplicada] = useState(filtros.busca)
  if (buscaAplicada !== filtros.busca) {
    // A URL mudou por fora (ex.: "Limpar filtros", voltar do navegador).
    setBuscaAplicada(filtros.busca)
    setTexto(filtros.busca)
  }
  useEffect(() => {
    if (texto === buscaAplicada) return
    const t = setTimeout(() => {
      setBuscaAplicada(texto)
      filtrar({ busca: texto })
    }, 300)
    return () => clearTimeout(t)
  }, [texto, buscaAplicada, filtrar])

  const valorFunil = filtros.etapaId ? `e:${filtros.etapaId}` : filtros.funilId ? `f:${filtros.funilId}` : TODOS
  const etapa = filtros.etapaId ? mapaEtapas.get(filtros.etapaId) : undefined
  const funil = filtros.funilId ? funis.find((f) => f.id === filtros.funilId) : undefined
  const rotuloFunil = etapa ? `${etapa.funil.nome} · ${etapa.nome}` : funil ? funil.nome : 'Todos os funis'

  const busca = (
    <div className="relative min-w-0 flex-1 md:w-64 md:flex-none">
      <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-texto-3" />
      <input
        type="search"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        placeholder="Nome, telefone, e-mail ou CPF"
        aria-label="Buscar por nome, telefone, e-mail ou CPF"
        className="h-8 w-full rounded-ui border border-borda bg-superficie-2 pl-8 pr-8 text-[13px] placeholder:text-texto-3 focus-visible:border-primaria-traco focus-visible:bg-superficie focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-primaria/15 pointer-coarse:h-11 pointer-coarse:text-base [&::-webkit-search-cancel-button]:hidden"
      />
      {texto ? (
        <button
          type="button"
          aria-label="Limpar busca"
          onClick={() => {
            setTexto('')
            setBuscaAplicada('')
            filtrar({ busca: '' })
          }}
          className="absolute right-1 top-1/2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-[6px] text-texto-3 hover:bg-hover pointer-coarse:size-9"
        >
          <X className="size-3.5" />
        </button>
      ) : null}
    </div>
  )

  // No sheet do celular, um seletor por linha e com 44 px; no desktop, a barra compacta de 32 px.
  const classeSeletor = celular ? 'h-11 w-full text-sm' : 'h-8 text-[13px]'

  const seletores = (
    <>
      <Select
        value={valorFunil}
        onValueChange={(v) => {
          if (v === TODOS) filtrar({ funilId: null, etapaId: null })
          else if (v.startsWith('f:')) filtrar({ funilId: v.slice(2), etapaId: null })
          else filtrar({ funilId: null, etapaId: v.slice(2) })
        }}
      >
        <SelectTrigger aria-label="Filtrar por negócio no funil ou etapa" className={cn(classeSeletor, 'md:w-52')}>
          <SelectValue>{rotuloFunil}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={TODOS}>Todos os funis</SelectItem>
          {funis.map((f) => (
            <SelectGroup key={f.id}>
              <SelectSeparator />
              <SelectLabel>{f.nome}</SelectLabel>
              <SelectItem value={`f:${f.id}`}>Funil inteiro</SelectItem>
              {f.etapas.map((e) => (
                <SelectItem key={e.id} value={`e:${e.id}`} className="pl-4">
                  {e.nome}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>

      <Select value={filtros.tagId ?? TODOS} onValueChange={(v) => filtrar({ tagId: v === TODOS ? null : v })}>
        <SelectTrigger aria-label="Filtrar por tag" className={cn(classeSeletor, 'md:w-40')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={TODOS}>Todas as tags</SelectItem>
          {tags.map((t) => (
            <SelectItem key={t.id} value={t.id}>
              {t.nome}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={filtros.periodo} onValueChange={(v) => filtrar({ periodo: v as Periodo })}>
        <SelectTrigger aria-label="Período de cadastro" className={cn(classeSeletor, 'md:w-44')}>
          <span className="flex min-w-0 items-center gap-1.5">
            <CalendarDays aria-hidden className="size-4 shrink-0 text-texto-3" />
            <SelectValue />
          </span>
        </SelectTrigger>
        <SelectContent>
          {(Object.keys(ROTULO_PERIODO) as Periodo[]).map((p) => (
            <SelectItem key={p} value={p}>
              {ROTULO_PERIODO[p]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={filtros.aniversario} onValueChange={(v) => filtrar({ aniversario: v as FiltroAniversario })}>
        <SelectTrigger aria-label="Aniversariantes" className={cn(classeSeletor, 'md:w-56')}>
          <span className="flex min-w-0 items-center gap-1.5">
            <Cake aria-hidden className="size-4 shrink-0 text-texto-3" />
            <SelectValue />
          </span>
        </SelectTrigger>
        <SelectContent>
          {(Object.keys(ROTULO_ANIVERSARIO) as FiltroAniversario[]).map((a) => (
            <SelectItem key={a} value={a}>
              {ROTULO_ANIVERSARIO[a]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={filtros.ordem} onValueChange={(v) => filtrar({ ordem: v as Ordem })}>
        <SelectTrigger aria-label="Ordenar por" className={cn(classeSeletor, 'md:ml-auto md:w-48')}>
          <span className="flex min-w-0 items-center gap-1.5">
            <ArrowDownWideNarrow aria-hidden className="size-4 shrink-0 text-texto-3" />
            <SelectValue />
          </span>
        </SelectTrigger>
        <SelectContent align="end">
          {(Object.keys(ROTULO_ORDEM) as Ordem[]).map((o) => (
            <SelectItem key={o} value={o}>
              {ROTULO_ORDEM[o]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </>
  )

  if (!celular) {
    return (
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-borda bg-superficie px-5 py-2.5">
        {busca}
        {seletores}
      </div>
    )
  }

  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-borda bg-superficie px-4 py-2.5">
      {busca}
      <Button
        tamanho="sm"
        onClick={() => setPainel(true)}
        className="bg-texto text-superficie hover:bg-texto/85"
        aria-label={ativos ? `Filtros, ${ativos} ${ativos === 1 ? 'ativo' : 'ativos'}` : 'Filtros'}
      >
        <SlidersHorizontal /> Filtros
        {ativos ? (
          <span className="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-[4px] bg-superficie px-1 text-[11px] font-semibold tabular-nums text-texto">
            {ativos}
          </span>
        ) : null}
      </Button>
      <Sheet open={painel} onOpenChange={setPainel}>
        <SheetContent side="bottom" className="max-h-[85dvh] gap-0 rounded-t-cartao">
          <SheetHeader className="border-b border-borda px-5 py-4 pr-14">
            <SheetTitle className="text-base">Filtros</SheetTitle>
            <SheetDescription className="text-[13px] text-texto-2">Aplicados na hora à lista.</SheetDescription>
          </SheetHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">{seletores}</div>
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-borda px-5 py-3">
            <Button
              variant="secundaria"
              disabled={ativos === 0}
              onClick={() => filtrar({ funilId: null, etapaId: null, tagId: null, periodo: 'todos', aniversario: 'todos' })}
            >
              Limpar
            </Button>
            <Button onClick={() => setPainel(false)}>
              {total === null ? 'Ver leads' : `Ver ${total} ${total === 1 ? 'lead' : 'leads'}`}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}
