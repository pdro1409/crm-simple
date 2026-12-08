import { Fragment, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Link } from 'react-router'
import { ArrowLeft, PanelRight, WifiOff } from 'lucide-react'
import { EstadoErro, EstadoVazio } from '@/components/estado'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { chaveDia, formatarTelefone, nomeOuTelefone, rotuloDia } from '@/lib/formato'
import { useMapaConexoes } from '../conexoes/hooks'
import { Bolha } from './Bolha'
import { CaixaEnvio } from './CaixaEnvio'
import { useMarcarLida, type ConversaDetalhe } from './hooks-conversas'
import {
  achatarMensagens,
  useEnviarMensagem,
  useMensagens,
  useMensagensTempoReal,
  useReenviar,
  type MensagemVista,
} from './hooks-mensagens'

export function Chat({ conversa, aoAbrirPainel }: { conversa: ConversaDetalhe; aoAbrirPainel: () => void }) {
  const conexao = useMapaConexoes().get(conversa.conexao_id)
  const nome = nomeOuTelefone(conversa.lead.nome, conversa.lead.telefone)
  const desconectada = conexao && conexao.status !== 'conectado'

  useMarcarComoLida(conversa)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex min-h-14 items-center gap-3 border-b border-borda bg-superficie px-3 py-2">
        <Button asChild variant="fantasma" tamanho="icone" className="md:hidden">
          <Link to="/mensagens" aria-label="Voltar para a lista">
            <ArrowLeft />
          </Link>
        </Button>
        <Avatar nome={nome} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{nome}</p>
          <p className="truncate text-xs text-texto-3">
            {formatarTelefone(conversa.lead.telefone)}
            {conexao ? ` · ${conexao.nome}` : ''}
          </p>
        </div>
        <Button variant="fantasma" tamanho="icone" className="xl:hidden" aria-label="Dados do lead" onClick={aoAbrirPainel}>
          <PanelRight />
        </Button>
      </header>
      {desconectada ? (
        <div role="status" className="flex items-center gap-2 border-b border-aviso-borda bg-aviso-suave px-4 py-2 text-[13px] text-aviso-texto">
          <WifiOff className="size-4 shrink-0" aria-hidden />
          Conexão desconectada — mensagens não serão entregues
        </div>
      ) : null}
      <Historico key={conversa.id} conversaId={conversa.id} />
    </div>
  )
}

function useMarcarComoLida(conversa: ConversaDetalhe) {
  const marcar = useMarcarLida()
  const ultimo = useRef<string | null>(null)
  const { mutate } = marcar
  useEffect(() => {
    if (conversa.nao_lidas <= 0) {
      ultimo.current = null
      return
    }
    const chave = `${conversa.id}:${conversa.nao_lidas}`
    if (ultimo.current === chave) return
    ultimo.current = chave
    mutate(conversa.id)
  }, [conversa.id, conversa.nao_lidas, mutate])
}

function Historico({ conversaId }: { conversaId: string }) {
  const consulta = useMensagens(conversaId)
  useMensagensTempoReal(conversaId)
  const { enviar } = useEnviarMensagem(conversaId)
  const reenviar = useReenviar(conversaId)

  const mensagens = useMemo(() => achatarMensagens(consulta.data?.pages), [consulta.data])
  const rolagem = useRef<HTMLDivElement>(null)
  const ancora = useRef<{ altura: number; topo: number } | null>(null)
  const pertoDoFim = useRef(true)
  const ultimaId = mensagens[mensagens.length - 1]?.id
  const primeiraId = mensagens[0]?.id

  // Mantém a posição ao carregar mensagens antigas; desce quando chega mensagem nova.
  useLayoutEffect(() => {
    const el = rolagem.current
    if (!el) return
    if (ancora.current) {
      el.scrollTop = el.scrollHeight - ancora.current.altura + ancora.current.topo
      ancora.current = null
      return
    }
    if (pertoDoFim.current) el.scrollTop = el.scrollHeight
  }, [primeiraId, ultimaId, mensagens.length])

  const { hasNextPage, isFetchingNextPage, fetchNextPage } = consulta

  function aoRolar() {
    const el = rolagem.current
    if (!el) return
    pertoDoFim.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120
    if (el.scrollTop < 80 && hasNextPage && !isFetchingNextPage) {
      ancora.current = { altura: el.scrollHeight, topo: el.scrollTop }
      void fetchNextPage()
    }
  }

  function aoReenviar(m: MensagemVista) {
    if (m.local?.reenviar) m.local.reenviar()
    else reenviar.mutate(m.id)
  }

  function enviarEDescer(f: () => void) {
    pertoDoFim.current = true
    f()
  }

  return (
    <>
      <div ref={rolagem} onScroll={aoRolar} className="min-h-0 flex-1 overflow-y-auto bg-fundo px-4 py-3">
        {consulta.isPending ? (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-10 w-1/2" />
            <Skeleton className="ml-auto h-10 w-1/3" />
            <Skeleton className="h-16 w-2/5" />
          </div>
        ) : consulta.isError ? (
          <EstadoErro texto="Não foi possível carregar as mensagens." aoTentar={() => void consulta.refetch()} />
        ) : mensagens.length === 0 ? (
          <EstadoVazio titulo="Sem mensagens" />
        ) : (
          <div className="mx-auto flex max-w-4xl flex-col gap-1.5">
            <div className="flex h-6 justify-center">
              {isFetchingNextPage ? <Spinner /> : !hasNextPage ? <span className="text-[11px] text-texto-3">Início da conversa</span> : null}
            </div>
            {mensagens.map((m, i) => {
              const anterior = mensagens[i - 1]
              const novoDia = !anterior || chaveDia(anterior.criado_em) !== chaveDia(m.criado_em)
              return (
                <Fragment key={m.id}>
                  {novoDia ? (
                    <div className="my-2 flex justify-center" role="separator" aria-label={rotuloDia(m.criado_em)}>
                      <span className="rounded-full border border-borda bg-superficie px-2.5 py-0.5 text-[11px] font-medium text-texto-2">
                        {rotuloDia(m.criado_em)}
                      </span>
                    </div>
                  ) : null}
                  <Bolha mensagem={m} aoReenviar={aoReenviar} />
                </Fragment>
              )
            })}
          </div>
        )}
      </div>
      <CaixaEnvio
        aoEnviarTexto={(texto) => enviarEDescer(() => enviar({ tipo: 'texto', texto }))}
        aoEnviarArquivo={(arquivo, tipo) => enviarEDescer(() => enviar({ tipo, arquivo }))}
      />
    </>
  )
}
