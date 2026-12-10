import { RotateCw, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { rotuloModo, type ModoMelhorar } from './ia'
import { negritoItalico } from './negrito-italico'

/** Prévia do texto melhorado, acima do campo. O texto só troca em "Usar". */
export function PreviaMelhorar({
  modo,
  texto,
  carregando,
  aoUsar,
  aoTentarDeNovo,
  aoDescartar,
}: {
  modo: ModoMelhorar
  texto: string
  carregando: boolean
  aoUsar: () => void
  aoTentarDeNovo: () => void
  aoDescartar: () => void
}) {
  return (
    <section aria-label="Prévia do texto melhorado" className="mx-3 mt-2.5 rounded-ui border border-primaria/25 bg-primaria-suave/60 @max-lg:mx-2">
      <header className="flex items-center gap-1.5 px-3 pt-2 text-xs font-medium text-primaria-texto">
        <Sparkles className="size-3.5" aria-hidden />
        Prévia · {rotuloModo(modo)}
      </header>
      <div
        aria-live="polite"
        aria-busy={carregando || undefined}
        className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words px-3 py-1.5 text-[14px] leading-5 text-texto"
      >
        {carregando ? <span className="text-texto-3">Reescrevendo…</span> : negritoItalico(texto)}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-1.5 px-2 pb-2">
        <Button variant="fantasma" tamanho="sm" onClick={aoDescartar}>
          Descartar
        </Button>
        <Button variant="secundaria" tamanho="sm" onClick={aoTentarDeNovo} disabled={carregando}>
          <RotateCw aria-hidden /> Tentar de novo
        </Button>
        <Button tamanho="sm" onClick={aoUsar} disabled={carregando}>
          Usar
        </Button>
      </div>
    </section>
  )
}
