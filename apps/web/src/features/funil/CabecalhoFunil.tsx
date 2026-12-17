import { useState, type ReactNode } from 'react'
import {
  ArrowDownUp,
  ChartBar,
  ChevronDown,
  Copy,
  EllipsisVertical,
  KanbanSquare,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Table,
  Trash2,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { ROTULO_ORDEM, ROTULO_VISAO, VISOES, type OrdemQuadro, type VisaoFunil } from './filtros-funil'
import { ItensOrdenacao, MenuOrdenacao } from './LinhaChips'
import { BotaoFiltros, CampoBusca } from './PainelFiltros'

const ICONE_VISAO: Record<VisaoFunil, typeof Table> = { quadro: KanbanSquare, tabela: Table, grafico: ChartBar }

export type AcoesCabecalho = {
  /** Só com `funis.gerenciar`. */
  aoEditar?: () => void
  aoDuplicar?: () => void
  aoExcluir?: () => void
  aoAtualizar: () => void
  atualizando: boolean
}

/** Grupo segmentado de 3 ícones: Quadro, Tabela, Gráfico. */
function SeletorVisao({ visao, aoMudar }: { visao: VisaoFunil; aoMudar: (v: VisaoFunil) => void }) {
  return (
    <div role="group" aria-label="Visão" className="inline-flex shrink-0 rounded-ui border border-borda bg-superficie p-0.5">
      {VISOES.map((v) => {
        const Icone = ICONE_VISAO[v]
        const ativa = v === visao
        return (
          <button
            key={v}
            type="button"
            aria-pressed={ativa}
            aria-label={ROTULO_VISAO[v]}
            title={ROTULO_VISAO[v]}
            onClick={() => aoMudar(v)}
            className={cn(
              'inline-flex size-8 items-center justify-center rounded-[6px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foco',
              ativa ? 'bg-primaria-suave text-primaria-traco' : 'text-texto-3 hover:bg-hover hover:text-texto',
            )}
          >
            <Icone className="size-4" aria-hidden />
          </button>
        )
      })}
    </div>
  )
}

/** Itens do ⋮ (Editar, Duplicar, Excluir só para quem gerencia; Atualizar para todos). */
function ItensFunil({ acoes }: { acoes: AcoesCabecalho }) {
  const gerencia = Boolean(acoes.aoEditar)
  return (
    <>
      {gerencia ? (
        <>
          <MenuItem onSelect={acoes.aoEditar}>
            <Settings2 /> Editar funil
          </MenuItem>
          <MenuItem onSelect={acoes.aoDuplicar}>
            <Copy /> Duplicar funil
          </MenuItem>
        </>
      ) : null}
      <MenuItem onSelect={acoes.aoAtualizar}>
        <RefreshCw className={cn(acoes.atualizando && 'animate-spin')} /> Atualizar
      </MenuItem>
      {gerencia ? (
        <>
          <MenuSeparator />
          <MenuItem destrutivo onSelect={acoes.aoExcluir}>
            <Trash2 /> Excluir funil
          </MenuItem>
        </>
      ) : null}
    </>
  )
}

/**
 * Cabeçalho do funil. Desktop: título em maiúsculas e descrição; à direita visão, "Pesquisar...",
 * Filtros, Ordenação e ⋮. Celular: o título é o botão que abre os pipelines; lupa que expande,
 * Filtros e ⋮ (com visão e ordenação dentro).
 */
export function CabecalhoFunil({
  nome,
  descricao,
  celular,
  aoAbrirPipelines,
  visao,
  aoVisao,
  busca,
  aoBusca,
  filtrosAtivos,
  aoAbrirFiltros,
  ordem,
  aoOrdem,
  acoes,
  aoNovoNegocio,
}: {
  nome: string
  descricao?: string | null
  celular: boolean
  /** Celular: abre o sheet de pipelines (o título vira o botão). */
  aoAbrirPipelines?: () => void
  visao: VisaoFunil
  aoVisao: (v: VisaoFunil) => void
  busca: string
  aoBusca: (v: string) => void
  filtrosAtivos: number
  aoAbrirFiltros: () => void
  ordem: OrdemQuadro
  aoOrdem: (o: OrdemQuadro) => void
  acoes: AcoesCabecalho
  /** `negocios.editar`: botão "Novo negócio" (no celular, ícone "+"). */
  aoNovoNegocio?: () => void
}) {
  const [buscaAberta, setBuscaAberta] = useState(false)

  if (celular) {
    const IconeVisao = ICONE_VISAO[visao]
    const mostrarBusca = buscaAberta || Boolean(busca)
    return (
      <header className="flex shrink-0 flex-col gap-1 bg-superficie px-3 pb-2 pt-3">
        <div className="flex min-w-0 items-center gap-1.5">
          {mostrarBusca ? (
            <>
              <CampoBusca
                valor={busca}
                aoMudar={aoBusca}
                autoFocus={buscaAberta}
                className="w-auto min-w-0 flex-1"
                aoSair={() => setBuscaAberta(false)}
              />
              <Button
                variant="fantasma"
                tamanho="icone-sm"
                aria-label="Fechar busca"
                onClick={() => {
                  setBuscaAberta(false)
                  aoBusca('')
                }}
              >
                <X />
              </Button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={aoAbrirPipelines}
                aria-label={`Pipeline ${nome}. Trocar pipeline`}
                className="flex min-h-11 min-w-0 flex-1 items-center gap-1 rounded-ui text-left focus-visible:outline-2 focus-visible:outline-foco"
              >
                <h1 className="truncate text-xl font-bold uppercase tracking-tight">{nome}</h1>
                <ChevronDown className="size-5 shrink-0 text-texto-3" aria-hidden />
              </button>
              <Button variant="fantasma" tamanho="icone-sm" aria-label="Pesquisar" onClick={() => setBuscaAberta(true)}>
                <Search />
              </Button>
            </>
          )}
          <BotaoFiltros ativos={filtrosAtivos} aoClicar={aoAbrirFiltros} />
          {aoNovoNegocio ? (
            <Button tamanho="icone-sm" aria-label="Novo negócio" title="Novo negócio" onClick={aoNovoNegocio}>
              <Plus />
            </Button>
          ) : null}
          <Menu>
            <MenuTrigger asChild>
              <Button variant="fantasma" tamanho="icone-sm" aria-label="Mais opções do funil">
                <EllipsisVertical />
              </Button>
            </MenuTrigger>
            <MenuContent className="w-56">
              <MenuSub>
                <MenuSubTrigger>
                  <IconeVisao />
                  Visão: {ROTULO_VISAO[visao]}
                </MenuSubTrigger>
                <MenuSubContent>
                  {VISOES.map((v) => {
                    const Icone = ICONE_VISAO[v]
                    return (
                      <MenuItem key={v} onSelect={() => aoVisao(v)} role="menuitemradio" aria-checked={v === visao}>
                        <Icone /> {ROTULO_VISAO[v]}
                      </MenuItem>
                    )
                  })}
                </MenuSubContent>
              </MenuSub>
              <MenuSub>
                <MenuSubTrigger>
                  <ArrowDownUp /> Ordenação
                </MenuSubTrigger>
                <MenuSubContent className="w-56">
                  <ItensOrdenacao ordem={ordem} aoMudar={aoOrdem} />
                </MenuSubContent>
              </MenuSub>
              <MenuSeparator />
              <ItensFunil acoes={acoes} />
            </MenuContent>
          </Menu>
        </div>
        {descricao && !mostrarBusca ? <p className="truncate text-[13px] text-texto-3">{descricao}</p> : null}
      </header>
    )
  }

  return (
    <header className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-3 bg-superficie px-4 pb-3 pt-4 lg:px-6">
      <div className="min-w-0 flex-1 basis-64">
        <h1 className="truncate text-2xl font-bold uppercase tracking-tight" title={nome}>
          {nome}
        </h1>
        {descricao ? (
          <p className="mt-0.5 line-clamp-2 text-[13px] text-texto-3" title={descricao}>
            {descricao}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <SeletorVisao visao={visao} aoMudar={aoVisao} />
        <CampoBusca valor={busca} aoMudar={aoBusca} />
        <BotaoFiltros ativos={filtrosAtivos} aoClicar={aoAbrirFiltros} />
        <MenuOrdenacao ordem={ordem} aoMudar={aoOrdem}>
          <Button variant="secundaria" tamanho="sm" aria-label={`Ordenação: ${ROTULO_ORDEM[ordem]}`}>
            <ArrowDownUp /> Ordenação
          </Button>
        </MenuOrdenacao>
        <Menu>
          <MenuTrigger asChild>
            <Button variant="secundaria" tamanho="icone-sm" aria-label="Mais opções do funil">
              <EllipsisVertical />
            </Button>
          </MenuTrigger>
          <MenuContent className="w-52">
            <ItensFunil acoes={acoes} />
          </MenuContent>
        </Menu>
        {aoNovoNegocio ? (
          <Button tamanho="sm" onClick={aoNovoNegocio}>
            <Plus /> Novo negócio
          </Button>
        ) : null}
      </div>
    </header>
  )
}

/** Cabeçalho sem funil (carregando, erro ou conta sem funil). */
export function CabecalhoVazio({ children }: { children?: ReactNode }) {
  return (
    <header className="flex min-h-16 shrink-0 items-center justify-between gap-3 bg-superficie px-4 pt-4 lg:px-6">
      <h1 className="text-2xl font-bold uppercase tracking-tight">Funil</h1>
      {children}
    </header>
  )
}
