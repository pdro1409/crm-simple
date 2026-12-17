import { useEffect, useMemo, useRef, type KeyboardEvent, type SyntheticEvent } from 'react'
import { Briefcase, MoreHorizontal, SearchX, Trash2 } from 'lucide-react'
import { EstadoErro, EstadoVazio } from '@/components/estado'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useFotosLeads } from '@/lib/fotos-leads'
import { formatarTelefone, nomeOuTelefone, tempoRelativo } from '@/lib/formato'
import { useMidiaQuery } from '@/lib/midia-query'
import type { Etapa, Membro, Tag } from '@/lib/tipos'
import { cn, deduplicarPorId } from '@/lib/utils'
import { useMapaMembros } from '../config/hooks'
import { dataCadastro, formatarNumero } from '../leads/filtros'
import { PilulaSituacao } from '../negocios/componentes'
import { formatarBRL, tituloDoNegocio } from '../negocios/formato'
import { ListaTags } from '../tags/componentes'
import { useMapaTags } from '../tags/hooks'
import { temFiltro, type FiltrosQuadro, type OrdemQuadro } from './filtros-funil'
import { conversaMaisRecente, useNegociosTabela, type LinhaNegocioTabela } from './hooks-quadro'
import { PilulaEtapa } from './PilulaEtapa'

/** O que a linha oferece além de abrir o painel do negócio. */
export type AcoesLinhaNegocio = {
  /** `negocios.excluir`: coluna de ações com "Excluir negócio". */
  aoExcluir?: (negocio: LinhaNegocioTabela, titulo: string) => void
}

type Mapas = {
  etapas: Map<string, Etapa>
  tags: Map<string, Tag>
  membros: Map<string, Pick<Membro, 'usuario_id' | 'nome'>>
  fotos: Map<string, string>
}

/** Larguras fixas: a linha não muda de tamanho entre páginas. O negócio ocupa o resto. */
const COLUNAS: { rotulo: string; classe: string }[] = [
  { rotulo: 'Negócio', classe: '' },
  { rotulo: 'Valor', classe: 'w-[124px] text-right' },
  { rotulo: 'Etapa', classe: 'w-[168px]' },
  { rotulo: 'Situação', classe: 'w-[96px]' },
  { rotulo: 'Tags', classe: 'w-[160px]' },
  { rotulo: 'Responsável', classe: 'w-[132px]' },
  { rotulo: 'Última mensagem', classe: 'w-[124px]' },
  { rotulo: 'Criado em', classe: 'w-[104px]' },
]

const VAZIO = <span className="text-texto-3">—</span>

const parar = (e: SyntheticEvent) => e.stopPropagation()

/**
 * Visão Tabela: os negócios do funil aberto (tabela no desktop, cartões no celular), com a mesma busca, filtros,
 * situação, intervalo e ordem do quadro e a etapa em pílula. Clicar abre o painel do negócio. Paginação infinita: a próxima
 * página carrega quando o fim da lista aparece (ou pelo botão).
 */
export function TabelaFunil({
  funilId,
  etapas,
  filtros,
  ordem,
  acoes,
  aoAbrir,
  aoTotal,
  aoLimparFiltros,
}: {
  funilId: string
  /** Etapas do funil (pílula e situação de cada linha; filtro de situação). */
  etapas: Etapa[]
  filtros: FiltrosQuadro
  ordem: OrdemQuadro
  acoes: AcoesLinhaNegocio
  /** Abre o painel do negócio. */
  aoAbrir: (negocioId: string) => void
  /** Total com os filtros (para o "N de M negócios"); `null` enquanto carrega. */
  aoTotal: (total: number | null) => void
  aoLimparFiltros: () => void
}) {
  const consulta = useNegociosTabela(funilId, etapas, filtros, ordem)
  const celular = useMidiaQuery('(max-width: 767px)')
  const itens = useMemo(() => deduplicarPorId(consulta.data?.pages.flatMap((p) => p.itens) ?? []), [consulta.data])
  const fotos = useFotosLeads(itens.map((n) => n.lead.foto_path))
  const mapaEtapas = useMemo(() => new Map(etapas.map((e) => [e.id, e])), [etapas])
  const mapas: Mapas = { etapas: mapaEtapas, tags: useMapaTags(), membros: useMapaMembros(), fotos }
  const total = consulta.data?.pages[0]?.total ?? null
  const confirmado = consulta.isPlaceholderData || consulta.isError ? null : total

  useEffect(() => {
    aoTotal(confirmado)
  }, [aoTotal, confirmado])

  // Fim da lista visível → próxima página.
  const fim = useRef<HTMLDivElement>(null)
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = consulta
  useEffect(() => {
    const el = fim.current
    if (!el || !hasNextPage || typeof IntersectionObserver === 'undefined') return
    const obs = new IntersectionObserver(
      (entradas) => {
        if (entradas.some((e) => e.isIntersecting) && !isFetchingNextPage) void fetchNextPage()
      },
      { rootMargin: '200px' },
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])

  if (consulta.isError && !consulta.data) {
    return <EstadoErro texto="Não foi possível carregar os negócios." aoTentar={() => void consulta.refetch()} />
  }
  if (consulta.data && total === 0) {
    return temFiltro(filtros) ? (
      <EstadoVazio
        icone={<SearchX />}
        titulo="Nenhum negócio encontrado"
        acao={
          <Button variant="secundaria" tamanho="sm" onClick={aoLimparFiltros}>
            Limpar filtros
          </Button>
        }
      />
    ) : (
      <EstadoVazio
        icone={<Briefcase />}
        titulo="Nenhum negócio neste funil"
        texto="Entram aqui com a mensagem de um lead novo ou pelo “Novo negócio”."
      />
    )
  }

  const trocando = consulta.isPlaceholderData && consulta.isFetching
  const restantes = total !== null ? Math.max(0, total - itens.length) : null
  const carregando = consulta.isPending

  return (
    <div
      aria-busy={carregando || trocando}
      className="h-full overflow-auto bg-superficie [&>[data-slot=table-container]]:overflow-visible"
    >
      {celular ? (
        <CartoesNegocios itens={itens} mapas={mapas} carregando={carregando} aoAbrir={aoAbrir} trocando={trocando} />
      ) : (
        <Table className={cn('min-w-[1180px] table-fixed text-[13px]', trocando && 'opacity-60 transition-opacity')}>
          <TableHeader className="sticky top-0 z-10 bg-superficie-2 shadow-[inset_0_-1px_0_var(--color-borda)] [&_tr]:border-b-0">
            <TableRow className="hover:bg-transparent">
              {COLUNAS.map((c, i) => (
                <TableHead key={c.rotulo} scope="col" className={cn('h-9 text-xs font-medium text-texto-2', c.classe, i === 0 && 'pl-5')}>
                  {c.rotulo}
                </TableHead>
              ))}
              {acoes.aoExcluir ? (
                <TableHead scope="col" className="h-9 w-12">
                  <span className="sr-only">Ações</span>
                </TableHead>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {carregando
              ? Array.from({ length: 10 }, (_, i) => <LinhaEsqueleto key={i} comAcoes={Boolean(acoes.aoExcluir)} />)
              : itens.map((n) => <LinhaNegocio key={n.id} negocio={n} mapas={mapas} acoes={acoes} aoAbrir={aoAbrir} />)}
          </TableBody>
        </Table>
      )}
      <div ref={fim} className="flex justify-center px-4 py-3">
        {hasNextPage ? (
          <Button variant="secundaria" tamanho="sm" carregando={isFetchingNextPage} onClick={() => void fetchNextPage()}>
            {restantes ? `Carregar mais (${formatarNumero(restantes)} restantes)` : 'Carregar mais'}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

function dadosDaLinha(n: LinhaNegocioTabela, mapas: Mapas) {
  const lead = n.lead
  const nomeLead = nomeOuTelefone(lead.nome, lead.telefone)
  const titulo = tituloDoNegocio(n.titulo, lead)
  const temTitulo = Boolean(n.titulo?.trim())
  const conversa = conversaMaisRecente(lead)
  return {
    nomeLead,
    titulo,
    // Com título: o lead embaixo. Sem título (o nome do lead já é o título): o telefone, se o lead tem nome.
    subtitulo: temTitulo ? nomeLead : lead.nome?.trim() ? formatarTelefone(lead.telefone) : null,
    etapa: mapas.etapas.get(n.etapa_id),
    tags: lead.lead_tags.map((t) => mapas.tags.get(t.tag_id)).filter((t): t is Tag => Boolean(t)),
    responsavel: conversa?.responsavel_id ? mapas.membros.get(conversa.responsavel_id) : undefined,
    foto: lead.foto_path ? (mapas.fotos.get(lead.foto_path) ?? null) : null,
    ultimo: n.ultima_mensagem_em ?? lead.ultima_mensagem_em,
  }
}

function LinhaNegocio({
  negocio: n,
  mapas,
  acoes,
  aoAbrir,
}: {
  negocio: LinhaNegocioTabela
  mapas: Mapas
  acoes: AcoesLinhaNegocio
  aoAbrir: (negocioId: string) => void
}) {
  const d = dadosDaLinha(n, mapas)

  function aoTeclar(e: KeyboardEvent<HTMLTableRowElement>) {
    if (e.key === 'Enter') {
      e.preventDefault()
      aoAbrir(n.id)
    }
  }

  return (
    <TableRow
      onClick={() => aoAbrir(n.id)}
      onKeyDown={aoTeclar}
      tabIndex={0}
      aria-label={`Abrir negócio ${d.titulo}`}
      className="h-[52px] cursor-pointer border-borda hover:bg-hover focus-visible:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primaria-traco"
    >
      <TableCell className="pl-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar nome={d.nomeLead} semente={n.lead.id} src={d.foto} className="size-8 text-[11px]" />
          <div className="min-w-0">
            <span className="flex min-w-0 items-baseline gap-1.5">
              <span className="truncate font-medium text-texto" title={d.titulo}>
                {d.titulo}
              </span>
              {n.numero !== undefined ? (
                <span className="shrink-0 text-xs tabular-nums text-texto-3">#{n.numero}</span>
              ) : null}
            </span>
            {d.subtitulo ? (
              <span className="block truncate text-xs text-texto-3" title={d.subtitulo}>
                {d.subtitulo}
              </span>
            ) : null}
          </div>
        </div>
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {n.valor !== null ? (
          <span className="block truncate" title={formatarBRL(n.valor)} data-valor>
            {formatarBRL(n.valor)}
          </span>
        ) : (
          VAZIO
        )}
      </TableCell>
      <TableCell>{d.etapa ? <PilulaEtapa etapa={d.etapa} /> : VAZIO}</TableCell>
      <TableCell>{d.etapa ? <PilulaSituacao tipo={d.etapa.tipo} /> : VAZIO}</TableCell>
      <TableCell>
        {d.tags.length ? (
          <div className="overflow-hidden [&>div]:flex-nowrap">
            <ListaTags tags={d.tags} max={2} />
          </div>
        ) : (
          VAZIO
        )}
      </TableCell>
      <TableCell>
        <span className="block truncate" title={d.responsavel?.nome}>
          {d.responsavel?.nome ?? VAZIO}
        </span>
      </TableCell>
      <TableCell className="tabular-nums text-texto-2">{d.ultimo ? tempoRelativo(d.ultimo) : VAZIO}</TableCell>
      <TableCell className="tabular-nums text-texto-2">{n.criado_em ? dataCadastro(n.criado_em) : VAZIO}</TableCell>
      {acoes.aoExcluir ? (
        <TableCell className="pr-3" onClick={parar} onKeyDown={parar}>
          <Menu>
            <MenuTrigger asChild>
              <Button variant="fantasma" tamanho="icone-sm" aria-label={`Ações de ${d.titulo}`}>
                <MoreHorizontal />
              </Button>
            </MenuTrigger>
            <MenuContent align="end" className="w-48">
              <MenuItem destrutivo onSelect={() => acoes.aoExcluir?.(n, d.titulo)}>
                <Trash2 /> Excluir negócio
              </MenuItem>
            </MenuContent>
          </Menu>
        </TableCell>
      ) : null}
    </TableRow>
  )
}

/** Celular: um cartão por negócio (título, lead, valor, etapa). Tocar abre o painel do negócio. */
function CartoesNegocios({
  itens,
  mapas,
  carregando,
  trocando,
  aoAbrir,
}: {
  itens: LinhaNegocioTabela[]
  mapas: Mapas
  carregando: boolean
  trocando: boolean
  aoAbrir: (negocioId: string) => void
}) {
  if (carregando) {
    return (
      <ul className="divide-y divide-borda" aria-label="Carregando negócios">
        {Array.from({ length: 8 }, (_, i) => (
          <li key={i} className="flex items-center gap-3 px-4 py-3">
            <Skeleton className="size-10 rounded-full" />
            <div className="flex flex-1 flex-col gap-1.5">
              <Skeleton className="h-3.5 w-40" />
              <Skeleton className="h-3 w-28" />
            </div>
          </li>
        ))}
      </ul>
    )
  }
  return (
    <ul className={cn('divide-y divide-borda', trocando && 'opacity-60 transition-opacity')} aria-label="Negócios">
      {itens.map((n) => {
        const d = dadosDaLinha(n, mapas)
        return (
          <li key={n.id}>
            <button
              type="button"
              onClick={() => aoAbrir(n.id)}
              aria-label={`Abrir negócio ${d.titulo}`}
              className="flex min-h-16 w-full items-start gap-3 px-4 py-3 text-left hover:bg-hover focus-visible:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primaria-traco"
            >
              <Avatar nome={d.nomeLead} semente={n.lead.id} src={d.foto} className="mt-0.5 size-10 text-xs" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="line-clamp-2 min-w-0 break-words text-[15px] font-medium leading-5 text-texto">{d.titulo}</span>
                {d.subtitulo ? <span className="truncate text-[13px] text-texto-2">{d.subtitulo}</span> : null}
                {n.valor !== null ? (
                  <span className="text-[13px] font-semibold tabular-nums text-texto">{formatarBRL(n.valor)}</span>
                ) : null}
                {d.etapa ? (
                  <span className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5">
                    <PilulaEtapa etapa={d.etapa} />
                  </span>
                ) : null}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}

const LARGURAS_ESQUELETO = ['w-16', 'w-24', 'w-14', 'w-20', 'w-16', 'w-12', 'w-16'] as const

function LinhaEsqueleto({ comAcoes }: { comAcoes: boolean }) {
  return (
    <TableRow className="h-[52px] border-borda hover:bg-transparent">
      <TableCell className="pl-5">
        <div className="flex items-center gap-2.5">
          <Skeleton className="size-8 rounded-full" />
          <Skeleton className="h-3.5 w-36" />
        </div>
      </TableCell>
      {LARGURAS_ESQUELETO.map((w, i) => (
        <TableCell key={i}>
          <Skeleton className={cn('h-3.5', w, i === 0 && 'ml-auto')} />
        </TableCell>
      ))}
      {comAcoes ? <TableCell /> : null}
    </TableRow>
  )
}
