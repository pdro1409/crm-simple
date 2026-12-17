import type { ReactNode } from 'react'
import { Settings2, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { CATALOGO, REENTRADA_OPCOES } from '../catalogo'
import type { NoFlow } from '../grafo-flow'
import { pendenciasImportadas, referenciaQuebrada, textoGatilho, type Referencias } from '../resumo'
import type { Config, OpcoesSaida } from '../tipos'
import { FormGatilho, FormularioNo } from './formularios'
import { textosSaida } from '../saida'

/** Painel da direita: resumo do fluxo e gatilho (sem seleção) ou o formulário do passo selecionado. */
export function PainelLateral({
  selecionado,
  gatilho,
  reentrada,
  saida,
  refs,
  errosPorNo,
  aoConfig,
  aoRemover,
  aoOpcoes,
}: {
  selecionado: NoFlow | null
  gatilho: NoFlow | null
  reentrada: string
  saida: OpcoesSaida
  refs: Referencias
  errosPorNo: ReadonlyMap<string, string[]>
  aoConfig: (noId: string, config: Config) => void
  aoRemover: (noId: string) => void
  aoOpcoes: () => void
}) {
  return (
    <aside
      aria-label={selecionado ? 'Configuração do passo' : 'Resumo do fluxo'}
      className="flex w-[340px] shrink-0 flex-col overflow-y-auto border-l border-borda bg-superficie"
    >
      {selecionado ? (
        <PainelNo no={selecionado} refs={refs} erros={errosPorNo.get(selecionado.id) ?? []} aoConfig={aoConfig} aoRemover={aoRemover} />
      ) : (
        <Resumo gatilho={gatilho} reentrada={reentrada} saida={saida} refs={refs} erros={gatilho ? (errosPorNo.get(gatilho.id) ?? []) : []} aoConfig={aoConfig} aoOpcoes={aoOpcoes} />
      )}
    </aside>
  )
}

function Bloco({ titulo, children, className }: { titulo: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn('flex flex-col gap-3 border-b border-borda px-4 py-4', className)}>
      <h2 className="text-[11px] font-semibold uppercase tracking-wide text-texto-3">{titulo}</h2>
      {children}
    </section>
  )
}

function ErrosNo({ erros, quebrada }: { erros: string[]; quebrada: string | null }) {
  const todos = [...new Set([...(quebrada ? [quebrada] : []), ...erros])]
  if (todos.length === 0) return null
  return (
    <ul role="alert" className="flex flex-col gap-1 rounded-ui border border-perigo-borda bg-perigo-suave px-3 py-2 text-xs text-perigo-texto">
      {todos.map((m) => (
        <li key={m}>{m}</li>
      ))}
    </ul>
  )
}

function Resumo({
  gatilho,
  reentrada,
  saida,
  refs,
  erros,
  aoConfig,
  aoOpcoes,
}: {
  gatilho: NoFlow | null
  reentrada: string
  saida: OpcoesSaida
  refs: Referencias
  erros: string[]
  aoConfig: (noId: string, config: Config) => void
  aoOpcoes: () => void
}) {
  const config = gatilho?.data.config ?? {}
  const saidas = textosSaida(saida, config.tipo === 'lead_entrou_etapa', refs)
  const rotuloReentrada = REENTRADA_OPCOES.find((o) => o.valor === reentrada)?.rotulo ?? reentrada
  return (
    <>
      <Bloco titulo="Resumo do fluxo">
        <dl className="grid grid-cols-[88px_1fr] gap-x-3 gap-y-2 text-[13px]">
          <dt className="text-texto-2">Gatilho</dt>
          <dd className="min-w-0 break-words font-medium">{textoGatilho(config, refs)}</dd>
          <dt className="text-texto-2">Reentrada</dt>
          <dd className="font-medium">{rotuloReentrada}</dd>
          <dt className="text-texto-2">Sai quando</dt>
          <dd className="min-w-0">
            {saidas.length ? (
              <ul className="flex flex-col gap-0.5 font-medium">
                {saidas.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            ) : (
              <span className="text-texto-3">Só no fim do fluxo</span>
            )}
          </dd>
        </dl>
        <Button variant="secundaria" tamanho="sm" className="self-start" onClick={aoOpcoes}>
          <Settings2 /> Reentrada e saídas
        </Button>
      </Bloco>
      {gatilho ? (
        <Bloco titulo="Gatilho" className="border-b-0">
          <ErrosNo erros={[...erros, ...pendenciasImportadas(gatilho.data)]} quebrada={referenciaQuebrada(gatilho.data, refs)} />
          <FormGatilho config={config} aoMudar={(c) => aoConfig(gatilho.id, c)} />
        </Bloco>
      ) : null}
    </>
  )
}

function PainelNo({
  no,
  refs,
  erros,
  aoConfig,
  aoRemover,
}: {
  no: NoFlow
  refs: Referencias
  erros: string[]
  aoConfig: (noId: string, config: Config) => void
  aoRemover: (noId: string) => void
}) {
  const item = CATALOGO[no.data.tipo]
  const Icone = item.icone
  const ehGatilho = no.data.tipo === 'gatilho'
  return (
    <>
      <div className="flex items-center gap-2.5 border-b border-borda px-4 py-3">
        <span
          className={cn(
            'inline-flex size-8 shrink-0 items-center justify-center rounded-ui [&_svg]:size-4',
            ehGatilho ? 'bg-primaria text-sobre-primaria' : item.grupo === 'controle' ? 'bg-hover text-texto-2' : 'bg-primaria-suave text-primaria-traco',
          )}
        >
          <Icone aria-hidden />
        </span>
        <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold">{ehGatilho ? 'Gatilho' : item.rotulo}</h2>
        {!ehGatilho ? (
          <Button variant="perigo-fantasma" tamanho="icone-sm" aria-label={`Remover ${item.rotulo}`} title="Remover passo" onClick={() => aoRemover(no.id)}>
            <Trash2 />
          </Button>
        ) : null}
      </div>
      <div key={no.id} className="flex flex-col gap-4 px-4 py-4">
        <ErrosNo erros={[...erros, ...pendenciasImportadas(no.data)]} quebrada={referenciaQuebrada(no.data, refs)} />
        <FormularioNo tipo={no.data.tipo} config={no.data.config} aoMudar={(c) => aoConfig(no.id, c)} />
        {ehGatilho ? <p className="text-xs text-texto-3">O gatilho é o início do fluxo e não pode ser apagado.</p> : null}
      </div>
    </>
  )
}
