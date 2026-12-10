import { useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Send, UserPlus, Users } from 'lucide-react'
import { toast } from 'sonner'
import { EstadoErro } from '@/components/estado'
import { AvatarMembro } from '@/components/avatar-membro'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogRodape } from '@/components/ui/dialog'
import { AvisoErro, Campo, Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError, mensagemDeErro } from '@/lib/api'
import { useEuObrigatorio } from '../auth/sessao'
import { cargoPadraoConvite, useCargos, type Cargo } from '../cargos/hooks'
import { useConvidar, useMapaMembros, useMembrosAdmin, useReenviarConvite, useTrocarCargo, type MembroAdmin } from './hooks'
import { Cartao, TituloSecao } from './partes'

export const AVISO_SEM_ADMINISTRADOR = 'A conta precisa de pelo menos um Administrador.'

export function UsuariosPagina() {
  const membros = useMembrosAdmin()
  const eu = useEuObrigatorio()
  const qc = useQueryClient()
  const reenviar = useReenviarConvite()
  const cargos = useCargos()
  const trocar = useTrocarCargo()
  const [convidando, setConvidando] = useState(false)
  /** Troca do próprio cargo esperando confirmação. */
  const [minhaTroca, setMinhaTroca] = useState<{ membro: MembroAdmin; cargoId: string } | null>(null)

  function aoEscolherCargo(m: MembroAdmin, cargoId: string) {
    if (cargoId === m.cargo.id) return
    if (m.usuarioId === eu.usuarioId) setMinhaTroca({ membro: m, cargoId })
    else trocarCargo(m, cargoId)
  }

  function trocarCargo(m: MembroAdmin, cargoId: string) {
    trocar.mutate(
      { usuarioId: m.usuarioId, cargoId },
      {
        onSuccess: (r) => toast.success('Cargo alterado', { description: `${m.nome} · ${r?.cargo.nome ?? ''}` }),
        onError: (e) =>
          toast.error(e instanceof ApiError && e.codigo === 'conta_sem_administrador' ? AVISO_SEM_ADMINISTRADOR : mensagemDeErro(e)),
        onSettled: () => setMinhaTroca(null),
      },
    )
  }

  const novoCargo = minhaTroca ? cargos.data?.find((c) => c.id === minhaTroca.cargoId) : undefined
  const perdeAdmin = Boolean(minhaTroca?.membro.cargo.acessoTotal && !novoCargo?.acessoTotal)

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
  const administradores = lista.filter((m) => m.cargo.acessoTotal).length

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
                  cargos={cargos.data ?? [m.cargo]}
                  ultimoAdministrador={m.cargo.acessoTotal && administradores <= 1}
                  trocandoCargo={trocar.isPending && trocar.variables?.usuarioId === m.usuarioId}
                  aoTrocarCargo={(cargoId) => aoEscolherCargo(m, cargoId)}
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
      <ConfirmarDialog
        aberto={minhaTroca !== null}
        aoMudar={(v) => !v && !trocar.isPending && setMinhaTroca(null)}
        titulo={`Trocar seu cargo para ${novoCargo?.nome ?? ''}?`}
        descricao={perdeAdmin ? 'Você vai perder acesso a Cargos e Usuários.' : 'Suas permissões mudam na hora.'}
        rotuloConfirmar="Trocar cargo"
        destrutivo={perdeAdmin}
        carregando={trocar.isPending}
        aoConfirmar={() => minhaTroca && trocarCargo(minhaTroca.membro, minhaTroca.cargoId)}
      />
      <ConviteDialog aberto={convidando} aoMudar={setConvidando} cargos={cargos.data ?? []} />
    </div>
  )
}

export function LinhaMembro({
  membro: m,
  souEu,
  cargos,
  ultimoAdministrador,
  trocandoCargo,
  aoTrocarCargo,
  reenviando,
  aoReenviar,
}: {
  membro: MembroAdmin
  souEu: boolean
  cargos: readonly Pick<Cargo, 'id' | 'nome'>[]
  /** Único usuário com acesso total: o cargo dele não muda. */
  ultimoAdministrador: boolean
  trocandoCargo: boolean
  aoTrocarCargo: (cargoId: string) => void
  reenviando: boolean
  aoReenviar: () => void
}) {
  const pendente = m.status === 'pendente'
  const fotoPath = useMapaMembros().get(m.usuarioId)?.foto_path ?? null
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <AvatarMembro membro={{ usuario_id: m.usuarioId, nome: m.nome, foto_path: fotoPath }} />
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
        <Select value={m.cargo.id} onValueChange={aoTrocarCargo} disabled={ultimoAdministrador || trocandoCargo}>
          <SelectTrigger
            aria-label={`Cargo de ${m.nome}`}
            title={ultimoAdministrador ? AVISO_SEM_ADMINISTRADOR : undefined}
            className="h-8 w-40 text-[13px]"
          >
            <SelectValue>{m.cargo.nome}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {cargos.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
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

function ConviteDialog({
  aberto,
  aoMudar,
  cargos,
}: {
  aberto: boolean
  aoMudar: (v: boolean) => void
  cargos: readonly Cargo[]
}) {
  const convidar = useConvidar()
  const [email, setEmail] = useState('')
  const [nome, setNome] = useState('')
  const [escolhido, setEscolhido] = useState<string | null>(null)
  const [erro, setErro] = useState<string | null>(null)
  const cargoId = escolhido ?? cargoPadraoConvite(cargos)

  function limpar() {
    setEmail('')
    setNome('')
    setEscolhido(null)
    setErro(null)
  }

  function enviar(e: FormEvent) {
    e.preventDefault()
    if (!cargoId) return
    setErro(null)
    const destino = email.trim()
    convidar.mutate(
      { email: destino, nome: nome.trim(), cargoId },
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
          <Campo rotulo="Cargo" htmlFor="cv-cargo">
            <Select value={cargoId ?? ''} onValueChange={setEscolhido}>
              <SelectTrigger id="cv-cargo">
                <SelectValue placeholder="Escolha o cargo" />
              </SelectTrigger>
              <SelectContent>
                {cargos.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Campo>
          <AvisoErro texto={erro} />
          <DialogRodape>
            <Button variant="secundaria" disabled={convidar.isPending} onClick={() => aoMudar(false)}>
              Cancelar
            </Button>
            <Button type="submit" carregando={convidar.isPending} disabled={!cargoId}>
              Enviar convite
            </Button>
          </DialogRodape>
        </form>
      </DialogContent>
    </Dialog>
  )
}
