import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Send, UserPlus, Users } from 'lucide-react'
import { toast } from 'sonner'
import { EstadoErro } from '@/components/estado'
import { Avatar } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogRodape } from '@/components/ui/dialog'
import { AvisoErro, Campo, Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError, mensagemDeErro } from '@/lib/api'
import type { Papel } from '@/lib/tipos'
import { useEuObrigatorio } from '../auth/sessao'
import { useConvidar, useMembrosAdmin, useReenviarConvite, type MembroAdmin } from './hooks'
import { Cartao, TituloSecao } from './partes'

const ROTULO_PAPEL: Record<Papel, string> = { admin: 'Admin', atendente: 'Atendente' }

export function UsuariosPagina() {
  const membros = useMembrosAdmin()
  const eu = useEuObrigatorio()
  const qc = useQueryClient()
  const reenviar = useReenviarConvite()
  const [convidando, setConvidando] = useState(false)

  function aoReenviar(m: MembroAdmin) {
    reenviar.mutate(m.usuarioId, {
      onSuccess: () => toast.success('Convite reenviado', { description: m.email }),
      onError: (e) => {
        toast.error(mensagemDeErro(e))
        // 409: a pessoa já entrou; a lista estava velha.
        if (e instanceof ApiError && e.status === 409) void qc.invalidateQueries({ queryKey: ['membros-admin'] })
      },
    })
  }

  const lista = membros.data ?? []

  return (
    <div className="flex flex-col gap-4">
      <TituloSecao titulo="Usuários" contagem={membros.data ? lista.length : undefined} descricao="Quem entra no CRM desta conta.">
        <Button onClick={() => setConvidando(true)}>
          <UserPlus /> Convidar
        </Button>
      </TituloSecao>
      <Cartao>
        {membros.isPending ? (
          <ul aria-busy="true" aria-label="Carregando usuários" className="divide-y divide-borda">
            {[0, 1, 2].map((i) => (
              <li key={i} className="flex min-h-16 items-center gap-3 px-4 py-3">
                <Skeleton className="size-9 rounded-full" />
                <div className="flex flex-1 flex-col gap-1.5">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3.5 w-56" />
                </div>
                <Skeleton className="hidden h-5 w-32 rounded-full sm:block" />
              </li>
            ))}
          </ul>
        ) : membros.isError ? (
          <EstadoErro texto="Não foi possível carregar os usuários." aoTentar={() => void membros.refetch()} />
        ) : (
          <>
            <ul className="divide-y divide-borda">
              {lista.map((m) => (
                <LinhaMembro
                  key={m.usuarioId}
                  membro={m}
                  souEu={m.usuarioId === eu.usuarioId}
                  reenviando={reenviar.isPending && reenviar.variables === m.usuarioId}
                  aoReenviar={() => aoReenviar(m)}
                />
              ))}
            </ul>
            {lista.length <= 1 ? (
              <div className="flex flex-col items-center gap-3 border-t border-borda bg-superficie-2 px-6 py-8 text-center">
                <span className="inline-flex size-10 items-center justify-center rounded-full bg-primaria-suave text-primaria-texto">
                  <Users className="size-5" aria-hidden />
                </span>
                <p className="text-[13px] text-texto-2">Você é o único usuário. Convide sua equipe.</p>
                <Button variant="secundaria" tamanho="sm" onClick={() => setConvidando(true)}>
                  <UserPlus /> Convidar
                </Button>
              </div>
            ) : null}
          </>
        )}
      </Cartao>
      <ConviteDialog aberto={convidando} aoMudar={setConvidando} />
    </div>
  )
}

export function LinhaMembro({
  membro: m,
  souEu,
  reenviando,
  aoReenviar,
}: {
  membro: MembroAdmin
  souEu: boolean
  reenviando: boolean
  aoReenviar: () => void
}) {
  const pendente = m.status === 'pendente'
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <Avatar nome={m.nome} semente={m.usuarioId} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium" title={m.nome}>
          {m.nome}
          {souEu ? <span className="font-normal text-texto-3"> (você)</span> : null}
        </p>
        <p className="truncate text-xs text-texto-3" title={m.email}>
          {m.email}
        </p>
      </div>
      <div className="flex basis-full flex-wrap items-center gap-2 pl-12 sm:basis-auto sm:justify-end sm:pl-0">
        <Badge tom={m.papel === 'admin' ? 'primaria' : 'contorno'}>{ROTULO_PAPEL[m.papel]}</Badge>
        <Badge tom={pendente ? 'aviso' : 'sucesso'}>{pendente ? 'Convite pendente' : 'Ativo'}</Badge>
        {pendente ? (
          <Button variant="secundaria" tamanho="sm" carregando={reenviando} onClick={aoReenviar} aria-label={`Reenviar convite para ${m.nome}`}>
            <Send /> Reenviar convite
          </Button>
        ) : null}
      </div>
    </li>
  )
}

function ConviteDialog({ aberto, aoMudar }: { aberto: boolean; aoMudar: (v: boolean) => void }) {
  const convidar = useConvidar()
  const [email, setEmail] = useState('')
  const [nome, setNome] = useState('')
  const [papel, setPapel] = useState<Papel>('atendente')
  const [erro, setErro] = useState<string | null>(null)

  function limpar() {
    setEmail('')
    setNome('')
    setPapel('atendente')
    setErro(null)
  }

  function enviar(e: FormEvent) {
    e.preventDefault()
    setErro(null)
    const destino = email.trim()
    convidar.mutate(
      { email: destino, nome: nome.trim(), papel },
      {
        onSuccess: () => {
          toast.success('Convite enviado', { description: destino })
          limpar()
          aoMudar(false)
        },
        onError: (err) =>
          setErro(
            err instanceof ApiError && err.status === 409
              ? err.message || 'Este e-mail já tem acesso a uma conta.'
              : mensagemDeErro(err),
          ),
      },
    )
  }

  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        if (convidar.isPending) return
        if (!v) limpar()
        aoMudar(v)
      }}
    >
      <DialogContent titulo="Convidar usuário" descricao="A pessoa recebe um e-mail para definir a senha.">
        <form className="flex flex-col gap-4" onSubmit={enviar}>
          <Campo rotulo="Nome" htmlFor="cv-nome">
            <Input id="cv-nome" required maxLength={120} autoComplete="off" value={nome} onChange={(e) => setNome(e.target.value)} />
          </Campo>
          <Campo rotulo="E-mail" htmlFor="cv-email">
            <Input
              id="cv-email"
              type="email"
              inputMode="email"
              autoComplete="off"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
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
          <AvisoErro texto={erro} />
          <DialogRodape>
            <Button variant="secundaria" disabled={convidar.isPending} onClick={() => aoMudar(false)}>
              Cancelar
            </Button>
            <Button type="submit" carregando={convidar.isPending}>
              Enviar convite
            </Button>
          </DialogRodape>
        </form>
      </DialogContent>
    </Dialog>
  )
}
