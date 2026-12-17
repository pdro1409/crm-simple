import { Lightbulb, RotateCw, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { negritoItalico } from './negrito-italico'

export type EstadoSugestoes =
  | { estado: 'carregando' }
  | { estado: 'pronto'; sugestoes: string[] }
  | { estado: 'erro'; mensagem: string }

/** Copiloto: 3 sugestões de resposta acima do campo. Clicar coloca o texto na caixa (não envia). */
export function PainelSugestoes({
  estado,
  aoEscolher,
  aoGerarDeNovo,
  aoFechar,
}: {
  estado: EstadoSugestoes
  aoEscolher: (texto: string) => void
  aoGerarDeNovo: () => void
  aoFechar: () => void
}) {
  return (
    <section aria-label="Sugestões de resposta" className="mx-3 mt-2.5 rounded-ui border border-borda bg-superficie shadow-ui @max-lg:mx-2">
      <header className="flex items-center gap-1.5 py-1 pl-3 pr-1 text-xs font-medium text-texto-2">
        <Lightbulb className="size-3.5 text-primaria-traco" aria-hidden />
        Sugestões da IA
        <span className="text-texto-3">· clique para usar</span>
        <Button
          variant="fantasma"
          tamanho="icone-sm"
          aria-label="Gerar outras sugestões"
          onClick={aoGerarDeNovo}
          disabled={estado.estado === 'carregando'}
          className="ml-auto"
        >
          <RotateCw />
        </Button>
        <Button variant="fantasma" tamanho="icone-sm" aria-label="Fechar sugestões" onClick={aoFechar}>
          <X />
        </Button>
      </header>
      <div aria-live="polite" aria-busy={estado.estado === 'carregando' || undefined} className="px-2 pb-2">
        {estado.estado === 'carregando' ? (
          <div className="flex flex-col gap-1.5" role="status" aria-label="Gerando sugestões">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-11/12" />
            <Skeleton className="h-9 w-4/5" />
          </div>
        ) : estado.estado === 'erro' ? (
          <p className="px-1 py-2 text-[13px] text-perigo-texto">{estado.mensagem}</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {estado.sugestoes.map((s, i) => (
              <li key={i}>
                <button
                  type="button"
                  onClick={() => aoEscolher(s)}
                  className="block max-h-24 w-full overflow-hidden whitespace-pre-wrap break-words rounded-[8px] border border-borda bg-superficie-2 px-3 py-2 text-left text-[13px] leading-5 text-texto hover:border-primaria/40 hover:bg-primaria-suave/50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-foco"
                >
                  {negritoItalico(s)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
