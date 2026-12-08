import { useEffect, useState, type FormEvent } from 'react'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogRodape } from '@/components/ui/dialog'
import { Campo, Input } from '@/components/ui/input'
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

export function NovaConexaoDialog({ aberto, aoMudar }: { aberto: boolean; aoMudar: (v: boolean) => void }) {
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
        onSuccess: () => {
          toast.success('Conexão criada')
          limpar()
          aoMudar(false)
        },
        onError: (err) => {
          if (err instanceof ApiError && err.status === 422) {
            setErro(err.message || 'Não foi possível conectar à Evolution.')
          } else setErro(mensagemDeErro(err))
        },
      },
    )
  }

  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        if (!v) limpar()
        aoMudar(v)
      }}
    >
      <DialogContent titulo="Nova conexão">
        <form className="flex flex-col gap-4" onSubmit={enviar}>
          <Campo rotulo="Nome" htmlFor="cx-nome">
            <Input id="cx-nome" required maxLength={80} placeholder="Ex.: Comercial" value={nome} onChange={(e) => setNome(e.target.value)} />
          </Campo>
          <Campo rotulo="URL da Evolution" htmlFor="cx-url">
            <Input
              id="cx-url"
              type="url"
              required
              placeholder="https://evolution.suaempresa.com"
              value={evolutionUrl}
              onChange={(e) => setUrl(e.target.value)}
            />
          </Campo>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Campo rotulo="Instância" htmlFor="cx-inst">
              <Input id="cx-inst" required value={instancia} onChange={(e) => setInstancia(e.target.value)} />
            </Campo>
            <Campo rotulo="Token da instância" htmlFor="cx-token">
              <Input id="cx-token" type="password" autoComplete="off" required value={token} onChange={(e) => setToken(e.target.value)} />
            </Campo>
          </div>
          <Campo rotulo="Funil de entrada" htmlFor="cx-funil">
            <SeletorFunil id="cx-funil" valor={funilEscolhido} aoMudar={setFunil} />
          </Campo>
          <p className="flex items-start gap-2 rounded-ui border border-aviso-borda bg-aviso-suave px-3 py-2 text-[13px] text-aviso-texto">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />O webhook da instância será substituído pelo do CRM.
          </p>
          {erro ? (
            <p role="alert" className="rounded-ui bg-perigo-suave px-3 py-2 text-[13px] text-perigo-texto">
              {erro}
            </p>
          ) : null}
          <DialogRodape>
            <Button variant="secundaria" onClick={() => aoMudar(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={criar.isPending || !funilEscolhido}>
              {criar.isPending ? <Spinner className="text-white" /> : null}
              Conectar
            </Button>
          </DialogRodape>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function EditarConexaoDialog({ conexao, aoFechar }: { conexao: Conexao | null; aoFechar: () => void }) {
  return (
    <Dialog open={Boolean(conexao)} onOpenChange={(v) => !v && aoFechar()}>
      {conexao ? <EditarConexaoForm key={conexao.id} conexao={conexao} aoFechar={aoFechar} /> : null}
    </Dialog>
  )
}

function EditarConexaoForm({ conexao, aoFechar }: { conexao: Conexao; aoFechar: () => void }) {
  const editar = useEditarConexao()
  const [nome, setNome] = useState(conexao.nome)
  const [funil, setFunil] = useState(conexao.funil_entrada_id)
  const [evolutionUrl, setUrl] = useState(conexao.evolution_url)
  const [instancia, setInstancia] = useState(conexao.instancia)
  const [token, setToken] = useState('')
  const [erro, setErro] = useState<string | null>(null)

  function enviar(e: FormEvent) {
    e.preventDefault()
    setErro(null)
    const corpo = corpoEdicaoConexao(conexao, { nome, funilEntradaId: funil, evolutionUrl, instancia, token })
    if (Object.keys(corpo).length === 0) {
      aoFechar()
      return
    }
    editar.mutate(
      { id: conexao.id, ...corpo },
      {
        onSuccess: () => {
          toast.success('Conexão salva')
          aoFechar()
        },
        onError: (err) => {
          if (err instanceof ApiError && err.status === 422) {
            setErro(err.message || 'Não foi possível conectar à Evolution.')
          } else setErro(mensagemDeErro(err))
        },
      },
    )
  }

  return (
    <DialogContent titulo="Editar conexão">
      <form className="flex flex-col gap-4" onSubmit={enviar}>
        <Campo rotulo="Nome" htmlFor="ed-nome">
          <Input id="ed-nome" required maxLength={80} value={nome} onChange={(e) => setNome(e.target.value)} />
        </Campo>
        <Campo rotulo="URL da Evolution" htmlFor="ed-url">
          <Input
            id="ed-url"
            type="url"
            required
            placeholder="https://evolution.suaempresa.com"
            value={evolutionUrl}
            onChange={(e) => setUrl(e.target.value)}
          />
        </Campo>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Campo rotulo="Instância" htmlFor="ed-inst">
            <Input id="ed-inst" required value={instancia} onChange={(e) => setInstancia(e.target.value)} />
          </Campo>
          <Campo rotulo="Token da instância" htmlFor="ed-token" dica="Deixe em branco para manter">
            <Input
              id="ed-token"
              type="password"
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
        <p className="flex items-start gap-2 rounded-ui border border-aviso-borda bg-aviso-suave px-3 py-2 text-[13px] text-aviso-texto">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          Se mudar a URL, a instância ou o token, o webhook da instância será substituído pelo do CRM.
        </p>
        {erro ? (
          <p role="alert" className="rounded-ui bg-perigo-suave px-3 py-2 text-[13px] text-perigo-texto">
            {erro}
          </p>
        ) : null}
        <DialogRodape>
          <Button variant="secundaria" onClick={aoFechar}>
            Cancelar
          </Button>
          <Button type="submit" disabled={editar.isPending}>
            {editar.isPending ? <Spinner className="text-white" /> : null}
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
    <DialogContent titulo={`Conectar ${conexao.nome}`} descricao="WhatsApp › Aparelhos conectados › Conectar aparelho" largura="sm">
      <div className="flex flex-col items-center gap-3">
        {qr.isPending ? (
          <Skeleton className="size-64" />
        ) : qr.isError ? (
          <EstadoErro texto={mensagemDeErro(qr.error)} aoTentar={() => void qr.refetch()} />
        ) : dados?.conectado ? (
          <p className="flex items-center gap-2 py-10 text-primaria-texto">
            <CheckCircle2 className="size-5" /> Conectado
          </p>
        ) : src ? (
          <img src={src} alt="QR code para conectar o WhatsApp" className="size-64 rounded-ui border border-borda" />
        ) : (
          <p className="py-10 text-[13px] text-texto-2">QR indisponível. Aguarde…</p>
        )}
        {dados?.pairingCode ? (
          <div className="text-center">
            <p className="text-xs text-texto-3">Código de pareamento</p>
            <p className="font-mono text-lg font-semibold tracking-widest">{dados.pairingCode}</p>
          </div>
        ) : null}
        <p className="flex items-center gap-1.5 text-xs text-texto-3">
          {qr.isFetching ? <Spinner className="size-3" /> : null}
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
  const [marcados, setMarcados] = useState<Set<string> | null>(null)
  const selecionados = marcados ?? new Set(atuais.data ?? [])

  const atendentes = (membros.data ?? []).filter((m) => m.papel === 'atendente')
  const admins = (membros.data ?? []).filter((m) => m.papel === 'admin')

  function alternar(id: string, v: boolean) {
    const novo = new Set(selecionados)
    if (v) novo.add(id)
    else novo.delete(id)
    setMarcados(novo)
  }

  return (
    <DialogContent titulo="Usuários com acesso" descricao={conexao.nome}>
      {membros.isPending || atuais.isPending ? (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8" />
          <Skeleton className="h-8" />
        </div>
      ) : (
        <ul className="flex flex-col">
          {atendentes.length === 0 ? <li className="py-2 text-[13px] text-texto-3">Nenhum atendente na conta.</li> : null}
          {atendentes.map((m) => (
            <li key={m.usuario_id}>
              <label className="flex min-h-9 cursor-pointer items-center gap-3 rounded-ui px-2 hover:bg-hover">
                <Checkbox checked={selecionados.has(m.usuario_id)} onCheckedChange={(v) => alternar(m.usuario_id, v === true)} />
                <span className="flex-1 truncate">{m.nome}</span>
                <span className="truncate text-xs text-texto-3">{m.email}</span>
              </label>
            </li>
          ))}
          {admins.map((m) => (
            <li key={m.usuario_id}>
              <div className="flex min-h-9 items-center gap-3 px-2 text-texto-3">
                <Checkbox checked disabled aria-label={`${m.nome} (admin)`} />
                <span className="flex-1 truncate">{m.nome}</span>
                <span className="text-xs">Admin vê tudo</span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <DialogRodape>
        <Button variant="secundaria" onClick={aoFechar}>
          Cancelar
        </Button>
        <Button
          disabled={salvar.isPending || marcados === null}
          onClick={() =>
            salvar.mutate(
              { conexaoId: conexao.id, usuarioIds: [...selecionados] },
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
