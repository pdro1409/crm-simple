import { MoreHorizontal, Pencil, PlugZap, QrCode, RefreshCw, Smartphone, Trash2, Users } from 'lucide-react'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { formatarTelefone } from '@/lib/formato'
import type { Conexao } from '@/lib/tipos'
import { cn } from '@/lib/utils'
import { desde, tokenMascarado } from './hooks'
import { SeloStatus } from './status'

export type AtendenteComAcesso = { usuarioId: string; nome: string }

const FAIXA: Record<Conexao['status'], string> = {
  conectado: 'bg-sucesso',
  aguardando_qr: 'bg-aviso',
  desconectado: 'bg-perigo',
}

export function CartaoConexao({
  conexao: c,
  funil,
  atendentes,
  sincronizando,
  aoQr,
  aoEditar,
  aoUsuarios,
  aoDesconectar,
  aoExcluir,
  aoSincronizar,
}: {
  conexao: Conexao
  funil: string
  /** `undefined` enquanto carrega. */
  atendentes: AtendenteComAcesso[] | undefined
  sincronizando?: boolean
  aoQr: () => void
  aoEditar: () => void
  aoUsuarios: () => void
  aoDesconectar: () => void
  aoExcluir: () => void
  aoSincronizar: () => void
}) {
  const conectado = c.status === 'conectado'
  const quando = desde(c.status_atualizado_em)

  return (
    <article
      aria-label={c.nome}
      className="relative flex min-w-0 flex-col overflow-hidden rounded-cartao border border-borda bg-superficie shadow-cartao"
    >
      <span aria-hidden className={cn('absolute inset-x-0 top-0 h-0.5', FAIXA[c.status])} />

      <header className="flex items-start gap-3 px-4 pb-3 pt-4">
        <span
          aria-hidden
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-ui bg-superficie-2 text-texto-2 ring-1 ring-inset ring-borda"
        >
          <Smartphone className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold leading-5" title={c.nome}>
            {c.nome}
          </h2>
          <p className="truncate text-[13px] tabular-nums text-texto-2">
            {c.numero ? formatarTelefone(c.numero) : <span className="text-texto-3">Sem número</span>}
          </p>
        </div>
        <Menu>
          <MenuTrigger asChild>
            <Button variant="fantasma" tamanho="icone-sm" aria-label={`Ações de ${c.nome}`} className="-mr-1.5 -mt-1">
              <MoreHorizontal />
            </Button>
          </MenuTrigger>
          <MenuContent align="end">
            {!conectado ? (
              <MenuItem onSelect={aoQr}>
                <QrCode /> Conectar (QR)
              </MenuItem>
            ) : null}
            <MenuItem onSelect={aoSincronizar}>
              <RefreshCw /> Atualizar status
            </MenuItem>
            <MenuItem onSelect={aoEditar}>
              <Pencil /> Editar
            </MenuItem>
            <MenuItem onSelect={aoUsuarios}>
              <Users /> Usuários com acesso
            </MenuItem>
            <MenuSeparator />
            {c.status !== 'desconectado' ? (
              <MenuItem destrutivo onSelect={aoDesconectar}>
                <PlugZap /> Desconectar
              </MenuItem>
            ) : null}
            <MenuItem destrutivo onSelect={aoExcluir}>
              <Trash2 /> Excluir
            </MenuItem>
          </MenuContent>
        </Menu>
      </header>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 pb-3">
        <SeloStatus status={c.status} />
        {quando ? <span className="text-xs tabular-nums text-texto-3">desde {quando}</span> : null}
        {sincronizando ? <span className="text-xs text-texto-3">Atualizando…</span> : null}
      </div>

      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 border-t border-borda px-4 py-3 text-[13px]">
        <dt className="text-texto-3">Instância</dt>
        <dd className="truncate font-mono text-xs leading-5 text-texto-2" title={c.instancia}>
          {c.instancia}
        </dd>
        <dt className="text-texto-3">Funil de entrada</dt>
        <dd className="truncate text-texto" title={funil}>
          {funil}
        </dd>
        <dt className="text-texto-3">Token</dt>
        <dd className="font-mono text-xs leading-5 text-texto-2">{tokenMascarado(c.token_final4)}</dd>
        <dt className="text-texto-3">Atendentes</dt>
        <dd className="min-w-0">
          <ResumoAtendentes atendentes={atendentes} />
        </dd>
      </dl>

      <footer className="mt-auto flex items-center justify-end gap-2 border-t border-borda bg-superficie-2 px-4 py-2.5">
        {conectado ? (
          <Button variant="fantasma" tamanho="sm" onClick={aoUsuarios}>
            <Users /> Acesso
          </Button>
        ) : (
          <Button tamanho="sm" onClick={aoQr}>
            <QrCode /> Conectar
          </Button>
        )}
      </footer>
    </article>
  )
}

function ResumoAtendentes({ atendentes }: { atendentes: AtendenteComAcesso[] | undefined }) {
  if (!atendentes) return <Skeleton className="h-5 w-24" />
  if (atendentes.length === 0) return <span className="text-texto-3">Só admins</span>
  const visiveis = atendentes.slice(0, 3)
  const rotulo = atendentes.length === 1 ? '1 atendente' : `${atendentes.length} atendentes`
  return (
    <span className="flex min-w-0 items-center gap-2" title={atendentes.map((a) => a.nome).join(', ')}>
      <span className="flex shrink-0 -space-x-1.5" aria-hidden>
        {visiveis.map((a) => (
          <Avatar key={a.usuarioId} nome={a.nome} semente={a.usuarioId} className="size-5 text-[9px] ring-2 ring-superficie" />
        ))}
      </span>
      <span className="truncate text-texto">{rotulo}</span>
    </span>
  )
}

export function CartaoConexaoEsqueleto() {
  return (
    <div aria-hidden className="flex flex-col overflow-hidden rounded-cartao border border-borda bg-superficie shadow-cartao">
      <div className="flex items-start gap-3 px-4 pb-3 pt-4">
        <Skeleton className="size-9" />
        <div className="flex flex-1 flex-col gap-1.5 pt-0.5">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-3.5 w-1/2" />
        </div>
      </div>
      <div className="px-4 pb-3">
        <Skeleton className="h-5 w-28 rounded-full" />
      </div>
      <div className="flex flex-col gap-2.5 border-t border-borda px-4 py-3">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-4" />
        ))}
      </div>
      <div className="flex justify-end border-t border-borda bg-superficie-2 px-4 py-2.5">
        <Skeleton className="h-8 w-24" />
      </div>
    </div>
  )
}
