import { useCallback, useState } from 'react'
import { MoreHorizontal, Pencil, Plug, PlugZap, Plus, QrCode, RefreshCw, Trash2, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Cabecalho, EstadoErro, EstadoVazio } from '@/components/estado'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError, mensagemDeErro } from '@/lib/api'
import { formatarTelefone } from '@/lib/formato'
import type { Conexao } from '@/lib/tipos'
import { useFunis } from '../funil/hooks-funis'
import { EditarConexaoDialog, NovaConexaoDialog, QrDialog, UsuariosConexaoDialog } from './dialogs'
import {
  tokenMascarado,
  useConexoes,
  useConexoesTempoReal,
  useDesconectar,
  useExcluirConexao,
  useSincronizar,
} from './hooks'
import { SeloStatus } from './status'

export function ConexoesPagina() {
  const conexoes = useConexoes()
  useConexoesTempoReal()
  const { data: funis = [] } = useFunis()
  const nomeFunil = (id: string) => funis.find((f) => f.id === id)?.nome ?? '—'

  const [nova, setNova] = useState(false)
  const [qrId, setQrId] = useState<string | null>(null)
  const [editarId, setEditarId] = useState<string | null>(null)
  const [usuariosId, setUsuariosId] = useState<string | null>(null)
  const [desconectarId, setDesconectarId] = useState<string | null>(null)
  const [excluirId, setExcluirId] = useState<string | null>(null)

  const lista = conexoes.data ?? []
  const achar = (id: string | null) => (id ? (lista.find((c) => c.id === id) ?? null) : null)

  const desconectar = useDesconectar()
  const excluir = useExcluirConexao()
  const sincronizar = useSincronizar()
  const fecharQr = useCallback(() => setQrId(null), [])

  return (
    <div className="flex h-full flex-col">
      <Cabecalho titulo="Conexões">
        <Button onClick={() => setNova(true)}>
          <Plus /> Nova conexão
        </Button>
      </Cabecalho>

      <div className="min-h-0 flex-1 overflow-auto p-5">
        <div className="overflow-hidden rounded-ui border border-borda bg-superficie shadow-ui">
          {conexoes.isPending ? (
            <div className="flex flex-col gap-2 p-4">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-10" />
              ))}
            </div>
          ) : conexoes.isError ? (
            <EstadoErro aoTentar={() => void conexoes.refetch()} />
          ) : lista.length === 0 ? (
            <EstadoVazio
              icone={<Plug />}
              titulo="Nenhuma conexão"
              texto="Conecte uma instância da Evolution para receber mensagens."
              acao={
                <Button onClick={() => setNova(true)}>
                  <Plus /> Nova conexão
                </Button>
              }
            />
          ) : (
            <table className="w-full text-left">
              <thead className="border-b border-borda bg-superficie-2 text-xs text-texto-3">
                <tr>
                  <th className="px-4 py-2 font-medium">Nome</th>
                  <th className="px-4 py-2 font-medium">Número</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                  <th className="hidden px-4 py-2 font-medium md:table-cell">Funil de entrada</th>
                  <th className="hidden px-4 py-2 font-medium lg:table-cell">Token</th>
                  <th className="w-12 px-4 py-2">
                    <span className="sr-only">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borda">
                {lista.map((c) => (
                  <LinhaConexao
                    key={c.id}
                    conexao={c}
                    funil={nomeFunil(c.funil_entrada_id)}
                    aoQr={() => setQrId(c.id)}
                    aoEditar={() => setEditarId(c.id)}
                    aoUsuarios={() => setUsuariosId(c.id)}
                    aoDesconectar={() => setDesconectarId(c.id)}
                    aoExcluir={() => setExcluirId(c.id)}
                    aoSincronizar={() =>
                      sincronizar.mutate(c.id, { onError: (e) => toast.error(mensagemDeErro(e)) })
                    }
                  />
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <NovaConexaoDialog aberto={nova} aoMudar={setNova} />
      <QrDialog conexao={achar(qrId)} aoFechar={fecharQr} />
      <EditarConexaoDialog conexao={achar(editarId)} aoFechar={() => setEditarId(null)} />
      <UsuariosConexaoDialog conexao={achar(usuariosId)} aoFechar={() => setUsuariosId(null)} />

      <ConfirmarDialog
        aberto={Boolean(desconectarId)}
        aoMudar={(v) => !v && setDesconectarId(null)}
        titulo="Desconectar WhatsApp?"
        descricao="A instância sai do aparelho. Para voltar, leia o QR de novo."
        rotuloConfirmar="Desconectar"
        destrutivo
        carregando={desconectar.isPending}
        aoConfirmar={() =>
          desconectarId &&
          desconectar.mutate(desconectarId, {
            onSuccess: () => toast.success('Desconectado'),
            onError: (e) => toast.error(mensagemDeErro(e)),
            onSettled: () => setDesconectarId(null),
          })
        }
      />
      <ConfirmarDialog
        aberto={Boolean(excluirId)}
        aoMudar={(v) => !v && setExcluirId(null)}
        titulo={`Excluir ${achar(excluirId)?.nome ?? 'conexão'}?`}
        descricao="Essa ação não pode ser desfeita."
        rotuloConfirmar="Excluir"
        destrutivo
        carregando={excluir.isPending}
        aoConfirmar={() =>
          excluirId &&
          excluir.mutate(excluirId, {
            onSuccess: () => toast.success('Conexão excluída'),
            onError: (e) =>
              toast.error(
                e instanceof ApiError && e.status === 409
                  ? e.message || 'A conexão tem conversas e não pode ser excluída.'
                  : mensagemDeErro(e),
              ),
            onSettled: () => setExcluirId(null),
          })
        }
      />
    </div>
  )
}

function LinhaConexao({
  conexao: c,
  funil,
  aoQr,
  aoEditar,
  aoUsuarios,
  aoDesconectar,
  aoExcluir,
  aoSincronizar,
}: {
  conexao: Conexao
  funil: string
  aoQr: () => void
  aoEditar: () => void
  aoUsuarios: () => void
  aoDesconectar: () => void
  aoExcluir: () => void
  aoSincronizar: () => void
}) {
  return (
    <tr className="h-12">
      <td className="px-4 font-medium">
        <div className="truncate">{c.nome}</div>
        <div className="truncate text-xs font-normal text-texto-3">{c.instancia}</div>
      </td>
      <td className="px-4 tabular-nums text-texto-2">{c.numero ? formatarTelefone(c.numero) : '—'}</td>
      <td className="px-4">
        <SeloStatus status={c.status} />
      </td>
      <td className="hidden px-4 text-texto-2 md:table-cell">{funil}</td>
      <td className="hidden px-4 font-mono text-xs text-texto-3 lg:table-cell">{tokenMascarado(c.token_final4)}</td>
      <td className="px-4 text-right">
        <div className="flex items-center justify-end gap-1">
          {c.status !== 'conectado' ? (
            <Button variant="secundaria" tamanho="sm" onClick={aoQr}>
              <QrCode /> Conectar
            </Button>
          ) : null}
          <Menu>
            <MenuTrigger asChild>
              <Button variant="fantasma" tamanho="icone-sm" aria-label={`Ações de ${c.nome}`}>
                <MoreHorizontal />
              </Button>
            </MenuTrigger>
            <MenuContent>
              {c.status !== 'conectado' ? (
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
        </div>
      </td>
    </tr>
  )
}
