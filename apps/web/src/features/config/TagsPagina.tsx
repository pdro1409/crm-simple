import { useState, type FormEvent } from 'react'
import { Pencil, Tag as IconeTag, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { EstadoErro, EstadoVazio } from '@/components/estado'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import type { CorTag, Tag } from '@/lib/tipos'
import { corValida } from '../tags/cores'
import { SeletorCor, TagChip } from '../tags/componentes'
import { useEditarTag, useExcluirTag, useTags } from '../tags/hooks'
import { Cartao, TituloSecao } from './partes'

export function TagsPagina() {
  const tags = useTags()
  const [editandoId, setEditandoId] = useState<string | null>(null)
  const [excluindo, setExcluindo] = useState<Tag | null>(null)
  const excluir = useExcluirTag()

  return (
    <div className="flex flex-col gap-4">
      <TituloSecao
        titulo="Tags"
        contagem={tags.data ? tags.data.length : undefined}
        descricao="Tags são criadas no painel do lead. Aqui você renomeia, troca a cor ou exclui."
      />
      <Cartao>
        {tags.isPending ? (
          <ul aria-busy="true" aria-label="Carregando tags" className="divide-y divide-borda">
            {[0, 1, 2, 3].map((i) => (
              <li key={i} className="flex min-h-12 items-center px-4 py-2">
                <Skeleton className="h-5 w-28 rounded-[5px]" />
              </li>
            ))}
          </ul>
        ) : tags.isError ? (
          <EstadoErro texto="Não foi possível carregar as tags." aoTentar={() => void tags.refetch()} />
        ) : tags.data.length === 0 ? (
          <EstadoVazio icone={<IconeTag />} titulo="Nenhuma tag ainda" texto="Tags são criadas no painel do lead." />
        ) : (
          <ul className="divide-y divide-borda">
            {tags.data.map((t) =>
              editandoId === t.id ? (
                <LinhaTagEdicao key={t.id} tag={t} aoFechar={() => setEditandoId(null)} />
              ) : (
                <li key={t.id} className="group flex min-h-12 items-center gap-2 px-4 py-2">
                  <div className="min-w-0 flex-1">
                    <TagChip tag={t} />
                  </div>
                  <Button variant="fantasma" tamanho="icone-sm" aria-label={`Editar ${t.nome}`} onClick={() => setEditandoId(t.id)}>
                    <Pencil />
                  </Button>
                  <Button variant="perigo-fantasma" tamanho="icone-sm" aria-label={`Excluir ${t.nome}`} onClick={() => setExcluindo(t)}>
                    <Trash2 />
                  </Button>
                </li>
              ),
            )}
          </ul>
        )}
      </Cartao>
      <ConfirmarDialog
        aberto={Boolean(excluindo)}
        aoMudar={(v) => !v && setExcluindo(null)}
        titulo={`Excluir a tag ${excluindo?.nome ?? ''}?`}
        descricao="Ela sai de todos os leads. Essa ação não pode ser desfeita."
        rotuloConfirmar="Excluir"
        destrutivo
        carregando={excluir.isPending}
        aoConfirmar={() =>
          excluindo &&
          excluir.mutate(excluindo.id, {
            onSuccess: () => toast.success('Tag excluída'),
            onSettled: () => setExcluindo(null),
          })
        }
      />
    </div>
  )
}

/** Linha em modo de edição: Enter salva, Esc cancela. */
function LinhaTagEdicao({ tag, aoFechar }: { tag: Tag; aoFechar: () => void }) {
  const [nome, setNome] = useState(tag.nome)
  const [cor, setCor] = useState<CorTag>(corValida(tag.cor))
  const editar = useEditarTag()
  const limpo = nome.trim()

  function salvar(e: FormEvent) {
    e.preventDefault()
    if (!limpo) return
    if (limpo === tag.nome && cor === corValida(tag.cor)) {
      aoFechar()
      return
    }
    editar.mutate(
      { id: tag.id, nome: limpo, cor },
      {
        onSuccess: () => {
          toast.success('Tag salva')
          aoFechar()
        },
      },
    )
  }

  return (
    <li className="bg-superficie-2 px-4 py-3">
      <form
        className="flex flex-col gap-3"
        aria-label={`Editar tag ${tag.nome}`}
        onSubmit={salvar}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            aoFechar()
          }
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <Input
            autoFocus
            aria-label="Nome da tag"
            required
            maxLength={40}
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            className="min-w-0 flex-1 basis-48"
          />
          <div className="flex shrink-0 gap-2">
            <Button variant="secundaria" tamanho="sm" onClick={aoFechar} disabled={editar.isPending}>
              Cancelar
            </Button>
            <Button type="submit" tamanho="sm" carregando={editar.isPending} disabled={!limpo}>
              Salvar
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SeletorCor valor={cor} aoMudar={setCor} />
          <span className="flex min-w-0 items-center gap-2 text-xs text-texto-3">
            Prévia <TagChip tag={{ nome: limpo || 'Tag', cor }} />
          </span>
        </div>
      </form>
    </li>
  )
}
