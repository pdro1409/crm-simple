import { memo } from 'react'
import { Handle, Position, type NodeProps } from '@xyflow/react'
import { CircleAlert } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CATALOGO, ROTULO_SAIDA, rotuloSaida } from '../catalogo'
import type { NoFlow } from '../grafo-flow'
import { pendenciasImportadas, referenciaQuebrada, resumoNo } from '../resumo'
import { SAIDAS_POR_TIPO, opcoesDoMenu, saidaDaOpcao, type Config } from '../tipos'
import { useCanvas } from './contexto'

export const LARGURA_NO = 248

/** Cor do ícone por grupo: gatilho em azul cheio, ações em azul suave, controle em cinza. */
const TOM_ICONE = {
  gatilho: 'bg-primaria text-sobre-primaria',
  acoes: 'bg-primaria-suave text-primaria-traco',
  controle: 'bg-hover text-texto-2',
} as const

function NoFluxoBase({ id, data, selected }: NodeProps<NoFlow>) {
  const { refs, erros, ocupadas } = useCanvas()
  const item = CATALOGO[data.tipo]
  const Icone = item.icone
  const saidas = SAIDAS_POR_TIPO[data.tipo]
  const resumo = resumoNo(data, refs)
  const quebrada = referenciaQuebrada(data, refs)
  const errosNo = erros.get(id) ?? []
  const pendentes = pendenciasImportadas(data)
  const comErro = Boolean(quebrada) || errosNo.length > 0 || pendentes.length > 0
  const ehMenu = data.tipo === 'menu'
  const tom = data.tipo === 'gatilho' ? TOM_ICONE.gatilho : TOM_ICONE[item.grupo ?? 'acoes']
  const multiplas = saidas.length > 1

  return (
    <div
      style={{ width: LARGURA_NO }}
      aria-invalid={comErro || undefined}
      className={cn(
        'relative rounded-cartao border bg-superficie text-left shadow-card-funil transition-[border-color,box-shadow]',
        comErro ? 'border-perigo-traco' : 'border-borda hover:border-borda-forte',
        selected && (comErro ? 'ring-3 ring-perigo/20' : 'border-primaria-traco ring-3 ring-primaria/20'),
        multiplas && !ehMenu && 'pb-5',
      )}
    >
      {data.tipo !== 'gatilho' ? (
        <Handle type="target" position={Position.Top} aria-label="Entrada" />
      ) : null}

      <div className="flex items-start gap-2.5 px-3 pb-2.5 pt-3">
        <span className={cn('inline-flex size-7 shrink-0 items-center justify-center rounded-ui [&_svg]:size-4', tom)}>
          <Icone aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold leading-5 text-texto">
            <span className="truncate">{data.tipo === 'gatilho' ? 'Gatilho' : item.rotulo}</span>
          </p>
          <p className="line-clamp-2 break-words text-xs leading-4 text-texto-2">{resumo}</p>
          {quebrada ? <p className="mt-1 text-xs font-medium leading-4 text-perigo-texto">{quebrada}</p> : null}
          {!quebrada && pendentes[0] ? <p className="mt-1 text-xs font-medium leading-4 text-perigo-texto">{pendentes[0]}</p> : null}
        </div>
        {comErro ? (
          <CircleAlert
            className="size-4 shrink-0 text-perigo-traco"
            aria-label={
              errosNo.length
                ? `${errosNo.length} ${errosNo.length === 1 ? 'problema' : 'problemas'}`
                : quebrada
                  ? 'Referência quebrada'
                  : 'Configuração incompleta'
            }
          />
        ) : null}
      </div>

      {ehMenu ? <SaidasMenu id={id} config={data.config} ocupadas={ocupadas} /> : null}

      {ehMenu ? null : saidas.map((s, i) => {
        const esquerda = multiplas ? `${i === 0 ? 28 : 72}%` : '50%'
        const ocupada = ocupadas.has(`${id}:${s}`)
        return (
          <div key={s}>
            <Handle
              type="source"
              id={s}
              position={Position.Bottom}
              isConnectableStart={!ocupada}
              style={{ left: esquerda }}
              aria-label={`Saída ${ROTULO_SAIDA[s]}${ocupada ? ' (ligada)' : ''}`}
              title={ocupada ? 'Saída já ligada' : 'Arraste para ligar'}
            />
            {multiplas ? (
              <span
                aria-hidden
                style={{ left: esquerda }}
                className={cn(
                  'pointer-events-none absolute bottom-1.5 -translate-x-1/2 whitespace-nowrap text-[11px] font-medium leading-3',
                  s === 'sim' || s === 'respondeu' ? 'text-sucesso-texto' : 'text-texto-2',
                )}
              >
                {ROTULO_SAIDA[s]}
              </span>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

/**
 * Saídas do menu: uma linha por opção ("1  Comprar") e a linha "Não entendeu / não respondeu", cada uma com o
 * ponto de ligação à direita (no lugar dos pontos embaixo, que não cabem com até 11 saídas).
 */
function SaidasMenu({ id, config, ocupadas }: { id: string; config: Config; ocupadas: ReadonlySet<string> }) {
  const linhas = [
    ...opcoesDoMenu(config).map((o, i) => ({ saida: saidaDaOpcao(o.id), numero: String(i + 1), texto: o.texto.trim() })),
    { saida: 'nao_entendeu' as const, numero: null, texto: ROTULO_SAIDA.nao_entendeu },
  ]
  return (
    <ul className="border-t border-borda py-1">
      {linhas.map((l) => {
        const ocupada = ocupadas.has(`${id}:${l.saida}`)
        return (
          <li key={l.saida} className="relative flex h-7 items-center gap-2 pl-3 pr-4 text-xs leading-4">
            {l.numero ? (
              <span className="inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] bg-hover text-[10px] font-semibold tabular-nums text-texto-2">
                {l.numero}
              </span>
            ) : null}
            <span className={cn('min-w-0 flex-1 truncate', l.numero ? 'text-texto' : 'text-texto-3', l.numero && !l.texto && 'italic text-texto-3')}>
              {l.texto || 'opção sem texto'}
            </span>
            <Handle
              type="source"
              id={l.saida}
              position={Position.Right}
              isConnectableStart={!ocupada}
              aria-label={`Saída ${rotuloSaida(l.saida, config)}${ocupada ? ' (ligada)' : ''}`}
              title={ocupada ? 'Saída já ligada' : 'Arraste para ligar'}
            />
          </li>
        )
      })}
    </ul>
  )
}

export const NoFluxo = memo(NoFluxoBase)
