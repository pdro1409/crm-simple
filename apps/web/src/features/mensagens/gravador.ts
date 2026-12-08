import { useCallback, useEffect, useRef, useState } from 'react'

const MIMES_PREFERIDOS = ['audio/webm;codecs=opus', 'audio/mp4'] as const

type MediaRecorderEstatico = { isTypeSupported?: (mime: string) => boolean }

/** Primeiro mime suportado (`audio/webm;codecs=opus`, senão `audio/mp4`). `''` = padrão do navegador. */
export function escolherMimeAudio(
  MR: MediaRecorderEstatico | undefined = typeof MediaRecorder === 'undefined' ? undefined : MediaRecorder,
): string {
  if (!MR?.isTypeSupported) return ''
  for (const mime of MIMES_PREFERIDOS) if (MR.isTypeSupported(mime)) return mime
  return ''
}

export function extensaoAudio(mime: string): string {
  if (mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac')) return 'm4a'
  if (mime.includes('ogg')) return 'ogg'
  return 'webm'
}

export function mensagemErroMicrofone(erro: unknown): string {
  const nome = erro instanceof DOMException || erro instanceof Error ? erro.name : ''
  if (nome === 'NotAllowedError' || nome === 'SecurityError' || nome === 'PermissionDeniedError')
    return 'Permissão do microfone negada. Libere o microfone nas configurações do navegador.'
  if (nome === 'NotFoundError' || nome === 'DevicesNotFoundError') return 'Nenhum microfone encontrado.'
  if (nome === 'NotReadableError') return 'O microfone está em uso por outro app.'
  return 'Não foi possível acessar o microfone.'
}

export type EstadoGravador = 'ocioso' | 'pedindo' | 'gravando'

export function useGravadorAudio() {
  const [estado, setEstado] = useState<EstadoGravador>('ocioso')
  const [segundos, setSegundos] = useState(0)
  const [erro, setErro] = useState<string | null>(null)

  const recorder = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const pedacos = useRef<Blob[]>([])
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined)
  const inicio = useRef(0)
  const montado = useRef(true)
  const finalizando = useRef<Promise<File | null> | null>(null)

  const liberar = useCallback(() => {
    clearInterval(timer.current)
    stream.current?.getTracks().forEach((t) => t.stop())
    stream.current = null
    recorder.current = null
    pedacos.current = []
    setSegundos(0)
    setEstado('ocioso')
  }, [])

  useEffect(() => {
    montado.current = true
    return () => {
      montado.current = false
      clearInterval(timer.current)
      const r = recorder.current
      if (r && r.state !== 'inactive') {
        r.onstop = null
        r.stop()
      }
      stream.current?.getTracks().forEach((t) => t.stop())
      stream.current = null
      recorder.current = null
    }
  }, [])

  const iniciar = useCallback(async () => {
    setErro(null)
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErro('Este navegador não grava áudio.')
      return false
    }
    setEstado('pedindo')
    let midia: MediaStream
    try {
      midia = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (e) {
      if (!montado.current) return false
      setErro(mensagemErroMicrofone(e))
      setEstado('ocioso')
      return false
    }
    // O componente desmontou enquanto o navegador pedia o microfone: solta o microfone e não grava.
    if (!montado.current) {
      midia.getTracks().forEach((t) => t.stop())
      return false
    }
    const mime = escolherMimeAudio()
    const r = mime ? new MediaRecorder(midia, { mimeType: mime }) : new MediaRecorder(midia)
    pedacos.current = []
    r.ondataavailable = (ev: BlobEvent) => {
      if (ev.data && ev.data.size > 0) pedacos.current.push(ev.data)
    }
    stream.current = midia
    recorder.current = r
    r.start(250)
    inicio.current = Date.now()
    setSegundos(0)
    setEstado('gravando')
    timer.current = setInterval(() => setSegundos(Math.floor((Date.now() - inicio.current) / 1000)), 250)
    return true
  }, [])

  const cancelar = useCallback(() => {
    const r = recorder.current
    if (r && r.state !== 'inactive') {
      r.onstop = null
      r.stop()
    }
    liberar()
  }, [liberar])

  /** Para a gravação e devolve o arquivo de áudio. Chamadas repetidas enquanto finaliza recebem a mesma promise. */
  const finalizar = useCallback((): Promise<File | null> => {
    if (finalizando.current) return finalizando.current
    const promessa = new Promise<File | null>((resolve) => {
      const r = recorder.current
      if (!r || r.state === 'inactive') {
        liberar()
        resolve(null)
        return
      }
      r.onstop = () => {
        const tipo = r.mimeType || escolherMimeAudio() || 'audio/webm'
        const blob = new Blob(pedacos.current, { type: tipo })
        liberar()
        if (blob.size === 0) return resolve(null)
        resolve(new File([blob], `audio-${Date.now()}.${extensaoAudio(tipo)}`, { type: tipo }))
      }
      r.stop()
    }).finally(() => {
      finalizando.current = null
    })
    finalizando.current = promessa
    return promessa
  }, [liberar])

  return { estado, segundos, erro, limparErro: () => setErro(null), iniciar, cancelar, finalizar }
}
