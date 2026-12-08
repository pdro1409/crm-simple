import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogRodape } from '@/components/ui/dialog'
import { AvisoErro, Campo, Input, InputSenha } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { EstadoErro } from '@/components/estado'
import { ApiError, mensagemDeErro } from '@/lib/api'
import type { Conexao } from '@/lib/tipos'
import { useMembros } from '../config/hooks'
import { useFunis } from '../funil/hooks-funis'
import {
  corpoEdicaoConexao,
  tokenMascarado,
  useCriarConexao,
  useEditarConexao,
  useQr,
  useSalvarUsuariosDaConexao,
  useUsuariosDaConexao,
} from './hooks'
import { FLAGS, flagsDoPerfil, PERFIS, type Perfil } from '../permissoes/perfis'
import { estadoInicialAcessos, type EstadoAcesso } from './acessos'

function SeletorFunil({ id, valor, aoMudar }: { id?: string; valor: string; aoMudar: (v: string) => void }) {
  const { data: funis = [] } = useFunis()
  return (
    <Select value={valor} onValueChange={aoMudar}>
      <SelectTrigger id={id}>
        <SelectValue placeholder="Escolha o funil" />
      </SelectTrigger>
      <SelectContent>
        {funis.map((f) => (
          <SelectItem key={f.id} value={f.id}>
            {f.nome}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Erro da API vira texto do dialog (URL não permitida, instância em uso, Evolution fora). */
function textoErroConexao(err: unknown): string {
  if (err instanceof ApiError && err.status === 422) return err.message || 'A Evolution não respondeu. Confira URL, instância e token.'
  return mensagemDeErro(err)
}

function AvisoWebhook({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-ui border border-aviso-borda bg-aviso-suave px-3 py-2 text-[13px] text-aviso-texto">
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  )
}

/** Linha de progresso enquanto a API testa a Evolution (o save pode levar alguns segundos). */
function Testando({ ativo }: { ativo: boolean }) {
  return (
    <p aria-live="polite" className="text-[13px] text-texto-2 empty:hidden">
      {ativo ? (
        <span className="flex items-center gap-2">
          <Spinner className="size-3.5" /> Testando conexão com a Evolution…
        </span>
      ) : null}
    </p>
  )
}

export function NovaConexaoDialog({
  aberto,
  aoMudar,
  aoCriada,
}: {
  aberto: boolean
  aoMudar: (v: boolean) => void
  /** Recebe a conexão como a API devolveu (com o status já testado). */
  aoCriada?: (conexao: Conexao) => void
}) {
  const { data: funis = [] } = useFunis()
  const criar = useCriarConexao()
  const [nome, setNome] = useState('')
  const [evolutionUrl, setUrl] = useState('')
  const [instancia, setInstancia] = useState('')
  const [token, setToken] = useState('')
  const [funilEntradaId, setFunil] = useState('')
  const [erro, setErro] = useState<string | null>(null)

  const funilEscolhido = funilEntradaId || funis[0]?.id || ''

  function limpar() {
    setNome('')
    setUrl('')
    setInstancia('')
    setToken('')
    setFunil('')
    setErro(null)
  }

  function enviar(e: FormEvent) {
    e.preventDefault()
    setErro(null)
    criar.mutate(
      { nome: nome.trim(), evolutionUrl: evolutionUrl.trim(), instancia: instancia.trim(), token, funilEntradaId: funilEscolhido },
      {
        onSuccess: (conexao) => {
          toast.success('Conexão criada')
          limpar()
          aoMudar(false)
          aoCriada?.(conexao)
        },
        onError: (err) => setErro(textoErroConexao(err)),
      },
    )
  }

  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        if (criar.isPending) return
        if (!v) limpar()
        aoMudar(v)
      }}
    >
      <DialogContent titulo="Nova conexão" descricao="Dados da instância na sua Evolution API.">
        <form className="flex flex-col gap-4" onSubmit={enviar}>
          <Campo rotulo="Nome" htmlFor="cx-nome">
            <Input id="cx-nome" required maxLength={80} placeholder="Ex.: Comercial" value={nome} onChange={(e) => setNome(e.target.value)} />
          </Campo>
          <Campo rotulo="URL da Evolution" htmlFor="cx-url">
            <Input
              id="cx-url"
              type="url"
              inputMode="url"
              required
              placeholder="https://evolution.suaempresa.com"
              value={evolutionUrl}
              onChange={(e) => setUrl(e.target.value)}
            />
          </Campo>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Campo rotulo="Instância" htmlFor="cx-inst">
              <Input id="cx-inst" required autoCapitalize="off" spellCheck={false} value={instancia} onChange={(e) => setInstancia(e.target.value)} />
            </Campo>
            <Campo rotulo="Token da instância" htmlFor="cx-token">
              <InputSenha id="cx-token" autoComplete="off" required value={token} onChange={(e) => setToken(e.target.value)} />
            </Campo>
          </div>
          <Campo rotulo="Funil de entrada" htmlFor="cx-funil" dica="Contatos novos entram na primeira etapa.">
            <SeletorFunil id="cx-funil" valor={funilEscolhido} aoMudar={setFunil} />
          </Campo>
          <AvisoWebhook>O webhook da instância será substituído pelo do CRM.</AvisoWebhook>
          <Testando ativo={criar.isPending} />
          <AvisoErro texto={erro} />
          <DialogRodape>
            <Button variant="secundaria" disabled={criar.isPending} onClick={() => aoMudar(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!funilEscolhido} carregando={criar.isPending} textoCarregando="Testando conexão…">
              Salvar e testar
            </Button>
          </DialogRodape>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function EditarConexaoDialog({
  conexao,
  aoFechar,
  aoSalva,
}: {
  conexao: Conexao | null
  aoFechar: () => void
  /** Só quando houve PATCH; recebe a conexão como a API devolveu. */
  aoSalva?: (conexao: Conexao) => void
}) {
  return (
    <Dialog open={Boolean(conexao)} onOpenChange={(v) => !v && aoFechar()}>
      {conexao ? <EditarConexaoForm key={conexao.id} conexao={conexao} aoFechar={aoFechar} aoSalva={aoSalva} /> : null}
    </Dialog>
  )
}

function EditarConexaoForm({
  conexao,
  aoFechar,
  aoSalva,
}: {
  conexao: Conexao
  aoFechar: () => void
  aoSalva?: (conexao: Conexao) => void
}) {
  const editar = useEditarConexao()
  const [nome, setNome] = useState(conexao.nome)
  const [funil, setFunil] = useState(conexao.funil_entrada_id)
  const [evolutionUrl, setUrl] = useState(conexao.evolution_url)
  const [instancia, setInstancia] = useState(conexao.instancia)
  const [token, setToken] = useState('')
  const [erro, setErro] = useState<string | null>(null)

  const form = { nome, funilEntradaId: funil, evolutionUrl, instancia, token }
  const corpoAtual = corpoEdicaoConexao(conexao, form)
  const testaEvolution = 'evolutionUrl' in corpoAtual || 'instancia' in corpoAtual || 'token' in corpoAtual

  function enviar(e: FormEvent) {
    e.preventDefault()
    setErro(null)
    if (Object.keys(corpoAtual).length === 0) {
      aoFechar()
      return
    }
    editar.mutate(
      { id: conexao.id, ...corpoAtual },
      {
        onSuccess: (salva) => {
          toast.success('Conexão salva')
          aoFechar()
          aoSalva?.(salva)
        },
        onError: (err) => setErro(textoErroConexao(err)),
      },
    )
  }

  return (
    <DialogContent titulo="Editar conexão" descricao={conexao.nome}>
      <form className="flex flex-col gap-4" onSubmit={enviar}>
        <Campo rotulo="Nome" htmlFor="ed-nome">
          <Input id="ed-nome" required maxLength={80} value={nome} onChange={(e) => setNome(e.target.value)} />
        </Campo>
        <Campo rotulo="URL da Evolution" htmlFor="ed-url">
          <Input
            id="ed-url"
            type="url"
            inputMode="url"
            required
            placeholder="https://evolution.suaempresa.com"
            value={evolutionUrl}
            onChange={(e) => setUrl(e.target.value)}
          />
        </Campo>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Campo rotulo="Instância" htmlFor="ed-inst">
            <Input id="ed-inst" required autoCapitalize="off" spellCheck={false} value={instancia} onChange={(e) => setInstancia(e.target.value)} />
          </Campo>
          <Campo rotulo="Token da instância" htmlFor="ed-token" dica="Deixe em branco para manter">
            <InputSenha
              id="ed-token"
              autoComplete="off"
              placeholder={tokenMascarado(conexao.token_final4)}
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
          </Campo>
        </div>
        <Campo rotulo="Funil de entrada" htmlFor="ed-funil">
          <SeletorFunil id="ed-funil" valor={funil} aoMudar={setFunil} />
        </Campo>
        <AvisoWebhook>Se mudar a URL, a instância ou o token, o webhook da instância será substituído pelo do CRM.</AvisoWebhook>
        <Testando ativo={editar.isPending && testaEvolution} />
        <AvisoErro texto={erro} />
        <DialogRodape>
          <Button variant="secundaria" disabled={editar.isPending} onClick={aoFechar}>
            Cancelar
          </Button>
          <Button type="submit" carregando={editar.isPending} textoCarregando={testaEvolution ? 'Testando conexão…' : undefined}>
            Salvar
          </Button>
        </DialogRodape>
      </form>
    </DialogContent>
  )
}

export function QrDialog({ conexao, aoFechar }: { conexao: Conexao | null; aoFechar: () => void }) {
  const aberto = Boolean(conexao)
  const conectado = conexao?.status === 'conectado'

  useEffect(() => {
    if (aberto && conectado) {
      toast.success('WhatsApp conectado')
      aoFechar()
    }
  }, [aberto, conectado, aoFechar])

  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && aoFechar()}>
      {conexao ? <QrConteudo conexao={conexao} aoFechar={aoFechar} /> : null}
    </Dialog>
  )
}

const PASSOS_QR = [
  'Abra o WhatsApp no celular do número.',
  'Toque em Aparelhos conectados › Conectar aparelho.',
  'Aponte a câmera para o QR.',
]

function QrConteudo({ conexao, aoFechar }: { conexao: Conexao; aoFechar: () => void }) {
  const qr = useQr(conexao.id, true)
  const dados = qr.data

  useEffect(() => {
    if (dados?.conectado) {
      toast.success('WhatsApp conectado')
      aoFechar()
    }
  }, [dados?.conectado, aoFechar])

  const src = dados?.qrBase64
    ? dados.qrBase64.startsWith('data:')
      ? dados.qrBase64
      : `data:image/png;base64,${dados.qrBase64}`
    : null

  return (
    <DialogContent titulo={`Conectar ${conexao.nome}`} descricao="Leia o QR com o WhatsApp do número." largura="sm">
      <div className="flex flex-col items-center gap-4">
        <div className="flex size-64 items-center justify-center rounded-cartao border border-borda bg-superficie p-3 shadow-ui">
          {qr.isPending ? (
            <Skeleton className="size-full" />
          ) : qr.isError ? (
            <EstadoErro className="px-2 py-0" texto="Não foi possível gerar o QR." aoTentar={() => void qr.refetch()} />
          ) : dados?.conectado ? (
            <p className="flex items-center gap-2 text-sucesso-texto">
              <CheckCircle2 className="size-5" aria-hidden /> Conectado
            </p>
          ) : src ? (
            <img src={src} alt="QR code para conectar o WhatsApp" className="size-full object-contain" />
          ) : (
            <p className="flex items-center gap-2 text-[13px] text-texto-2">
              <Spinner className="size-3.5" /> Gerando QR…
            </p>
          )}
        </div>

        {dados?.pairingCode ? (
          <div className="flex w-full flex-col items-center gap-0.5 rounded-ui bg-superficie-2 px-3 py-2">
            <p className="text-xs text-texto-3">Ou use o código de pareamento</p>
            <p className="select-all font-mono text-lg font-semibold tracking-[0.2em] text-texto">{dados.pairingCode}</p>
          </div>
        ) : null}

        <ol className="flex w-full flex-col gap-2 text-[13px] text-texto-2">
          {PASSOS_QR.map((p, i) => (
            <li key={p} className="flex items-start gap-2.5">
              <span
                aria-hidden
                className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-primaria-suave text-[11px] font-semibold text-primaria-texto"
              >
                {i + 1}
              </span>
              <span className="pt-px">{p}</span>
            </li>
          ))}
        </ol>

        <p className="flex items-center gap-1.5 text-xs text-texto-3" aria-live="polite">
          {qr.isFetching && !qr.isPending ? <Spinner className="size-3" /> : null}
          Atualiza a cada 20 s
        </p>
      </div>
    </DialogContent>
  )
}

export function UsuariosConexaoDialog({ conexao, aoFechar }: { conexao: Conexao | null; aoFechar: () => void }) {
  return (
    <Dialog open={Boolean(conexao)} onOpenChange={(v) => !v && aoFechar()}>
      {conexao ? <UsuariosConteudo key={conexao.id} conexao={conexao} aoFechar={aoFechar} /> : null}
    </Dialog>
  )
}

function UsuariosConteudo({ conexao, aoFechar }: { conexao: Conexao; aoFechar: () => void }) {
  const membros = useMembros()
  const atuais = useUsuariosDaConexao(conexao.id, true)
  const salvar = useSalvarUsuariosDaConexao()
  const [editado, setEditado] = useState<Map<string, EstadoAcesso> | null>(null)
  const acessos = editado ?? estadoInicialAcessos(atuais.data ?? [])

  const atendentes = (membros.data ?? []).filter((m) => m.papel === 'atendente')
  const admins = (membros.data ?? []).filter((m) => m.papel === 'admin')

  function mudar(id: string, valor: EstadoAcesso | null) {
    const novo = new Map(acessos)
    if (valor) novo.set(id, valor)
    else novo.delete(id)
    setEditado(novo)
  }

  return (
    <DialogContent titulo="Usuários com acesso" descricao={`Quem atende pelo número ${conexao.nome}`} largura="lg">
      {membros.isPending || atuais.isPending ? (
        <div className="flex flex-col gap-1">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex h-11 items-center gap-3 px-2">
              <Skeleton className="size-4" />
              <Skeleton className="size-7 rounded-full" />
              <Skeleton className="h-4 flex-1" />
            </div>
          ))}
        </div>
      ) : membros.isError || atuais.isError ? (
        <EstadoErro
          aoTentar={() => {
            void membros.refetch()
            void atuais.refetch()
          }}
        />
      ) : (
        <div className="flex flex-col gap-3">
          <dl className="grid gap-1 rounded-ui bg-superficie-2 px-3 py-2 text-xs text-texto-2">
            {PERFIS.map((p) => (
              <div key={p.valor} className="flex gap-1.5">
                <dt className="shrink-0 font-semibold text-texto">{p.rotulo}:</dt>
                <dd>{p.descricao}</dd>
              </div>
            ))}
          </dl>
          <ul className="-mx-2 flex flex-col">
            {admins.map((m) => (
              <li key={m.usuario_id} className="flex min-h-11 items-center gap-3 rounded-ui px-2">
                <Checkbox checked disabled aria-label={`${m.nome}: acesso total`} />
                <Avatar nome={m.nome} semente={m.usuario_id} className="size-7 text-[11px]" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{m.nome}</span>
                  <span className="block truncate text-xs text-texto-3">{m.email}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1 text-xs text-texto-3">
                  <ShieldCheck className="size-3.5" aria-hidden /> Admin · acesso total
                </span>
              </li>
            ))}
            {atendentes.length === 0 ? (
              <li className="px-2 py-3 text-[13px] text-texto-3">
                Nenhum atendente na conta. Convide em Configurações › Usuários.
              </li>
            ) : null}
            {atendentes.map((m) => (
              <LinhaAcesso
                key={m.usuario_id}
                usuarioId={m.usuario_id}
                nome={m.nome}
                email={m.email}
                valor={acessos.get(m.usuario_id) ?? null}
                aoMudar={(v) => mudar(m.usuario_id, v)}
              />
            ))}
          </ul>
        </div>
      )}
      <DialogRodape>
        <Button variant="secundaria" onClick={aoFechar}>
          Cancelar
        </Button>
        <Button
          disabled={editado === null}
          carregando={salvar.isPending}
          onClick={() =>
            salvar.mutate(
              {
                conexaoId: conexao.id,
                usuarios: atendentes
                  .filter((m) => acessos.has(m.usuario_id))
                  .map((m) => ({ usuarioId: m.usuario_id, ...acessos.get(m.usuario_id)!.flags })),
              },
              {
                onSuccess: () => {
                  toast.success('Acessos salvos')
                  aoFechar()
                },
                onError: (e) => toast.error(mensagemDeErro(e)),
              },
            )
          }
        >
          Salvar
        </Button>
      </DialogRodape>
    </DialogContent>
  )
}

function LinhaAcesso({
  usuarioId,
  nome,
  email,
  valor,
  aoMudar,
}: {
  usuarioId: string
  nome: string
  email: string
  valor: EstadoAcesso | null
  aoMudar: (v: EstadoAcesso | null) => void
}) {
  const idPerfil = `perfil-${usuarioId}`
  return (
    <li className="flex flex-col gap-2 rounded-ui px-2 py-1.5 hover:bg-hover">
      <div className="flex min-h-9 items-center gap-3">
        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
          <Checkbox
            checked={valor !== null}
            onCheckedChange={(v) => aoMudar(v === true ? { perfil: 'atendente', flags: flagsDoPerfil('atendente') } : null)}
            aria-label={`Acesso de ${nome}`}
          />
          <Avatar nome={nome} semente={usuarioId} className="size-7 text-[11px]" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm">{nome}</span>
            <span className="block truncate text-xs text-texto-3">{email}</span>
          </span>
        </label>
        {valor ? (
          <Select
            value={valor.perfil}
            onValueChange={(p) => aoMudar({ perfil: p as Perfil, flags: flagsDoPerfil(p as Perfil, valor.flags) })}
          >
            <SelectTrigger id={idPerfil} aria-label={`Perfil de ${nome}`} className="h-8 w-40 shrink-0 text-[13px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PERFIS.map((p) => (
                <SelectItem key={p.valor} value={p.valor}>
                  {p.rotulo}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
      </div>
      {valor?.perfil === 'personalizado' ? (
        <div className="ml-7 flex flex-wrap gap-x-4 gap-y-1.5 pb-1 pl-10">
          {FLAGS.map((f) => (
            <label key={f.chave} className="flex cursor-pointer items-center gap-2 text-[13px] text-texto-2">
              <Checkbox
                checked={valor.flags[f.chave]}
                onCheckedChange={(v) => aoMudar({ perfil: 'personalizado', flags: { ...valor.flags, [f.chave]: v === true } })}
              />
              {f.rotulo}
            </label>
          ))}
        </div>
      ) : null}
    </li>
  )
}
