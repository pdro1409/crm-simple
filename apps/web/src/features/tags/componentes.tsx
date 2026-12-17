import { useState } from 'react'
import { Check, Plus, X } from 'lucide-react'
import { Command } from 'cmdk'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { CORES_TAG, type CorTag, type Tag } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { CLASSE_COR, corValida, ROTULO_COR } from './cores'
import { useTags } from './hooks'

export function TagChip({
  tag,
  aoRemover,
  className,
}: {
  tag: Pick<Tag, 'nome' | 'cor'>
  aoRemover?: () => void
  className?: string
}) {
  return (
    <span
      className={cn(
        'inline-flex h-5 max-w-full items-center gap-0.5 rounded-[5px] px-1.5 text-[11px] font-medium leading-none',
        CLASSE_COR[corValida(tag.cor)],
        aoRemover && 'pr-0.5',
        className,
      )}
    >
      <span className="truncate">{tag.nome}</span>
      {aoRemover ? (
        <button
          type="button"
          onClick={aoRemover}
          aria-label={`Remover tag ${tag.nome}`}
          className="relative inline-flex size-4 items-center justify-center rounded-[4px] opacity-70 after:absolute after:-inset-1.5 hover:bg-current/10 hover:opacity-100 focus-visible:opacity-100 pointer-coarse:after:-inset-3"
        >
          <X className="size-3" />
        </button>
      ) : null}
    </span>
  )
}

/** Até `max` chips e um "+N". */
export function ListaTags({ tags, max = 3 }: { tags: Tag[]; max?: number }) {
  if (tags.length === 0) return null
  const visiveis = tags.slice(0, max)
  const resto = tags.length - visiveis.length
  return (
    <div className="flex min-w-0 flex-wrap gap-1">
      {visiveis.map((t) => (
        <TagChip key={t.id} tag={t} />
      ))}
      {resto > 0 ? (
        <span
          className="inline-flex h-5 items-center rounded-[5px] bg-hover px-1.5 text-[11px] font-medium tabular-nums text-texto-2"
          title={tags.slice(max).map((t) => t.nome).join(', ')}
        >
          +{resto}
        </span>
      ) : null}
    </div>
  )
}

export function SeletorCor({ valor, aoMudar }: { valor: CorTag; aoMudar: (cor: CorTag) => void }) {
  return (
    <div role="radiogroup" aria-label="Cor" className="flex flex-wrap gap-1.5">
      {CORES_TAG.map((cor) => (
        <button
          key={cor}
          type="button"
          role="radio"
          aria-checked={valor === cor}
          aria-label={ROTULO_COR[cor]}
          title={ROTULO_COR[cor]}
          onClick={() => aoMudar(cor)}
          className={cn(
            'inline-flex size-8 items-center justify-center rounded-full border border-borda transition-shadow hover:border-borda-forte pointer-coarse:size-11',
            CLASSE_COR[cor],
            valor === cor && 'border-transparent ring-2 ring-primaria-traco ring-offset-2 ring-offset-superficie',
          )}
        >
          {valor === cor ? <Check className="size-4" strokeWidth={2.5} aria-hidden /> : null}
        </button>
      ))}
    </div>
  )
}

/** Combobox para aplicar tag existente ou criar uma nova. */
export function TagCombobox({
  aplicadas,
  aoAplicar,
  aoCriar,
  rotulo = 'Tag',
  classeGatilho,
}: {
  aplicadas: string[]
  aoAplicar: (tagId: string) => void
  aoCriar: (nome: string, cor: CorTag) => void
  /** Texto do botão que abre a busca (padrão "Tag", com o "+" antes). */
  rotulo?: string
  /** Troca o estilo do botão (ex.: pílula "+ Adicionar tags" da ficha). */
  classeGatilho?: string
}) {
  const { data: tags = [] } = useTags()
  const [aberto, setAberto] = useState(false)
  const [busca, setBusca] = useState('')
  const [criando, setCriando] = useState<string | null>(null)
  const [cor, setCor] = useState<CorTag>('azul')

  const termo = busca.trim()
  const existeIgual = tags.some((t) => t.nome.trim().toLowerCase() === termo.toLowerCase())

  function fechar(v: boolean) {
    setAberto(v)
    if (!v) {
      setBusca('')
      setCriando(null)
    }
  }

  return (
    <Popover open={aberto} onOpenChange={fechar}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={
            classeGatilho ??
            'inline-flex h-6 items-center gap-1 rounded-[5px] border border-dashed border-borda-forte px-1.5 text-[11px] font-medium text-texto-2 hover:border-solid hover:bg-hover hover:text-texto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foco pointer-coarse:h-9 pointer-coarse:px-2.5'
          }
        >
          <Plus className="size-3" /> {rotulo}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0">
        {criando !== null ? (
          <div className="flex flex-col gap-3 p-3">
            <p className="flex min-w-0 items-center gap-2 text-[13px] text-texto-2">
              Nova tag <TagChip tag={{ nome: criando, cor }} />
            </p>
            <SeletorCor valor={cor} aoMudar={setCor} />
            <div className="flex justify-end gap-2">
              <Button variant="fantasma" tamanho="sm" onClick={() => setCriando(null)}>
                Voltar
              </Button>
              <Button
                tamanho="sm"
                onClick={() => {
                  aoCriar(criando, cor)
                  fechar(false)
                }}
              >
                Criar e aplicar
              </Button>
            </div>
          </div>
        ) : (
          <Command className="flex flex-col" label="Buscar tag">
            <Command.Input
              value={busca}
              onValueChange={setBusca}
              placeholder="Buscar ou criar tag"
              maxLength={40}
              className="h-10 border-b border-borda bg-transparent px-3 text-sm outline-none placeholder:text-texto-3"
            />
            <Command.List className="max-h-60 overflow-y-auto p-1">
              <Command.Empty className="px-2 py-2 text-[13px] text-texto-3">
                {termo ? null : 'Nenhuma tag'}
              </Command.Empty>
              {tags.map((t) => {
                const ja = aplicadas.includes(t.id)
                return (
                  <Command.Item
                    key={t.id}
                    value={`${t.nome} ${t.id}`}
                    disabled={ja}
                    onSelect={() => {
                      aoAplicar(t.id)
                      fechar(false)
                    }}
                    className="flex h-8 cursor-default items-center justify-between gap-2 rounded-[6px] px-2 text-sm data-[disabled=true]:opacity-50 data-[selected=true]:bg-hover pointer-coarse:h-11"
                  >
                    <TagChip tag={t} />
                    {ja ? <Check className="size-3.5 text-texto-3" /> : null}
                  </Command.Item>
                )
              })}
              {termo && !existeIgual ? (
                <Command.Item
                  value={`__criar__ ${termo}`}
                  forceMount
                  onSelect={() => setCriando(termo)}
                  className="flex h-8 cursor-default items-center gap-2 rounded-[6px] px-2 text-sm data-[selected=true]:bg-hover pointer-coarse:h-11"
                >
                  <Plus className="size-3.5 text-texto-3" />
                  Criar “{termo}”
                </Command.Item>
              ) : null}
            </Command.List>
          </Command>
        )}
      </PopoverContent>
    </Popover>
  )
}
