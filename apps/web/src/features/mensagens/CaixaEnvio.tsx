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
}: {
  aoEnviarTexto: (texto: string) => void
  aoEnviarArquivo: (arquivo: File, tipo: TipoArquivo) => void
  desabilitado?: boolean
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
    aoEnviarTexto(limpo)
    setTexto('')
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
      <div className="flex items-center gap-2 border-t border-borda bg-superficie px-3 py-2.5">
        <Button variant="fantasma" tamanho="icone" aria-label="Cancelar gravação" onClick={gravador.cancelar}>
          <Trash2 />
        </Button>
        <div className="flex flex-1 items-center gap-2" role="status" aria-live="polite">
          <span aria-hidden className="size-2.5 animate-pulse rounded-full bg-perigo" />
          <span className="font-medium tabular-nums">{duracao(gravador.segundos)}</span>
          <span className="text-[13px] text-texto-3">Gravando</span>
        </div>
        <Button tamanho="icone" aria-label="Enviar áudio" onClick={() => void enviarAudio()}>
          <SendHorizontal />
        </Button>
      </div>
    )
  }

  const temTexto = texto.trim().length > 0

  return (
    <div className="flex items-end gap-1.5 border-t border-borda bg-superficie px-3 py-2.5">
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
        placeholder="Mensagem"
        aria-label="Mensagem"
        className={cn(
          'max-h-40 min-h-9 flex-1 resize-none rounded-ui border border-borda bg-superficie-2 px-3 py-[7px] text-sm leading-5 placeholder:text-texto-3 focus-visible:border-primaria focus-visible:bg-superficie focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primaria/20',
        )}
      />
      {temTexto ? (
        <Button tamanho="icone" aria-label="Enviar" onClick={enviar} disabled={desabilitado}>
          <SendHorizontal />
        </Button>
      ) : (
        <Button
          variant="fantasma"
          tamanho="icone"
          aria-label="Gravar áudio"
          disabled={desabilitado || gravador.estado === 'pedindo'}
          onClick={() => void gravador.iniciar()}
        >
          <Mic />
        </Button>
      )}
    </div>
  )
}
