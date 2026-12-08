import { useState, type FormEvent } from 'react'
import { NavLink, Outlet } from 'react-router'
import { Mail, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Cabecalho, EstadoErro, EstadoVazio } from '@/components/estado'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogRodape } from '@/components/ui/dialog'
import { Campo, Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { mensagemDeErro } from '@/lib/api'
import type { CorTag, Papel, Tag } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { useEuObrigatorio } from '../auth/sessao'
import { EditarFunilDialog, NovoFunilDialog } from '../funil/EditarFunil'
import { useFunis } from '../funil/hooks-funis'
import { corValida } from '../tags/cores'
import { SeletorCor, TagChip } from '../tags/componentes'
import { useEditarTag, useExcluirTag, useTags } from '../tags/hooks'
import { useConvidar, useMembros } from './hooks'

const ABAS = [
  { to: '/configuracoes/usuarios', rotulo: 'Usuários' },
  { to: '/configuracoes/tags', rotulo: 'Tags' },
  { to: '/configuracoes/funis', rotulo: 'Funis' },
]

export function ConfigLayout() {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <Cabecalho titulo="Configurações" />
      <nav className="flex gap-1 border-b border-borda bg-superficie px-5" aria-label="Configurações">
        {ABAS.map((a) => (
          <NavLink
            key={a.to}
            to={a.to}
            className={({ isActive }) =>
              cn(
                '-mb-px inline-flex h-10 items-center border-b-2 px-2.5 text-[13px] font-medium',
                isActive ? 'border-primaria text-texto' : 'border-transparent text-texto-2 hover:text-texto',
              )
            }
          >
            {a.rotulo}
          </NavLink>
        ))}
      </nav>
      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        <div className="mx-auto max-w-3xl">
          <Outlet />
        </div>
      </div>
    </div>
  )
}

function Cartao({ children }: { children: React.ReactNode }) {
  return <div className="overflow-hidden rounded-ui border border-borda bg-superficie shadow-ui">{children}</div>
}

const ROTULO_PAPEL: Record<Papel, string> = { admin: 'Admin', atendente: 'Atendente' }

export function UsuariosPagina() {
  const membros = useMembros()
  const eu = useEuObrigatorio()
  const [convidando, setConvidando] = useState(false)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Membros</h2>
        <Button onClick={() => setConvidando(true)}>
          <Mail /> Convidar
        </Button>
      </div>
      <Cartao>
        {membros.isPending ? (
          <div className="flex flex-col gap-2 p-4">
            <Skeleton className="h-9" />
            <Skeleton className="h-9" />
          </div>
        ) : membros.isError ? (
          <EstadoErro aoTentar={() => void membros.refetch()} />
        ) : (
          <ul className="divide-y divide-borda">
            {membros.data.map((m) => (
              <li key={m.usuario_id} className="flex min-h-12 items-center gap-3 px-4 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">
                    {m.nome}
                    {m.usuario_id === eu.usuarioId ? <span className="font-normal text-texto-3"> (você)</span> : null}
                  </p>
                  <p className="truncate text-xs text-texto-3">{m.email}</p>
                </div>
                <Badge tom={m.papel === 'admin' ? 'sucesso' : 'neutro'}>{ROTULO_PAPEL[m.papel]}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Cartao>
      <ConviteDialog aberto={convidando} aoMudar={setConvidando} />
    </div>
  )
}

function ConviteDialog({ aberto, aoMudar }: { aberto: boolean; aoMudar: (v: boolean) => void }) {
  const convidar = useConvidar()
  const [email, setEmail] = useState('')
  const [nome, setNome] = useState('')
  const [papel, setPapel] = useState<Papel>('atendente')
  const [erro, setErro] = useState<string | null>(null)

  function enviar(e: FormEvent) {
    e.preventDefault()
    setErro(null)
    convidar.mutate(
      { email: email.trim(), nome: nome.trim(), papel },
      {
        onSuccess: () => {
          toast.success(`Convite enviado para ${email.trim()}`)
          setEmail('')
          setNome('')
          setPapel('atendente')
          aoMudar(false)
        },
        onError: (err) => setErro(mensagemDeErro(err)),
      },
    )
  }

  return (
    <Dialog open={aberto} onOpenChange={aoMudar}>
      <DialogContent titulo="Convidar usuário">
        <form className="flex flex-col gap-4" onSubmit={enviar}>
          <Campo rotulo="Nome" htmlFor="cv-nome">
            <Input id="cv-nome" required maxLength={120} value={nome} onChange={(e) => setNome(e.target.value)} />
          </Campo>
          <Campo rotulo="E-mail" htmlFor="cv-email">
            <Input id="cv-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </Campo>
          <Campo rotulo="Papel" htmlFor="cv-papel" dica={papel === 'atendente' ? 'Recebe acesso a todas as conexões.' : 'Vê e configura tudo.'}>
            <Select value={papel} onValueChange={(v) => setPapel(v as Papel)}>
              <SelectTrigger id="cv-papel">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="atendente">Atendente</SelectItem>
                <SelectItem value="admin">Admin</SelectItem>
              </SelectContent>
            </Select>
          </Campo>
          {erro ? (
            <p role="alert" className="rounded-ui bg-perigo-suave px-3 py-2 text-[13px] text-perigo-texto">
              {erro}
            </p>
          ) : null}
          <DialogRodape>
            <Button variant="secundaria" onClick={() => aoMudar(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={convidar.isPending}>
              Enviar convite
            </Button>
          </DialogRodape>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function TagsPagina() {
  const tags = useTags()
  const [editando, setEditando] = useState<Tag | null>(null)
  const [excluindo, setExcluindo] = useState<Tag | null>(null)
  const excluir = useExcluirTag()

  return (
    <div className="flex flex-col gap-3">
      <h2 className="font-semibold">Tags</h2>
      <Cartao>
        {tags.isPending ? (
          <div className="flex flex-col gap-2 p-4">
            <Skeleton className="h-9" />
            <Skeleton className="h-9" />
          </div>
        ) : tags.isError ? (
          <EstadoErro aoTentar={() => void tags.refetch()} />
        ) : tags.data.length === 0 ? (
          <EstadoVazio titulo="Nenhuma tag" texto="Crie tags no painel do lead, em Mensagens." />
        ) : (
          <ul className="divide-y divide-borda">
            {tags.data.map((t) => (
              <li key={t.id} className="flex min-h-12 items-center gap-3 px-4 py-2">
                <div className="min-w-0 flex-1">
                  <TagChip tag={t} />
                </div>
                <Button variant="fantasma" tamanho="icone-sm" aria-label={`Editar ${t.nome}`} onClick={() => setEditando(t)}>
                  <Pencil />
                </Button>
                <Button
                  variant="fantasma"
                  tamanho="icone-sm"
                  aria-label={`Excluir ${t.nome}`}
                  className="hover:text-perigo"
                  onClick={() => setExcluindo(t)}
                >
                  <Trash2 />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Cartao>
      <Dialog open={Boolean(editando)} onOpenChange={(v) => !v && setEditando(null)}>
        {editando ? <EditarTagForm key={editando.id} tag={editando} aoFechar={() => setEditando(null)} /> : null}
      </Dialog>
      <ConfirmarDialog
        aberto={Boolean(excluindo)}
        aoMudar={(v) => !v && setExcluindo(null)}
        titulo={`Excluir a tag ${excluindo?.nome ?? ''}?`}
        descricao="Ela sai de todos os leads."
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

function EditarTagForm({ tag, aoFechar }: { tag: Tag; aoFechar: () => void }) {
  const [nome, setNome] = useState(tag.nome)
  const [cor, setCor] = useState<CorTag>(corValida(tag.cor))
  const editar = useEditarTag()
  return (
    <DialogContent titulo="Editar tag" largura="sm">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          editar.mutate({ id: tag.id, nome: nome.trim(), cor }, { onSuccess: () => aoFechar() })
        }}
      >
        <Campo rotulo="Nome" htmlFor="tag-nome">
          <Input id="tag-nome" required maxLength={40} value={nome} onChange={(e) => setNome(e.target.value)} />
        </Campo>
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium">Cor</span>
          <SeletorCor valor={cor} aoMudar={setCor} />
        </div>
        <p className="text-[13px] text-texto-2">
          Prévia: <TagChip tag={{ nome: nome || 'Tag', cor }} />
        </p>
        <DialogRodape>
          <Button variant="secundaria" onClick={aoFechar}>
            Cancelar
          </Button>
          <Button type="submit" disabled={editar.isPending || !nome.trim()}>
            Salvar
          </Button>
        </DialogRodape>
      </form>
    </DialogContent>
  )
}

export function FunisPagina() {
  const funis = useFunis()
  const [editandoId, setEditandoId] = useState<string | null>(null)
  const [criando, setCriando] = useState(false)
  const editando = funis.data?.find((f) => f.id === editandoId) ?? null

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Funis</h2>
        <Button onClick={() => setCriando(true)}>Novo funil</Button>
      </div>
      <Cartao>
        {funis.isPending ? (
          <div className="p-4">
            <Skeleton className="h-9" />
          </div>
        ) : funis.isError ? (
          <EstadoErro aoTentar={() => void funis.refetch()} />
        ) : (
          <ul className="divide-y divide-borda">
            {funis.data.map((f) => (
              <li key={f.id} className="flex min-h-12 items-center gap-3 px-4 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{f.nome}</p>
                  <p className="truncate text-xs text-texto-3">{f.etapas.map((e) => e.nome).join(' › ')}</p>
                </div>
                <Button variant="secundaria" tamanho="sm" onClick={() => setEditandoId(f.id)}>
                  Editar
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Cartao>
      <EditarFunilDialog funil={editando} aberto={Boolean(editando)} aoMudar={(v) => !v && setEditandoId(null)} />
      <NovoFunilDialog aberto={criando} aoMudar={setCriando} />
    </div>
  )
}
