import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { MessageSquare } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Campo, Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { api, mensagemDeErro } from '@/lib/api'
import { supabase } from '@/lib/supabase'
import { sair, useSessao } from './sessao'

function Moldura({ titulo, children, rodape }: { titulo: string; children: ReactNode; rodape?: ReactNode }) {
  return (
    <main className="flex min-h-full items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-2">
          <span className="inline-flex size-8 items-center justify-center rounded-ui bg-primaria text-sobre-primaria">
            <MessageSquare className="size-4" aria-hidden />
          </span>
          <span className="text-[15px] font-semibold">CRM</span>
        </div>
        <div className="rounded-ui border border-borda bg-superficie p-6 shadow-ui">
          <h1 className="mb-5 text-lg font-semibold">{titulo}</h1>
          {children}
        </div>
        {rodape ? <p className="mt-4 text-center text-[13px] text-texto-2">{rodape}</p> : null}
      </div>
    </main>
  )
}

function Erro({ texto }: { texto: string | null }) {
  if (!texto) return null
  return (
    <p role="alert" className="rounded-ui bg-perigo-suave px-3 py-2 text-[13px] text-perigo-texto">
      {texto}
    </p>
  )
}

function traduzirErroAuth(msg: string): string {
  const m = msg.toLowerCase()
  if (m.includes('invalid login')) return 'E-mail ou senha incorretos.'
  if (m.includes('email not confirmed')) return 'Confirme seu e-mail antes de entrar.'
  if (m.includes('already registered')) return 'Este e-mail já tem cadastro. Entre.'
  if (m.includes('password should be')) return 'A senha precisa ter ao menos 6 caracteres.'
  return msg
}

export function EntrarPagina() {
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const navigate = useNavigate()
  const local = useLocation()
  const de = (local.state as { de?: string } | null)?.de

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setErro(null)
    setEnviando(true)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha })
    setEnviando(false)
    if (error) return setErro(traduzirErroAuth(error.message))
    navigate(de && de !== '/entrar' ? de : '/mensagens', { replace: true })
  }

  return (
    <Moldura
      titulo="Entrar"
      rodape={
        <>
          Sem conta?{' '}
          <Link className="font-medium text-primaria-texto hover:underline" to="/criar-conta">
            Criar conta
          </Link>
        </>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={enviar}>
        <Campo rotulo="E-mail" htmlFor="email">
          <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Campo>
        <Campo rotulo="Senha" htmlFor="senha">
          <Input
            id="senha"
            type="password"
            autoComplete="current-password"
            required
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
          />
        </Campo>
        <Erro texto={erro} />
        <Button type="submit" disabled={enviando}>
          {enviando ? <Spinner className="text-white" /> : null}
          Entrar
        </Button>
      </form>
    </Moldura>
  )
}

export function CriarContaPagina() {
  const { sessao, carregandoSessao } = useSessao()
  const [nome, setNome] = useState('')
  const [nomeConta, setNomeConta] = useState('')
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [confirmarEmail, setConfirmarEmail] = useState(false)
  const navigate = useNavigate()
  const qc = useQueryClient()

  if (carregandoSessao) return null

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setErro(null)
    setEnviando(true)
    try {
      if (!sessao) {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password: senha })
        if (error) throw new Error(traduzirErroAuth(error.message))
        if (!data.session) {
          setConfirmarEmail(true)
          return
        }
      }
      await api.post('/api/contas', { nomeConta: nomeConta.trim(), nome: nome.trim() })
      await qc.invalidateQueries({ queryKey: ['eu'] })
      navigate('/mensagens', { replace: true })
    } catch (e) {
      setErro(mensagemDeErro(e))
    } finally {
      setEnviando(false)
    }
  }

  if (confirmarEmail) {
    return (
      <Moldura titulo="Confirme seu e-mail">
        <p className="text-[13px] text-texto-2">
          Enviamos um link para <strong className="text-texto">{email}</strong>. Depois de confirmar, entre para terminar o
          cadastro.
        </p>
        <Button asChild className="mt-5 w-full">
          <Link to="/entrar">Ir para entrar</Link>
        </Button>
      </Moldura>
    )
  }

  return (
    <Moldura
      titulo={sessao ? 'Criar sua conta' : 'Criar conta'}
      rodape={
        sessao ? (
          <>
            Entrou com {sessao.user.email}.{' '}
            <button type="button" className="font-medium text-primaria-texto hover:underline" onClick={() => void sair()}>
              Sair
            </button>
          </>
        ) : (
          <>
            Já tem conta?{' '}
            <Link className="font-medium text-primaria-texto hover:underline" to="/entrar">
              Entrar
            </Link>
          </>
        )
      }
    >
      <form className="flex flex-col gap-4" onSubmit={enviar}>
        <Campo rotulo="Seu nome" htmlFor="nome">
          <Input id="nome" autoComplete="name" required maxLength={120} value={nome} onChange={(e) => setNome(e.target.value)} />
        </Campo>
        <Campo rotulo="Nome da empresa" htmlFor="nomeConta">
          <Input id="nomeConta" required maxLength={120} value={nomeConta} onChange={(e) => setNomeConta(e.target.value)} />
        </Campo>
        {!sessao ? (
          <>
            <Campo rotulo="E-mail" htmlFor="email">
              <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </Campo>
            <Campo rotulo="Senha" htmlFor="senha" dica="Mínimo de 6 caracteres">
              <Input
                id="senha"
                type="password"
                autoComplete="new-password"
                minLength={6}
                required
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
              />
            </Campo>
          </>
        ) : null}
        <Erro texto={erro} />
        <Button type="submit" disabled={enviando}>
          {enviando ? <Spinner className="text-white" /> : null}
          Criar conta
        </Button>
      </form>
    </Moldura>
  )
}

export function DefinirSenhaPagina() {
  const { sessao, carregandoSessao } = useSessao()
  const [senha, setSenha] = useState('')
  const [confirmacao, setConfirmacao] = useState('')
  const [erro, setErro] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const navigate = useNavigate()

  if (carregandoSessao) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner className="size-6" />
      </div>
    )
  }

  if (!sessao) {
    return (
      <Moldura titulo="Link inválido">
        <p className="text-[13px] text-texto-2">O link expirou ou já foi usado. Peça um novo convite ao administrador.</p>
        <Button asChild variant="secundaria" className="mt-5 w-full">
          <Link to="/entrar">Ir para entrar</Link>
        </Button>
      </Moldura>
    )
  }

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setErro(null)
    if (senha !== confirmacao) return setErro('As senhas não conferem.')
    setEnviando(true)
    const { error } = await supabase.auth.updateUser({ password: senha })
    setEnviando(false)
    if (error) return setErro(traduzirErroAuth(error.message))
    navigate('/mensagens', { replace: true })
  }

  return (
    <Moldura titulo="Definir senha">
      <p className="-mt-3 mb-4 text-[13px] text-texto-2">{sessao.user.email}</p>
      <form className="flex flex-col gap-4" onSubmit={enviar}>
        <Campo rotulo="Nova senha" htmlFor="senha" dica="Mínimo de 6 caracteres">
          <Input
            id="senha"
            type="password"
            autoComplete="new-password"
            minLength={6}
            required
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
          />
        </Campo>
        <Campo rotulo="Repita a senha" htmlFor="confirmacao">
          <Input
            id="confirmacao"
            type="password"
            autoComplete="new-password"
            minLength={6}
            required
            value={confirmacao}
            onChange={(e) => setConfirmacao(e.target.value)}
          />
        </Campo>
        <Erro texto={erro} />
        <Button type="submit" disabled={enviando}>
          {enviando ? <Spinner className="text-white" /> : null}
          Salvar e entrar
        </Button>
      </form>
    </Moldura>
  )
}
