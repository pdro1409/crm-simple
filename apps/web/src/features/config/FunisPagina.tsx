import { useState } from 'react'
import { ChevronRight, KanbanSquare, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { EstadoErro, EstadoVazio } from '@/components/estado'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { EtapaTipo } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { useConexoes } from '../conexoes/hooks'
import { EditarFunilDialog, NovoFunilDialog } from '../funil/EditarFunil'
import { useExcluirFunil, useFunis, type FunilComEtapas } from '../funil/hooks-funis'
import { useNegociosNoFunil } from './hooks'
import { BotaoPessoasFunil } from './PessoasFunil'
import { motivoBloqueio, resumoUso } from './uso-funil'
import { Cartao, TituloSecao } from './partes'

const PONTO_ETAPA: Record<EtapaTipo, string> = {
  normal: 'bg-etapa-normal',
  ganho: 'bg-etapa-ganho',
  perdido: 'bg-etapa-perdido',
}

export function FunisPagina() {
  const funis = useFunis()
  const conexoes = useConexoes()
  const [editandoId, setEditandoId] = useState<string | null>(null)
  const [criando, setCriando] = useState(false)
  const [excluindo, setExcluindo] = useState<FunilComEtapas | null>(null)
  const editando = funis.data?.find((f) => f.id === editandoId) ?? null

  const conexoesDoFunil = (id: string) =>
    conexoes.data ? conexoes.data.filter((c) => c.funil_entrada_id === id).length : undefined

  return (
    <div className="flex flex-col gap-4">
      <TituloSecao
        titulo="Funis"
        contagem={funis.data ? funis.data.length : undefined}
        descricao="Etapas por onde os leads passam."
      >
        <Button onClick={() => setCriando(true)}>
          <Plus /> Novo funil
        </Button>
      </TituloSecao>
      <Cartao>
        {funis.isPending ? (
          <ul aria-busy="true" aria-label="Carregando funis" className="divide-y divide-borda">
            {[0, 1].map((i) => (
              <li key={i} className="flex flex-col gap-2.5 px-4 py-4">
                <Skeleton className="h-4 w-40" />
                <div className="flex gap-2">
                  {[0, 1, 2, 3].map((j) => (
                    <Skeleton key={j} className="h-6 w-24 rounded-full" />
                  ))}
                </div>
              </li>
            ))}
          </ul>
        ) : funis.isError ? (
          <EstadoErro texto="Não foi possível carregar os funis." aoTentar={() => void funis.refetch()} />
        ) : funis.data.length === 0 ? (
          <EstadoVazio
            icone={<KanbanSquare />}
            titulo="Nenhum funil"
            texto="Crie um funil para organizar os leads por etapa."
            acao={
              <Button onClick={() => setCriando(true)}>
                <Plus /> Novo funil
              </Button>
            }
          />
        ) : (
          <ul className="divide-y divide-borda">
            {funis.data.map((f) => (
              <LinhaFunil
                key={f.id}
                funil={f}
                conexoes={conexoesDoFunil(f.id)}
                aoEditar={() => setEditandoId(f.id)}
                aoExcluir={() => setExcluindo(f)}
              />
            ))}
          </ul>
        )}
      </Cartao>
      <EditarFunilDialog
        funil={editando}
        aberto={Boolean(editando)}
        aoMudar={(v) => !v && setEditandoId(null)}
        aoExcluido={() => setEditandoId(null)}
      />
      <NovoFunilDialog aberto={criando} aoMudar={setCriando} />
      {excluindo ? (
        <ExcluirFunilDialog
          key={excluindo.id}
          funil={excluindo}
          conexoes={conexoesDoFunil(excluindo.id)}
          aoFechar={() => setExcluindo(null)}
        />
      ) : null}
    </div>
  )
}

function LinhaFunil({
  funil: f,
  conexoes,
  aoEditar,
  aoExcluir,
}: {
  funil: FunilComEtapas
  conexoes: number | undefined
  aoEditar: () => void
  aoExcluir: () => void
}) {
  const leads = useNegociosNoFunil(f.id)
  return (
    <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-start">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h3 className="truncate text-sm font-semibold" title={f.nome}>
            {f.nome}
          </h3>
          {leads.data !== undefined && conexoes !== undefined ? (
            <span className="text-xs tabular-nums text-texto-3">{resumoUso(leads.data, conexoes)}</span>
          ) : leads.isError ? null : (
            <Skeleton className="h-3.5 w-24" />
          )}
        </div>
        <ol className="mt-2 flex flex-wrap items-center gap-x-1 gap-y-1.5" aria-label={`Etapas de ${f.nome}`}>
          {f.etapas.length === 0 ? <li className="text-xs text-texto-3">Sem etapas</li> : null}
          {f.etapas.map((e, i) => (
            <li key={e.id} className="flex min-w-0 items-center gap-1">
              {i > 0 ? <ChevronRight aria-hidden className="size-3.5 shrink-0 text-texto-3" /> : null}
              <span className="inline-flex h-6 max-w-48 items-center gap-1.5 rounded-full border border-borda bg-superficie px-2 text-xs text-texto-2">
                <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', PONTO_ETAPA[e.tipo])} />
                <span className="truncate">{e.nome}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
      <div className="flex shrink-0 items-center gap-1 self-end sm:self-start">
        <BotaoPessoasFunil funil={f} />
        <Button variant="secundaria" tamanho="sm" onClick={aoEditar}>
          Editar
        </Button>
        <Button variant="perigo-fantasma" tamanho="icone-sm" aria-label={`Excluir ${f.nome}`} onClick={aoExcluir}>
          <Trash2 />
        </Button>
      </div>
    </li>
  )
}

/** Confirma a exclusão ou explica por que está bloqueada (negócios ou conexão usando o funil). */
function ExcluirFunilDialog({
  funil,
  conexoes,
  aoFechar,
}: {
  funil: FunilComEtapas
  conexoes: number | undefined
  aoFechar: () => void
}) {
  const leads = useNegociosNoFunil(funil.id)
  const excluir = useExcluirFunil()
  const conhecido = leads.data !== undefined && conexoes !== undefined
  const motivo = conhecido ? motivoBloqueio(leads.data, conexoes) : null

  return (
    <ConfirmarDialog
      aberto
      aoMudar={(v) => !v && aoFechar()}
      titulo={motivo ? `Não dá para excluir ${funil.nome}` : `Excluir ${funil.nome}?`}
      descricao={
        motivo ?? (conhecido ? 'O funil e as etapas somem. Essa ação não pode ser desfeita.' : 'Conferindo negócios e conexões…')
      }
      rotuloConfirmar="Excluir"
      destrutivo
      desabilitado={!conhecido || Boolean(motivo)}
      carregando={excluir.isPending}
      aoConfirmar={() =>
        excluir.mutate(funil.id, {
          onSuccess: () => {
            toast.success('Funil excluído')
            aoFechar()
          },
          onError: () => void leads.refetch(),
        })
      }
    />
  )
}
