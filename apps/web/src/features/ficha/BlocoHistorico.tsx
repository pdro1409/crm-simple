import { useId, useState } from 'react'
import { Funnel } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import { BlocoRecolhivel } from '../mensagens/BlocoRecolhivel'
import { useHistoricoLead, type TipoHistorico } from './historico'
import { Timeline } from './Timeline'

const HISTORICO_INICIAL = 5

/** "Histórico" da ficha: timeline de `useHistoricoLead`, com filtro por tipo e "Ver todos". */
export function BlocoHistorico({ leadId }: { leadId: string }) {
  const historico = useHistoricoLead(leadId)
  const [ocultos, setOcultos] = useState<ReadonlySet<string>>(new Set())
  const [todos, setTodos] = useState(false)
  const lista = historico.itens.filter((i) => !ocultos.has(i.tipo))
  const visiveis = todos ? lista : lista.slice(0, HISTORICO_INICIAL)

  return (
    <BlocoRecolhivel
      titulo="Histórico"
      extra={historico.itens.length > 0 ? historico.itens.length : undefined}
      acao={<FiltroTipos tipos={historico.tipos} ocultos={ocultos} aoMudar={setOcultos} />}
    >
      {historico.isPending ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-16" />
          <Skeleton className="h-16" />
        </div>
      ) : historico.isError ? (
        <p className="text-[13px] text-texto-3">Não foi possível carregar o histórico.</p>
      ) : historico.itens.length === 0 ? (
        <p className="text-[13px] text-texto-3">Sem histórico ainda.</p>
      ) : lista.length === 0 ? (
        <p className="text-[13px] text-texto-3">Nada nos tipos escolhidos.</p>
      ) : (
        <>
          <Timeline itens={visiveis} rotulo="Histórico do lead" />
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

function FiltroTipos({
  tipos,
  ocultos,
  aoMudar,
}: {
  tipos: readonly TipoHistorico[]
  ocultos: ReadonlySet<string>
  aoMudar: (ocultos: ReadonlySet<string>) => void
}) {
  const id = useId()
  const filtrando = ocultos.size > 0
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="fantasma"
          tamanho="icone-sm"
          aria-label={filtrando ? 'Filtrar histórico (filtro ativo)' : 'Filtrar histórico'}
          title="Filtrar por tipo"
          className={filtrando ? 'relative text-primaria-texto' : 'relative text-texto-2'}
        >
          <Funnel />
          {filtrando ? <span aria-hidden className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-primaria" /> : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-56 p-1">
        <p className="px-2 pb-1 pt-1.5 text-xs font-semibold text-texto-3">Mostrar</p>
        <ul className="flex flex-col">
          {tipos.map((t) => {
            const campo = `${id}-${t.valor}`
            return (
              <li key={t.valor}>
                <label
                  htmlFor={campo}
                  className="flex min-h-9 cursor-pointer items-center gap-2.5 rounded-ui px-2 text-[13px] hover:bg-hover pointer-coarse:min-h-11"
                >
                  <Checkbox
                    id={campo}
                    checked={!ocultos.has(t.valor)}
                    onCheckedChange={(v) => {
                      const novo = new Set(ocultos)
                      if (v === true) novo.delete(t.valor)
                      else novo.add(t.valor)
                      aoMudar(novo)
                    }}
                  />
                  {t.rotulo}
                </label>
              </li>
            )
          })}
        </ul>
        {filtrando ? (
          <div className="border-t border-borda p-1 pt-1.5">
            <Button variant="link" tamanho="sm" className="px-1 text-[13px]" onClick={() => aoMudar(new Set())}>
              Mostrar todos
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  )
}
