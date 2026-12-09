import { useRef } from 'react'
import { ImagePlus, RotateCw } from 'lucide-react'
import { toast } from 'sonner'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { useFavoritasFigurinhas, useRecentesFigurinhas } from '../mensagens/hooks-figurinhas'
import { useMidia } from '../mensagens/use-midia'

/** Limite do upload de "Criar figurinha" (a API converte para WebP 512×512 abaixo de 100 KB). */
export const LIMITE_CRIAR_FIGURINHA = 5 * 1024 * 1024
const TIPOS_CRIAR = new Set(['image/png', 'image/jpeg', 'image/webp'])

export type EscolhaFigurinha = { midiaPath: string } | { arquivo: File }

/**
 * Aba "Figurinhas" do seletor de emoji: "Criar figurinha" (PNG, JPG ou WebP até 5 MB), favoritas da empresa e
 * recentes da conta. Escolher envia na hora.
 */
export function PainelFigurinhas({ aoEscolher, className }: { aoEscolher: (f: EscolhaFigurinha) => void; className?: string }) {
  const favoritas = useFavoritasFigurinhas()
  const recentes = useRecentesFigurinhas()
  const input = useRef<HTMLInputElement>(null)

  function aoEscolherArquivo(lista: FileList | null) {
    const arquivo = lista?.[0]
    if (input.current) input.current.value = ''
    if (!arquivo) return
    if (!TIPOS_CRIAR.has(arquivo.type)) {
      toast.error('Use uma imagem PNG, JPG ou WebP.')
      return
    }
    if (arquivo.size > LIMITE_CRIAR_FIGURINHA) {
      toast.error('Imagem maior que 5 MB.')
      return
    }
    aoEscolher({ arquivo })
  }

  return (
    <div className={cn('flex h-[380px] w-full flex-col bg-superficie', className)} data-testid="painel-figurinhas">
      <div className="border-b border-borda p-2">
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => aoEscolherArquivo(e.target.files)}
          data-testid="input-criar-figurinha"
        />
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="flex h-9 w-full items-center justify-center gap-2 rounded-ui border border-dashed border-borda-forte text-[13px] font-semibold text-primaria-texto hover:bg-primaria-suave focus-visible:outline-2 focus-visible:outline-foco pointer-coarse:h-11"
        >
          <ImagePlus className="size-4" aria-hidden /> Criar figurinha
        </button>
        <p className="mt-1 text-center text-[11px] text-texto-3">PNG, JPG ou WebP até 5 MB</p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-2">
        <Secao
          titulo="Favoritas"
          consulta={favoritas}
          itens={favoritas.data?.map((f) => ({ chave: f.id, midiaPath: f.midia_path }))}
          vazio="Nenhuma favorita. Use a estrela numa figurinha do chat."
          aoEscolher={(midiaPath) => aoEscolher({ midiaPath })}
        />
        <Secao
          titulo="Recentes"
          consulta={recentes}
          itens={recentes.data?.map((r) => ({ chave: r.chave, midiaPath: r.midia_path }))}
          vazio="Nenhuma figurinha recebida ou enviada ainda."
          aoEscolher={(midiaPath) => aoEscolher({ midiaPath })}
        />
      </div>
    </div>
  )
}

function Secao({
  titulo,
  consulta,
  itens,
  vazio,
  aoEscolher,
}: {
  titulo: string
  consulta: { isPending: boolean; isError: boolean; refetch: () => unknown }
  itens: { chave: string; midiaPath: string }[] | undefined
  vazio: string
  aoEscolher: (midiaPath: string) => void
}) {
  return (
    <section className="px-2 pt-2" aria-label={titulo}>
      <h3 className="px-1 pb-1 text-xs font-medium text-texto-3">{titulo}</h3>
      {consulta.isPending ? (
        <div className="grid grid-cols-4 gap-1" aria-label={`Carregando ${titulo.toLowerCase()}`}>
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="aspect-square w-full rounded-ui" />
          ))}
        </div>
      ) : consulta.isError ? (
        <div className="flex items-center justify-between gap-2 rounded-ui bg-perigo-suave px-2 py-1.5 text-[13px] text-perigo-texto" role="alert">
          Não foi possível carregar.
          <button
            type="button"
            onClick={() => void consulta.refetch()}
            className="inline-flex h-8 items-center gap-1 rounded-[6px] px-2 font-semibold hover:bg-perigo/10 pointer-coarse:h-11"
          >
            <RotateCw className="size-3.5" aria-hidden /> Tentar de novo
          </button>
        </div>
      ) : !itens || itens.length === 0 ? (
        <p className="px-1 py-2 text-[13px] text-texto-3">{vazio}</p>
      ) : (
        <div className="grid grid-cols-4 gap-1">
          {itens.map((f) => (
            <Miniatura key={f.chave} path={f.midiaPath} aoEscolher={() => aoEscolher(f.midiaPath)} />
          ))}
        </div>
      )}
    </section>
  )
}

function Miniatura({ path, aoEscolher }: { path: string; aoEscolher: () => void }) {
  const midia = useMidia(path)
  return (
    <button
      type="button"
      onClick={aoEscolher}
      aria-label="Enviar figurinha"
      className="flex aspect-square w-full items-center justify-center rounded-ui p-1 hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco"
    >
      {midia.carregando ? (
        <Skeleton className="size-full rounded-ui" />
      ) : midia.indisponivel ? (
        <span className="text-[11px] text-texto-3">Indisponível</span>
      ) : (
        <img src={midia.url} alt="" className="size-full object-contain" loading="lazy" draggable={false} onError={midia.aoErro} onLoad={midia.aoCarregar} />
      )}
    </button>
  )
}
