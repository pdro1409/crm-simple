import { useCallback, useMemo, useState } from 'react'
import { Plus, Smartphone } from 'lucide-react'
import { toast } from 'sonner'
import { EstadoErro, EstadoVazio } from '@/components/estado'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { AvisoErro } from '@/components/ui/input'
import { ApiError, mensagemDeErro } from '@/lib/api'
import type { Conexao } from '@/lib/tipos'
import { useMapaCargosConta } from '../cargos/hooks'
import { useMembros } from '../config/hooks'
import { separarPorAcesso } from './acessos'
import { TituloSecao } from '../config/partes'
import { useFunis } from '../funil/hooks-funis'
import { CartaoConexao, CartaoConexaoEsqueleto, type AtendenteComAcesso } from './CartaoConexao'
import { EditarConexaoDialog, NovaConexaoDialog, QrDialog, UsuariosConexaoDialog } from './dialogs'
import {
  useAcessosConexoes,
  useConexoes,
  useConexoesTempoReal,
  useDesconectar,
  useExcluirConexao,
  useSincronizar,
} from './hooks'

/** A largura vem do container de Configurações, não da tela. */
const GRADE = 'grid grid-cols-1 gap-4 @2xl:grid-cols-2'

export function ConexoesPagina() {
  const conexoes = useConexoes()
  useConexoesTempoReal()
  const { data: funis = [] } = useFunis()
  const membros = useMembros()
  const acessos = useAcessosConexoes()
  const nomeFunil = (id: string) => funis.find((f) => f.id === id)?.nome ?? '—'

  const cargos = useMapaCargosConta()
  /** Só quem não tem acesso total: esses veem todas as conexões sem precisar de acesso. */
  const atendentesPorConexao = useMemo(() => {
    if (!acessos.data || !membros.data) return null
    const atendentes = new Map(separarPorAcesso(membros.data, cargos).porNumero.map((m) => [m.usuario_id, m.nome]))
    const mapa = new Map<string, AtendenteComAcesso[]>()
    for (const [conexaoId, ids] of acessos.data) {
      mapa.set(
        conexaoId,
        ids.flatMap((id) => {
          const nome = atendentes.get(id)
          return nome ? [{ usuarioId: id, nome }] : []
        }),
      )
    }
    return mapa
  }, [acessos.data, membros.data, cargos])

  const [nova, setNova] = useState(false)
  /** Conexão do QR aberto; a cópia guardada cobre a conexão recém-criada até a lista recarregar. */
  const [qr, setQr] = useState<Conexao | null>(null)
  const [editarId, setEditarId] = useState<string | null>(null)
  const [usuariosId, setUsuariosId] = useState<string | null>(null)
  const [desconectarId, setDesconectarId] = useState<string | null>(null)
  const [excluirId, setExcluirId] = useState<string | null>(null)
  const [erroExcluir, setErroExcluir] = useState<string | null>(null)

  const lista = conexoes.data ?? []
  const achar = (id: string | null) => (id ? (lista.find((c) => c.id === id) ?? null) : null)

  const desconectar = useDesconectar()
  const excluir = useExcluirConexao()
  const sincronizar = useSincronizar()
  const fecharQr = useCallback(() => setQr(null), [])
  const conexaoQr = qr ? (achar(qr.id) ?? qr) : null
  /** Depois de criar ou salvar, se o número não está conectado, o QR já abre. */
  const abrirQrSeDesconectada = useCallback((c: Conexao | undefined) => {
    if (c && c.status !== 'conectado') setQr(c)
  }, [])

  function fecharExcluir() {
    setExcluirId(null)
    setErroExcluir(null)
  }

  return (
    <div className="flex flex-col gap-4">
      <TituloSecao
        titulo="Conexões"
        contagem={conexoes.data ? lista.length : undefined}
        descricao="Números de WhatsApp ligados pela Evolution."
      >
        {/* No vazio, a ação fica no próprio estado vazio. */}
        {!(conexoes.isSuccess && lista.length === 0) ? (
          <Button onClick={() => setNova(true)}>
            <Plus /> Nova conexão
          </Button>
        ) : null}
      </TituloSecao>

      <div>
        {conexoes.isPending ? (
          <div className={GRADE} aria-busy="true" aria-label="Carregando conexões">
            {[0, 1, 2].map((i) => (
              <CartaoConexaoEsqueleto key={i} />
            ))}
          </div>
        ) : conexoes.isError ? (
          <div className="rounded-cartao border border-borda bg-superficie">
            <EstadoErro texto="Não foi possível carregar as conexões." aoTentar={() => void conexoes.refetch()} />
          </div>
        ) : lista.length === 0 ? (
          <div className="rounded-cartao border border-dashed border-borda-forte bg-superficie">
            <EstadoVazio
              icone={<Smartphone />}
              titulo="Nenhuma conexão"
              texto="Ligue um número de WhatsApp pela Evolution. As mensagens chegam no inbox e cada contato novo entra no funil."
              acao={
                <Button onClick={() => setNova(true)}>
                  <Plus /> Nova conexão
                </Button>
              }
            />
          </div>
        ) : (
          <div className={GRADE}>
            {lista.map((c) => (
              <CartaoConexao
                key={c.id}
                conexao={c}
                funil={nomeFunil(c.funil_entrada_id)}
                atendentes={atendentesPorConexao ? (atendentesPorConexao.get(c.id) ?? []) : undefined}
                sincronizando={sincronizar.isPending && sincronizar.variables === c.id}
                aoQr={() => setQr(c)}
                aoEditar={() => setEditarId(c.id)}
                aoUsuarios={() => setUsuariosId(c.id)}
                aoDesconectar={() => setDesconectarId(c.id)}
                aoExcluir={() => setExcluirId(c.id)}
                aoSincronizar={() =>
                  sincronizar.mutate(c.id, {
                    onSuccess: () => toast.success('Status atualizado'),
                    onError: (e) => toast.error(mensagemDeErro(e)),
                  })
                }
              />
            ))}
          </div>
        )}
      </div>

      <NovaConexaoDialog aberto={nova} aoMudar={setNova} aoCriada={abrirQrSeDesconectada} />
      <QrDialog conexao={conexaoQr} aoFechar={fecharQr} />
      <EditarConexaoDialog conexao={achar(editarId)} aoFechar={() => setEditarId(null)} aoSalva={abrirQrSeDesconectada} />
      <UsuariosConexaoDialog conexao={achar(usuariosId)} aoFechar={() => setUsuariosId(null)} />

      <ConfirmarDialog
        aberto={Boolean(desconectarId)}
        aoMudar={(v) => !v && setDesconectarId(null)}
        titulo={`Desconectar ${achar(desconectarId)?.nome ?? 'WhatsApp'}?`}
        descricao="O número sai do aparelho e para de receber mensagens. Para voltar, leia o QR de novo."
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
        aoMudar={(v) => !v && fecharExcluir()}
        titulo={`Excluir ${achar(excluirId)?.nome ?? 'conexão'}?`}
        descricao="Só dá para excluir conexão sem conversas. Essa ação não pode ser desfeita."
        rotuloConfirmar="Excluir"
        destrutivo
        carregando={excluir.isPending}
        desabilitado={Boolean(erroExcluir)}
        aoConfirmar={() =>
          excluirId &&
          excluir.mutate(excluirId, {
            onSuccess: () => {
              toast.success('Conexão excluída')
              fecharExcluir()
            },
            onError: (e) => {
              if (e instanceof ApiError && e.status === 409) {
                // Fica no dialog: a pessoa lê o motivo antes de fechar.
                setErroExcluir(
                  `${e.message || 'A conexão tem conversas.'} Para parar de receber mensagens, use Desconectar.`,
                )
              } else {
                toast.error(mensagemDeErro(e))
                fecharExcluir()
              }
            },
          })
        }
      >
        {erroExcluir ? <AvisoErro texto={erroExcluir} /> : null}
      </ConfirmarDialog>
    </div>
  )
}
