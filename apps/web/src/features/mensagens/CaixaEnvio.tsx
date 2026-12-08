import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Mic, Paperclip, SendHorizontal, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { duracao } from '@/lib/formato'
import { cn } from '@/lib/utils'
import { useGravadorAudio } from './gravador'

export type TipoArquivo = 'imagem' | 'documento' | 'audio'

const LIMITE_BYTES = 50 * 1024 * 1024

export function CaixaEnvio({
  aoEnviarTexto,
  aoEnviarArquivo,
  desabilitado,
  motivoDesabilitado,
}: {
  /** Se devolver uma promessa que rejeita (ex.: a conversa não pôde ser criada), o texto volta para a caixa. */
  aoEnviarTexto: (texto: string) => void | Promise<unknown>
  aoEnviarArquivo: (arquivo: File, tipo: TipoArquivo) => void
  desabilitado?: boolean
  motivoDesabilitado?: string
}) {
  const [texto, setTexto] = useState('')
  const area = useRef<HTMLTextAreaElement>(null)
  const inputArquivo = useRef<HTMLInputElement>(null)
  const gravador = useGravadorAudio()
  const finalizacaoAtual = useRef<Promise<File | null> | null>(null)

  useEffect(() => {
    if (gravador.erro) {
      toast.error(gravador.erro)
      gravador.limparErro()
    }
  }, [gravador])

  useEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [texto])

  function enviar() {
    const limpo = texto.trim()
    if (!limpo || desabilitado) return
    const resultado = aoEnviarTexto(limpo)
    setTexto('')
    if (resultado) resultado.catch(() => setTexto((atual) => (atual.trim() ? atual : limpo)))
  }

  function aoTeclar(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      enviar()
    }
  }

  function aoEscolherArquivo(lista: FileList | null) {
    const arquivo = lista?.[0]
    if (inputArquivo.current) inputArquivo.current.value = ''
    if (!arquivo) return
    if (arquivo.size > LIMITE_BYTES) {
      toast.error('Arquivo maior que 50 MB.')
      return
    }
    aoEnviarArquivo(arquivo, arquivo.type.startsWith('image/') ? 'imagem' : 'documento')
  }

  async function enviarAudio() {
    // Clique duplo: `finalizar` devolve a mesma promise enquanto finaliza; só o primeiro clique envia.
    const finalizacao = gravador.finalizar()
    if (finalizacao === finalizacaoAtual.current) return
    finalizacaoAtual.current = finalizacao
    const arquivo = await finalizacao
    if (arquivo) aoEnviarArquivo(arquivo, 'audio')
    else toast.error('Gravação vazia.')
  }

  if (gravador.estado === 'gravando') {
    return (
      <div className="flex min-h-16 items-center gap-2 border-t border-borda bg-superficie-2 px-3 py-2.5">
        <Button
          variant="fantasma"
          tamanho="icone"
          aria-label="Cancelar gravação"
          onClick={gravador.cancelar}
          className="rounded-full text-texto-2 hover:text-perigo"
        >
          <Trash2 />
        </Button>
        <div
          className="flex h-11 flex-1 items-center gap-3 rounded-full bg-superficie px-4 shadow-ui"
          role="status"
          aria-live="polite"
        >
          <span aria-hidden className="size-2.5 shrink-0 animate-pulse rounded-full bg-gravando" />
          <span className="font-medium tabular-nums">{duracao(gravador.segundos)}</span>
          <span className="text-[13px] text-texto-3">Gravando</span>
          <span aria-hidden className="ml-auto hidden h-4 flex-1 items-center gap-[3px] overflow-hidden sm:flex">
            {Array.from({ length: 28 }, (_, i) => (
              <span
                key={i}
                className="w-[3px] shrink-0 animate-pulse rounded-full bg-borda-forte"
                style={{ height: `${30 + ((i * 37) % 70)}%`, animationDelay: `${(i % 7) * 120}ms` }}
              />
            ))}
          </span>
        </div>
        <Button tamanho="icone" aria-label="Enviar áudio" onClick={() => void enviarAudio()} className="size-11 rounded-full [&_svg]:size-5">
          <SendHorizontal />
        </Button>
      </div>
    )
  }

  const temTexto = texto.trim().length > 0

  return (
    <div className="flex min-h-16 items-end gap-1.5 border-t border-borda bg-superficie-2 px-3 py-2.5">
      <input
        ref={inputArquivo}
        type="file"
        className="hidden"
        accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip"
        onChange={(e) => aoEscolherArquivo(e.target.files)}
        data-testid="input-arquivo"
      />
      <Button
        variant="fantasma"
        tamanho="icone"
        aria-label="Anexar arquivo"
        disabled={desabilitado}
        onClick={() => inputArquivo.current?.click()}
        className="size-11 rounded-full text-texto-2 [&_svg]:size-5"
      >
        <Paperclip />
      </Button>
      <textarea
        ref={area}
        rows={1}
        value={texto}
        disabled={desabilitado}
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={aoTeclar}
        placeholder={desabilitado && motivoDesabilitado ? motivoDesabilitado : 'Digite uma mensagem'}
        aria-label="Mensagem"
        className={cn(
          'max-h-40 min-h-11 flex-1 resize-none rounded-[22px] border border-transparent bg-superficie px-4 py-[11px] text-[15px] leading-5 shadow-ui placeholder:text-texto-3 focus-visible:border-primaria focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-primaria/15 disabled:cursor-not-allowed disabled:opacity-70',
        )}
      />
      {temTexto ? (
        <Button tamanho="icone" aria-label="Enviar" onClick={enviar} disabled={desabilitado} className="size-11 rounded-full [&_svg]:size-5">
          <SendHorizontal />
        </Button>
      ) : (
        <Button
          variant="fantasma"
          tamanho="icone"
          aria-label="Gravar áudio"
          disabled={desabilitado || gravador.estado === 'pedindo'}
          onClick={() => void gravador.iniciar()}
          className="size-11 rounded-full text-texto-2 [&_svg]:size-5"
        >
          <Mic />
        </Button>
      )}
    </div>
  )
}
