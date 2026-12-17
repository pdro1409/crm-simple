import { useState, type ReactElement } from 'react'
import { EmojiPicker, type EmojiPickerListComponents } from 'frimousse'
import { Smile } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'
import { useEu } from '../auth/sessao'
import { PainelFigurinhas, type EscolhaFigurinha } from './PainelFigurinhas'
import { chaveRecentes, lerRecentes, registrarRecente, salvarRecentes } from './recentes'

/**
 * Dados do Emojibase servidos pelo próprio app (plugin `emojibaseLocal` no vite.config), da versão fixa
 * de `emojibase-data`, em vez do `@latest` do jsDelivr que o `frimousse` usa por padrão.
 */
export const EMOJIBASE_URL = `${import.meta.env.BASE_URL}emojibase`

export type SeletorEmojiProps = {
  /** Recebe o emoji escolhido (o caractere, ex.: "😀"). O popover fecha em seguida. */
  aoEscolher: (emoji: string) => void
  /** Rótulo do botão padrão. */
  rotulo?: string
  desabilitado?: boolean
  /** Gatilho próprio (um botão), no lugar do botão de carinha. Recebe as props do Radix via `asChild`. */
  gatilho?: ReactElement
  /**
   * Para onde o foco vai ao fechar. Sem isso, volta ao gatilho (padrão do Radix).
   * Ex.: a caixa de envio devolve o foco ao textarea.
   */
  aoFecharFocar?: () => void
  /** Lado e alinhamento do popover. */
  lado?: 'top' | 'bottom' | 'left' | 'right'
  alinhar?: 'start' | 'center' | 'end'
  className?: string
  /** Liga a aba "Figurinhas" (ao lado de "Emoji"). Escolher uma figurinha envia e fecha o popover. */
  aoEscolherFigurinha?: (f: EscolhaFigurinha) => void
}

/**
 * Seletor de emoji reutilizável: botão (ou gatilho próprio) que abre um popover com busca em português,
 * categorias e "Recentes" por usuário (`localStorage`). Os dados vêm do Emojibase (`frimousse`, `locale="pt"`).
 */
export function SeletorEmoji({
  aoEscolher,
  rotulo = 'Inserir emoji',
  desabilitado,
  gatilho,
  aoFecharFocar,
  lado = 'top',
  alinhar = 'start',
  className,
  aoEscolherFigurinha,
}: SeletorEmojiProps) {
  const [aberto, setAberto] = useState(false)
  const [aba, setAba] = useState<'emoji' | 'figurinhas'>('emoji')

  function escolher(emoji: string) {
    aoEscolher(emoji)
    setAberto(false)
  }

  function escolherFigurinha(f: EscolhaFigurinha) {
    aoEscolherFigurinha?.(f)
    setAberto(false)
  }

  return (
    <Popover open={aberto} onOpenChange={setAberto}>
      <PopoverTrigger asChild disabled={desabilitado}>
        {gatilho ?? (
          <Button
            variant="fantasma"
            tamanho="icone"
            aria-label={rotulo}
            disabled={desabilitado}
            className={cn('size-11 rounded-full text-texto-2 [&_svg]:size-5', aberto && 'bg-hover text-texto', className)}
          >
            <Smile />
          </Button>
        )}
      </PopoverTrigger>
      <PopoverContent
        side={lado}
        align={alinhar}
        sideOffset={8}
        className="w-[min(352px,calc(100vw-16px))] overflow-hidden p-0"
        onCloseAutoFocus={(e) => {
          if (!aoFecharFocar) return
          e.preventDefault()
          aoFecharFocar()
        }}
      >
        {aberto && aoEscolherFigurinha ? (
          <>
            <div role="tablist" aria-label="Emoji ou figurinhas" className="flex border-b border-borda px-2">
              {(['emoji', 'figurinhas'] as const).map((a) => (
                <button
                  key={a}
                  type="button"
                  role="tab"
                  aria-selected={aba === a}
                  onClick={() => setAba(a)}
                  className={cn(
                    '-mb-px h-10 border-b-2 px-3 text-[13px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco pointer-coarse:h-11',
                    aba === a ? 'border-primaria-traco text-primaria-texto' : 'border-transparent text-texto-2 hover:text-texto',
                  )}
                >
                  {a === 'emoji' ? 'Emoji' : 'Figurinhas'}
                </button>
              ))}
            </div>
            <div role="tabpanel" aria-label={aba === 'emoji' ? 'Emoji' : 'Figurinhas'}>
              {aba === 'emoji' ? <PainelEmoji aoEscolher={escolher} /> : <PainelFigurinhas aoEscolher={escolherFigurinha} />}
            </div>
          </>
        ) : aberto ? (
          <PainelEmoji aoEscolher={escolher} />
        ) : null}
      </PopoverContent>
    </Popover>
  )
}

/** O seletor em si (busca, recentes, categorias), sem popover: para embutir em outro lugar. */
export function PainelEmoji({ aoEscolher, className }: { aoEscolher: (emoji: string) => void; className?: string }) {
  const { data: eu } = useEu()
  const chave = chaveRecentes(eu?.usuarioId)
  const [recentes, setRecentes] = useState(() => lerRecentes(chave))
  const [busca, setBusca] = useState('')

  function escolher(emoji: string) {
    const nova = registrarRecente(recentes, emoji)
    setRecentes(nova)
    salvarRecentes(chave, nova)
    aoEscolher(emoji)
  }

  return (
    <EmojiPicker.Root
      locale="pt"
      emojibaseUrl={EMOJIBASE_URL}
      columns={9}
      onEmojiSelect={({ emoji }) => escolher(emoji)}
      className={cn('isolate flex h-[380px] w-full flex-col bg-superficie', className)}
    >
      <div className="border-b border-borda p-2">
        <EmojiPicker.Search
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar emoji"
          aria-label="Buscar emoji"
          className="h-9 w-full rounded-ui border border-borda bg-superficie px-3 text-sm outline-none placeholder:text-texto-3 focus-visible:border-primaria-traco focus-visible:ring-3 focus-visible:ring-primaria/15 pointer-coarse:h-11 pointer-coarse:text-base"
        />
      </div>
      {!busca && recentes.length > 0 ? (
        <div className="border-b border-borda px-2 pb-1.5 pt-2" role="group" aria-label="Recentes">
          <p className="px-1 pb-1 text-xs font-medium text-texto-3">Recentes</p>
          <div className="grid grid-cols-9">
            {recentes.map((e) => (
              <button
                key={e}
                type="button"
                aria-label={e}
                onClick={() => escolher(e)}
                className="flex size-9 items-center justify-center rounded-ui text-[22px] leading-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-foco"
              >
                {e}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <EmojiPicker.Viewport className="relative min-h-0 flex-1 outline-none">
        <EmojiPicker.Loading className="absolute inset-0 flex items-center justify-center text-[13px] text-texto-3">
          <Spinner rotulo="Carregando emojis" />
        </EmojiPicker.Loading>
        <EmojiPicker.Empty className="absolute inset-0 flex items-center justify-center px-4 text-center text-[13px] text-texto-3">
          Nenhum emoji encontrado
        </EmojiPicker.Empty>
        <EmojiPicker.List
          className="select-none pb-1.5"
          components={COMPONENTES_LISTA}
        />
      </EmojiPicker.Viewport>
    </EmojiPicker.Root>
  )
}

const COMPONENTES_LISTA: EmojiPickerListComponents = {
  CategoryHeader: ({ category, ...props }) => (
    <div {...props} className="bg-superficie/95 px-3 pb-1 pt-2 text-xs font-medium text-texto-3 first-letter:uppercase">
      {category.label}
    </div>
  ),
  Row: ({ children, ...props }) => (
    <div {...props} className="scroll-my-1.5 px-2">
      {children}
    </div>
  ),
  Emoji: ({ emoji, ...props }) => (
    <button
      {...props}
      aria-label={emoji.label}
      className="flex size-9 items-center justify-center rounded-ui text-[22px] leading-none data-[active]:bg-hover"
    >
      {emoji.emoji}
    </button>
  ),
}
