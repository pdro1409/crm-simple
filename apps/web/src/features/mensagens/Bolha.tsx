import { useCallback, useRef, useState } from 'react'
import { AlertCircle, Check, CheckCheck, Clock, FileText, RotateCw, Smartphone } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { horaCurta } from '@/lib/formato'
import type { MensagemStatus } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { baixarMidia, useMidiaUrl, type MensagemVista } from './hooks-mensagens'

export function IconeStatus({ status }: { status: MensagemStatus }) {
  switch (status) {
    case 'pendente':
      return <Clock aria-label="Pendente" className="size-3.5" />
    case 'enviada':
      return <Check aria-label="Enviada" className="size-3.5" />
    case 'entregue':
      return <CheckCheck aria-label="Entregue" className="size-3.5" />
    case 'lida':
      return <CheckCheck aria-label="Lida" className="size-3.5 text-lida" />
    case 'falhou':
      return <AlertCircle aria-label="Falhou" className="size-3.5 text-perigo" />
    default:
      return null
  }
}

/**
 * URL assinada da mídia com renovação: se o elemento falha ao carregar (URL vencida),
 * pede uma URL nova uma vez; se a nova também falha, a mídia fica indisponível.
 */
function useMidia(path: string) {
  const url = useMidiaUrl(path)
  const renovou = useRef(false)
  const [falhou, setFalhou] = useState(false)
  const { refetch } = url
  const aoErro = useCallback(() => {
    if (renovou.current) {
      setFalhou(true)
      return
    }
    renovou.current = true
    void refetch()
  }, [refetch])
  const aoCarregar = useCallback(() => {
    renovou.current = false
  }, [])
  return { url: url.data, carregando: url.isPending, indisponivel: falhou || !url.data, aoErro, aoCarregar }
}

function MidiaImagem({ path, legenda }: { path: string; legenda: string | null }) {
  const midia = useMidia(path)
  const [aberta, setAberta] = useState(false)
  if (midia.carregando) return <Skeleton className="h-48 w-64 max-w-full" />
  if (midia.indisponivel) return <p className="text-[13px] italic text-texto-3">Imagem indisponível</p>
  return (
    <>
      <button type="button" onClick={() => setAberta(true)} className="block overflow-hidden rounded-[6px]" aria-label="Abrir imagem">
        <img
          src={midia.url}
          alt={legenda ?? 'Imagem'}
          className="max-h-72 w-auto max-w-full object-cover"
          loading="lazy"
          onError={midia.aoErro}
          onLoad={midia.aoCarregar}
        />
      </button>
      <Dialog open={aberta} onOpenChange={setAberta}>
        <DialogContent titulo="Imagem" largura="xl">
          <img src={midia.url} alt={legenda ?? 'Imagem'} className="mx-auto max-h-[75vh] w-auto" onError={midia.aoErro} />
        </DialogContent>
      </Dialog>
    </>
  )
}

function MidiaAudio({ path }: { path: string }) {
  const midia = useMidia(path)
  if (midia.carregando) return <Skeleton className="h-10 w-64" />
  if (midia.indisponivel) return <p className="text-[13px] italic text-texto-3">Áudio indisponível</p>
  return (
    <audio
      controls
      preload="metadata"
      src={midia.url}
      onError={midia.aoErro}
      onLoadedMetadata={midia.aoCarregar}
      className="h-10 w-64 max-w-full"
    />
  )
}

function MidiaVideo({ path }: { path: string }) {
  const midia = useMidia(path)
  if (midia.carregando) return <Skeleton className="h-48 w-64" />
  if (midia.indisponivel) return <p className="text-[13px] italic text-texto-3">Vídeo indisponível</p>
  return (
    <video
      controls
      preload="metadata"
      src={midia.url}
      onError={midia.aoErro}
      onLoadedMetadata={midia.aoCarregar}
      className="max-h-72 max-w-full rounded-[6px]"
    />
  )
}

/** Documento: a URL assinada (como anexo, com o nome original) é pedida no clique, então nunca está vencida. */
function MidiaDocumento({ path, nome, nomeOriginal }: { path: string | null; nome: string; nomeOriginal: string | null }) {
  const [baixando, setBaixando] = useState(false)
  const conteudo = (
    <>
      <FileText className="size-5 shrink-0 text-texto-3" aria-hidden />
      <span className="min-w-0 truncate font-medium">{nome}</span>
    </>
  )
  const classe = 'flex min-h-10 max-w-64 items-center gap-2 rounded-[6px] border border-borda bg-superficie/70 px-2.5'
  if (!path) return <div className={classe}>{conteudo}</div>

  async function baixar() {
    setBaixando(true)
    try {
      await baixarMidia(path!, nomeOriginal)
    } catch {
      toast.error('Não foi possível baixar o arquivo.')
    } finally {
      setBaixando(false)
    }
  }

  return (
    <button
      type="button"
      onClick={() => void baixar()}
      disabled={baixando}
      aria-label={`Baixar ${nome}`}
      className={cn(classe, 'text-left hover:bg-hover disabled:opacity-70')}
    >
      {conteudo}
    </button>
  )
}

function ConteudoMidia({ m }: { m: MensagemVista }) {
  if (!m.midia_path) {
    if (m.tipo === 'documento' || m.midia_nome)
      return <MidiaDocumento path={null} nome={m.midia_nome ?? 'Arquivo'} nomeOriginal={m.midia_nome} />
    return <p className="text-[13px] italic text-texto-3">Mídia indisponível</p>
  }
  switch (m.tipo) {
    case 'imagem':
      return <MidiaImagem path={m.midia_path} legenda={m.texto} />
    case 'audio':
      return <MidiaAudio path={m.midia_path} />
    case 'video':
      return <MidiaVideo path={m.midia_path} />
    default:
      return <MidiaDocumento path={m.midia_path} nome={m.midia_nome ?? 'Documento'} nomeOriginal={m.midia_nome} />
  }
}

export function Bolha({ mensagem: m, aoReenviar }: { mensagem: MensagemVista; aoReenviar?: (m: MensagemVista) => void }) {
  const saida = m.direcao === 'saida'
  const falhou = m.status === 'falhou'
  const erro = m.local?.erro ?? m.erro

  return (
    <div className={cn('flex w-full', saida ? 'justify-end' : 'justify-start')}>
      <div className={cn('flex max-w-[min(75%,36rem)] flex-col', saida ? 'items-end' : 'items-start')}>
        <div
          className={cn(
            'rounded-ui border px-2.5 py-1.5 shadow-ui',
            saida ? 'border-bolha-saida-borda bg-bolha-saida' : 'border-borda bg-bolha-entrada',
            falhou && 'border-perigo/40',
          )}
        >
          {m.tipo === 'nao_suportada' ? (
            <p className="whitespace-pre-wrap break-words italic text-texto-2">{m.texto?.trim() || 'Mensagem não suportada'}</p>
          ) : m.tipo === 'texto' ? (
            <p className="whitespace-pre-wrap break-words">{m.texto}</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              <ConteudoMidia m={m} />
              {m.texto && m.tipo !== 'audio' ? <p className="whitespace-pre-wrap break-words">{m.texto}</p> : null}
            </div>
          )}
          <div className="mt-0.5 flex items-center justify-end gap-1 text-[11px] text-texto-3">
            {m.origem === 'celular' ? (
              <span className="inline-flex items-center gap-0.5" title="Enviada pelo celular">
                <Smartphone className="size-3" aria-hidden /> pelo celular
              </span>
            ) : null}
            <time dateTime={m.criado_em}>{horaCurta(m.criado_em)}</time>
            {saida ? <IconeStatus status={m.status} /> : null}
          </div>
        </div>
        {falhou ? (
          <div className="mt-1 flex items-center gap-2 text-xs text-perigo">
            <span className="max-w-64 truncate" title={erro ?? undefined}>
              {erro || 'Não enviada'}
            </span>
            {aoReenviar ? (
              <button
                type="button"
                onClick={() => aoReenviar(m)}
                className="inline-flex h-7 items-center gap-1 rounded-[6px] px-1.5 font-medium hover:bg-perigo-suave"
              >
                <RotateCw className="size-3" /> Reenviar
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
