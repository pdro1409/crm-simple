import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { KanbanSquare, Plus, Settings2 } from 'lucide-react'
import { Cabecalho, EstadoErro, EstadoVazio } from '@/components/estado'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useEhAdmin } from '../auth/sessao'
import { useTags } from '../tags/hooks'
import { EditarFunilDialog, NovoFunilDialog } from './EditarFunil'
import { useFunis } from './hooks-funis'
import { useQuadroTempoReal } from './hooks-quadro'
import { Quadro } from './Quadro'

const TODAS = '__todas__'

export function FunilPagina() {
  const funis = useFunis()
  const { data: tags = [] } = useTags()
  const admin = useEhAdmin()
  const [params, setParams] = useSearchParams()
  const [editando, setEditando] = useState(false)
  const [criando, setCriando] = useState(false)
  useQuadroTempoReal()

  const lista = funis.data ?? []
  const funilId = params.get('funil')
  const funil = lista.find((f) => f.id === funilId) ?? lista[0] ?? null
  const tagId = params.get('tag')

  function definir(chave: string, valor: string | null) {
    const novo = new URLSearchParams(params)
    if (valor) novo.set(chave, valor)
    else novo.delete(chave)
    setParams(novo, { replace: true })
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Cabecalho titulo="Funil">
        <Select value={funil?.id ?? ''} onValueChange={(v) => definir('funil', v)}>
          <SelectTrigger aria-label="Funil" className="w-48">
            <SelectValue placeholder="Funil" />
          </SelectTrigger>
          <SelectContent>
            {lista.map((f) => (
              <SelectItem key={f.id} value={f.id}>
                {f.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={tagId ?? TODAS} onValueChange={(v) => definir('tag', v === TODAS ? null : v)}>
          <SelectTrigger aria-label="Filtrar por tag" className="w-40">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TODAS}>Todas as tags</SelectItem>
            {tags.map((t) => (
              <SelectItem key={t.id} value={t.id}>
                {t.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {admin ? (
          <>
            <Button variant="secundaria" onClick={() => setEditando(true)} disabled={!funil}>
              <Settings2 /> Editar funil
            </Button>
            <Button variant="secundaria" onClick={() => setCriando(true)}>
              <Plus /> Novo funil
            </Button>
          </>
        ) : null}
      </Cabecalho>

      <div className="min-h-0 flex-1">
        {funis.isPending ? (
          <div className="flex gap-3 p-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-96 w-72" />
            ))}
          </div>
        ) : funis.isError ? (
          <EstadoErro aoTentar={() => void funis.refetch()} />
        ) : !funil ? (
          <EstadoVazio icone={<KanbanSquare />} titulo="Nenhum funil" />
        ) : (
          <Quadro key={`${funil.id}:${tagId ?? ''}`} etapas={funil.etapas} tagId={tagId} />
        )}
      </div>

      <EditarFunilDialog funil={funil} aberto={editando} aoMudar={setEditando} aoExcluido={() => definir('funil', null)} />
      <NovoFunilDialog aberto={criando} aoMudar={setCriando} aoCriado={(id) => id && definir('funil', id)} />
    </div>
  )
}
