import { CATALOGO, PALETA } from '../catalogo'
import type { TipoNo } from '../tipos'

export const TIPO_ARRASTO = 'application/x-atendy-no'

/** Ações e controles: arrastar para o canvas, ou clicar (teclado) para adicionar abaixo do passo selecionado. */
export function Paleta({ aoAdicionar }: { aoAdicionar: (tipo: TipoNo) => void }) {
  return (
    <aside aria-label="Passos" className="flex w-[232px] shrink-0 flex-col gap-4 overflow-y-auto border-r border-borda bg-superficie px-3 py-3">
      {PALETA.map((g) => (
        <section key={g.grupo} className="flex flex-col gap-1">
          <h2 className="px-1 pb-1 text-[11px] font-semibold uppercase tracking-wide text-texto-3">{g.titulo}</h2>
          <ul className="flex flex-col gap-1">
            {g.tipos.map((tipo) => {
              const item = CATALOGO[tipo]
              const Icone = item.icone
              return (
                <li key={tipo}>
                  <button
                    type="button"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(TIPO_ARRASTO, tipo)
                      e.dataTransfer.effectAllowed = 'move'
                    }}
                    onClick={() => aoAdicionar(tipo)}
                    aria-label={`Adicionar ${item.rotulo}`}
                    title="Arraste para o canvas ou clique para adicionar"
                    className="flex min-h-9 w-full cursor-grab items-center gap-2.5 rounded-ui border border-borda bg-superficie px-2 text-left text-[13px] font-medium text-texto shadow-ui transition-colors hover:border-borda-forte hover:bg-superficie-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco active:cursor-grabbing py-1.5 pointer-coarse:min-h-11"
                  >
                    <span
                      className={
                        item.grupo === 'controle'
                          ? 'inline-flex size-6 shrink-0 items-center justify-center rounded-[6px] bg-hover text-texto-2'
                          : 'inline-flex size-6 shrink-0 items-center justify-center rounded-[6px] bg-primaria-suave text-primaria-traco'
                      }
                    >
                      <Icone className="size-3.5" aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1 leading-4">{item.rotulo}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
      <p className="mt-auto px-1 text-xs leading-4 text-texto-3">
        Arraste para o canvas ou clique para adicionar abaixo do passo selecionado.
      </p>
    </aside>
  )
}
