import { useEffect, useRef } from 'react'
import { Link, Navigate, useParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ReactFlowProvider } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { ChevronLeft, Monitor } from 'lucide-react'
import { EstadoErro, EstadoVazio } from '@/components/estado'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useMidiaQuery } from '@/lib/midia-query'
import { useRealtime } from '@/lib/realtime'
import { usePode } from '../auth/sessao'
import { AutomacaoNaoEncontrada, Editor } from './editor/Editor'
import { chaveAutomacao, useAutomacao } from './hooks'

/** `/automacoes/:id`: só com `automacoes.editar` (não há editor só de leitura), só a partir de 1024 px. */
export function EditorPagina() {
  const podeEditar = usePode('automacoes.editar')
  const { id = '' } = useParams()
  const desktop = useMidiaQuery('(min-width: 1024px)')
  if (!podeEditar) return <Navigate to="/automacoes" replace />
  if (!desktop) {
    return (
      <EstadoVazio
        className="h-full"
        icone={<Monitor />}
        titulo="Abra no computador para editar este fluxo"
        texto="O editor precisa de uma tela de pelo menos 1024 px."
        acao={
          <Button asChild variant="secundaria">
            <Link to="/automacoes">
              <ChevronLeft /> Voltar
            </Link>
          </Button>
        }
      />
    )
  }
  return <EditorCarregado key={id} id={id} />
}

function EditorCarregado({ id }: { id: string }) {
  const q = useAutomacao(id)
  const qc = useQueryClient()
  // Nome, status e grupo mudados por outra pessoa chegam por aqui (o rascunho em si só no Recarregar).
  const reler = () => void qc.invalidateQueries({ queryKey: chaveAutomacao(id) })
  useRealtime('automacoes', reler, { filtro: `id=eq.${id}`, eventos: ['UPDATE'], aoReconectar: reler })
  // Releitura que falha com o editor aberto: avisa e mantém o editor (desfazer e alterações continuam).
  // Só avisa quando o erro é novo (não o de uma carga anterior) e o editor já tem dados. No Recarregar, o aviso
  // é do próprio editor: este fica quieto uma vez.
  const erroVisto = useRef(q.errorUpdatedAt)
  const silenciar = useRef(false)
  const comDados = Boolean(q.data)
  useEffect(() => {
    if (q.errorUpdatedAt === erroVisto.current) return
    erroVisto.current = q.errorUpdatedAt
    if (silenciar.current) {
      silenciar.current = false
      return
    }
    if (comDados) toast.error('Não foi possível atualizar a automação. Mostrando a última versão carregada.')
  }, [q.errorUpdatedAt, comDados])
  if (q.isPending) return <EditorEsqueleto />
  if (q.isError && !q.data) {
    return <EstadoErro className="h-full" texto="Não foi possível abrir a automação." aoTentar={() => void q.refetch()} />
  }
  if (!q.data || !q.data.rascunho) return <AutomacaoNaoEncontrada />
  return (
    <ReactFlowProvider>
      <Editor
        automacao={q.data}
        recarregar={async () => {
          silenciar.current = true
          const r = await q.refetch()
          if (!r.error) silenciar.current = false
          if (r.error) throw r.error
          return r.data ?? null
        }}
      />
    </ReactFlowProvider>
  )
}

function EditorEsqueleto() {
  return (
    <div aria-busy="true" aria-label="Carregando automação" className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-16 items-center gap-3 border-b border-borda bg-superficie px-4">
        <Skeleton className="size-8" />
        <div className="flex flex-1 flex-col gap-1.5">
          <Skeleton className="h-5 w-64" />
          <Skeleton className="h-3.5 w-48" />
        </div>
        <Skeleton className="h-8 w-24" />
        <Skeleton className="h-8 w-24" />
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="flex w-[232px] flex-col gap-2 border-r border-borda bg-superficie p-3">
          {Array.from({ length: 10 }, (_, i) => (
            <Skeleton key={i} className="h-9" />
          ))}
        </div>
        <div className="flex flex-1 items-start justify-center bg-superficie-2 pt-24">
          <Skeleton className="h-20 w-[248px] rounded-cartao" />
        </div>
        <div className="flex w-[340px] flex-col gap-3 border-l border-borda bg-superficie p-4">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-16" />
          <Skeleton className="h-9" />
        </div>
      </div>
    </div>
  )
}
