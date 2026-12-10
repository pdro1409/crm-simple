import { useState } from 'react'
import { Copy, IdCard, Lock, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { EstadoErro } from '@/components/estado'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { mensagemDeErro } from '@/lib/api'
import { Cartao, TituloSecao } from '../config/partes'
import { EditorCargoDialog } from './EditorCargo'
import { resumoAlcance, useCargos, useDuplicarCargo, useExcluirCargo, type Cargo } from './hooks'

const rotuloUsuarios = (n: number) => (n === 1 ? '1 usuário' : `${n} usuários`)


export function CargosPagina() {
  const cargos = useCargos()
  const duplicar = useDuplicarCargo()
  const [editor, setEditor] = useState<{ cargo: Cargo | null } | null>(null)
  const [excluindo, setExcluindo] = useState<Cargo | null>(null)
  const lista = cargos.data ?? []

  function aoDuplicar(c: Cargo) {
    duplicar.mutate(c.id, {
      onSuccess: (copia) => toast.success('Cargo duplicado', { description: copia?.nome }),
      onError: (e) => toast.error(mensagemDeErro(e)),
    })
  }

  const novo = () => setEditor({ cargo: null })

  return (
    <div className="flex flex-col gap-4">
      <TituloSecao titulo="Cargos" contagem={cargos.data ? lista.length : undefined} descricao="O que cada usuário vê e faz.">
        <Button onClick={novo}>
          <Plus /> Novo cargo
        </Button>
      </TituloSecao>
      <Cartao>
        {cargos.isPending ? (
          <ul aria-busy="true" aria-label="Carregando cargos" className="divide-y divide-borda">
            {[0, 1, 2].map((i) => (
              <li key={i} className="flex min-h-14 items-center gap-3 px-4 py-2.5">
                <div className="flex flex-1 flex-col gap-1.5">
                  <Skeleton className="h-4 w-36" />
                  <Skeleton className="h-3 w-20" />
                </div>
              </li>
            ))}
          </ul>
        ) : cargos.isError ? (
          <EstadoErro texto="Não foi possível carregar os cargos." aoTentar={() => void cargos.refetch()} />
        ) : (
          <>
            <ul className="divide-y divide-borda">
              {lista.map((c) => (
                <LinhaCargo
                  key={c.id}
                  cargo={c}
                  duplicando={duplicar.isPending && duplicar.variables === c.id}
                  aoEditar={() => setEditor({ cargo: c })}
                  aoDuplicar={() => aoDuplicar(c)}
                  aoExcluir={() => setExcluindo(c)}
                />
              ))}
            </ul>
            {lista.every((c) => c.sistema) ? (
              <div className="flex flex-col items-center gap-3 border-t border-borda bg-superficie-2 px-6 py-8 text-center">
                <span className="inline-flex size-10 items-center justify-center rounded-full bg-primaria-suave text-primaria-texto">
                  <IdCard className="size-5" aria-hidden />
                </span>
                <p className="text-[13px] text-texto-2">Nenhum cargo além do Administrador.</p>
                <Button variant="secundaria" tamanho="sm" onClick={novo}>
                  <Plus /> Novo cargo
                </Button>
              </div>
            ) : null}
          </>
        )}
      </Cartao>
      <EditorCargoDialog aberto={editor !== null} cargo={editor?.cargo ?? null} aoFechar={() => setEditor(null)} />
      <ExcluirCargoDialog key={excluindo?.id ?? 'nenhum'} cargo={excluindo} cargos={lista} aoFechar={() => setExcluindo(null)} />
    </div>
  )
}

function LinhaCargo({
  cargo: c,
  duplicando,
  aoEditar,
  aoDuplicar,
  aoExcluir,
}: {
  cargo: Cargo
  duplicando: boolean
  aoEditar: () => void
  aoDuplicar: () => void
  aoExcluir: () => void
}) {
  return (
    <li className="flex min-h-14 items-center gap-2 px-4 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
          <span className="truncate" title={c.nome}>
            {c.nome}
          </span>
          {c.acessoTotal ? (
            <Badge tom="primaria">
              <Lock aria-hidden /> Acesso total
            </Badge>
          ) : null}
        </p>
        <p className="text-xs tabular-nums text-texto-3">
          {[rotuloUsuarios(c.membros), ...resumoAlcance(c)].join(' · ')}
        </p>
      </div>
      {c.sistema ? null : (
        <div className="flex shrink-0 items-center gap-1">
          <Button variant="fantasma" tamanho="icone-sm" aria-label={`Editar ${c.nome}`} title="Editar" onClick={aoEditar}>
            <Pencil />
          </Button>
          <Button
            variant="fantasma"
            tamanho="icone-sm"
            aria-label={`Duplicar ${c.nome}`}
            title="Duplicar"
            carregando={duplicando}
            onClick={aoDuplicar}
          >
            <Copy />
          </Button>
          <Button variant="perigo-fantasma" tamanho="icone-sm" aria-label={`Excluir ${c.nome}`} title="Excluir" onClick={aoExcluir}>
            <Trash2 />
          </Button>
        </div>
      )}
    </li>
  )
}

/** Sem usuários: confirmação simples. Com usuários: escolher para qual cargo eles vão. */
function ExcluirCargoDialog({ cargo, cargos, aoFechar }: { cargo: Cargo | null; cargos: Cargo[]; aoFechar: () => void }) {
  const excluir = useExcluirCargo()
  const [substitutoId, setSubstitutoId] = useState('')
  const n = cargo?.membros ?? 0
  // O Administrador não entra: mover gente para lá daria acesso total sem querer.
  const outros = cargos.filter((c) => c.id !== cargo?.id && !c.sistema)

  function confirmar() {
    if (!cargo) return
    excluir.mutate(
      { id: cargo.id, substitutoId: n > 0 ? substitutoId : null },
      {
        onSuccess: (r) => {
          const destino = outros.find((c) => c.id === substitutoId)?.nome
          const movidos = r?.membrosMovidos ?? 0
          toast.success('Cargo excluído', {
            description: movidos > 0 && destino ? `${rotuloUsuarios(movidos)} → ${destino}` : undefined,
          })
          aoFechar()
        },
        onError: (e) => toast.error(mensagemDeErro(e)),
      },
    )
  }

  return (
    <ConfirmarDialog
      aberto={Boolean(cargo)}
      aoMudar={(v) => !v && !excluir.isPending && aoFechar()}
      titulo={`Excluir o cargo ${cargo?.nome ?? ''}?`}
      descricao={n > 0 ? `${rotuloUsuarios(n)} ${n === 1 ? 'usa' : 'usam'} este cargo. Mover para:` : 'Essa ação não pode ser desfeita.'}
      rotuloConfirmar="Excluir"
      destrutivo
      carregando={excluir.isPending}
      desabilitado={n > 0 && !substitutoId}
      aoConfirmar={confirmar}
    >
      {n > 0 ? (
        <Select value={substitutoId} onValueChange={setSubstitutoId}>
          <SelectTrigger aria-label="Mover para">
            <SelectValue placeholder="Escolha o cargo" />
          </SelectTrigger>
          <SelectContent>
            {outros.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
    </ConfirmarDialog>
  )
}
