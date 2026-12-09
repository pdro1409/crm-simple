import { useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Clock3, LogOut, MailCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { AvisoErro, Campo, Input, InputSenha } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { linkAuthAtual, varianteDefinirSenha } from '@/lib/link-auth'
import { supabase } from '@/lib/supabase'
import {
  MENSAGEM_LOGIN,
  mensagemErroNovaSenha,
  motivoErroLogin,
  resultadoEsqueciSenha,
  SENHA_MINIMA,
  validarSenhas,
  type ErrosSenha,
  type MotivoErroLogin,
} from './erros'
import { MolduraAuth } from './MolduraAuth'
import { sair, useNomeConta, useSessao } from './sessao'

// No toque, 44 px de área (a margem negativa evita empurrar o layout).
const classeLink =
  'font-medium text-primaria-texto underline-offset-4 hover:underline pointer-coarse:-my-3 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center'

function Aviso({ children }: { children: React.ReactNode }) {
  return (
    <div role="status" className="mb-5 flex items-start gap-2 rounded-ui border border-aviso-borda bg-aviso-suave px-3 py-2.5 text-[13px] text-aviso-texto">
      <Clock3 className="mt-px size-4 shrink-0" aria-hidden />
      {children}
    </div>
  )
}

export function EntrarPagina() {
  const { expirou, limparExpirou } = useSessao()
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState<MotivoErroLogin | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [reenviando, setReenviando] = useState(false)
  const campoSenha = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()
  const local = useLocation()
  const de = (local.state as { de?: string } | null)?.de

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setErro(null)
    setEnviando(true)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha })
    setEnviando(false)
    if (error) {
      const motivo = motivoErroLogin(error)
      setErro(motivo)
      if (motivo === 'credenciais') {
        setSenha('')
        campoSenha.current?.focus()
      }
      return
    }
    limparExpirou()
    navigate(de && de !== '/entrar' ? de : '/mensagens', { replace: true })
  }

  async function reenviarConfirmacao() {
    setReenviando(true)
    const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim() })
    setReenviando(false)
    if (error) toast.error(motivoErroLogin(error) === 'muitas_tentativas' ? MENSAGEM_LOGIN.muitas_tentativas : 'Não foi possível reenviar.')
    else toast.success('E-mail reenviado. Confira sua caixa de entrada.')
  }

  return (
    <MolduraAuth titulo="Entrar" descricao="Use o e-mail e a senha do seu acesso.">
      {expirou ? <Aviso>Sua sessão expirou. Entre de novo.</Aviso> : null}
      <form className="flex flex-col gap-4" onSubmit={enviar}>
        <Campo rotulo="E-mail" htmlFor="email">
          <Input
            id="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            required
            autoFocus
            disabled={enviando}
            placeholder="voce@empresa.com.br"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Campo>
        <Campo
          rotulo="Senha"
          htmlFor="senha"
          extra={
            <Link to="/esqueci-senha" className={`text-[13px] ${classeLink}`}>
              Esqueci minha senha
            </Link>
          }
        >
          <InputSenha
            ref={campoSenha}
            id="senha"
            autoComplete="current-password"
            required
            disabled={enviando}
            aria-invalid={erro === 'credenciais' || undefined}
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
          />
        </Campo>
        {erro ? (
          <AvisoErro texto={MENSAGEM_LOGIN[erro]}>
            {erro === 'email_nao_confirmado' ? (
              <Button
                variant="link"
                className="ml-1 text-[13px] text-perigo-texto"
                onClick={() => void reenviarConfirmacao()}
                disabled={reenviando || !email.trim()}
              >
                {reenviando ? 'Reenviando…' : 'Reenviar e-mail'}
              </Button>
            ) : null}
          </AvisoErro>
        ) : null}
        <Button type="submit" tamanho="lg" className="mt-1 w-full" carregando={enviando} textoCarregando="Entrando…">
          Entrar
        </Button>
      </form>
    </MolduraAuth>
  )
}

export function EsqueciSenhaPagina() {
  const [email, setEmail] = useState('')
  const [estado, setEstado] = useState<'form' | 'enviando' | 'enviado'>('form')
  const [erro, setErro] = useState<string | null>(null)

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setErro(null)
    setEstado('enviando')
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/definir-senha`,
    })
    const resultado = resultadoEsqueciSenha(error)
    if (resultado === 'enviado') return setEstado('enviado')
    setEstado('form')
    setErro(resultado === 'muitas_tentativas' ? MENSAGEM_LOGIN.muitas_tentativas : MENSAGEM_LOGIN.rede)
  }

  const voltar = (
    <Link to="/entrar" className={classeLink}>
      Voltar para o login
    </Link>
  )

  if (estado === 'enviado') {
    return (
      <MolduraAuth titulo="Confira seu e-mail" rodape={voltar}>
        <div role="status" className="flex items-start gap-3 rounded-ui border border-sucesso-borda bg-sucesso-suave px-3.5 py-3 text-[13px] text-sucesso-texto">
          <MailCheck className="mt-px size-4 shrink-0" aria-hidden />
          <p>Se esse e-mail tiver acesso, você vai receber um link em alguns minutos.</p>
        </div>
        <p className="mt-4 text-[13px] text-texto-2">Não chegou? Olhe a caixa de spam ou peça de novo daqui a pouco.</p>
      </MolduraAuth>
    )
  }

  return (
    <MolduraAuth titulo="Esqueci minha senha" descricao="Enviamos um link para você criar uma senha nova." rodape={voltar}>
      <form className="flex flex-col gap-4" onSubmit={enviar}>
        <Campo rotulo="E-mail" htmlFor="email">
          <Input
            id="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            required
            autoFocus
            disabled={estado === 'enviando'}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </Campo>
        <AvisoErro texto={erro} />
        <Button type="submit" tamanho="lg" className="mt-1 w-full" carregando={estado === 'enviando'} textoCarregando="Enviando…">
          Enviar link
        </Button>
      </form>
    </MolduraAuth>
  )
}

export function DefinirSenhaPagina() {
  const { sessao, carregandoSessao } = useSessao()
  const variante = varianteDefinirSenha(linkAuthAtual(), Boolean(sessao))
  const nomeConta = useNomeConta(!carregandoSessao && variante === 'convite')

  if (carregandoSessao) {
    return (
      <MolduraAuth titulo="Definir senha">
        <div className="flex justify-center py-10">
          <Spinner className="size-6" rotulo="Carregando" />
        </div>
      </MolduraAuth>
    )
  }

  if (variante === 'expirado') {
    return (
      <MolduraAuth titulo="Link expirado">
        <AvisoErro texto="Este link expirou. Peça um novo ao administrador ou use 'Esqueci minha senha'." />
        <div className="mt-5 flex flex-col gap-2">
          <Button asChild tamanho="lg" className="w-full">
            <Link to="/esqueci-senha">Esqueci minha senha</Link>
          </Button>
          <Button asChild variant="secundaria" tamanho="lg" className="w-full">
            <Link to="/entrar">Voltar para o login</Link>
          </Button>
        </div>
      </MolduraAuth>
    )
  }

  const convite = variante === 'convite'
  return (
    <MolduraAuth
      titulo={convite ? 'Crie sua senha' : 'Nova senha'}
      descricao={
        <>
          {convite && nomeConta.data ? (
            <>
              Acesso à <strong className="font-semibold text-texto">{nomeConta.data}</strong>
              <br />
            </>
          ) : null}
          <span className="text-texto-3">{sessao?.user.email}</span>
        </>
      }
    >
      <FormNovaSenha rotuloBotao={convite ? 'Salvar e entrar' : 'Salvar nova senha'} />
    </MolduraAuth>
  )
}

function FormNovaSenha({ rotuloBotao }: { rotuloBotao: string }) {
  const [senha, setSenha] = useState('')
  const [confirmacao, setConfirmacao] = useState('')
  const [erros, setErros] = useState<ErrosSenha>({})
  const [erroGeral, setErroGeral] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const navigate = useNavigate()
  const qc = useQueryClient()

  async function enviar(e: FormEvent) {
    e.preventDefault()
    setErroGeral(null)
    const v = validarSenhas(senha, confirmacao)
    setErros(v)
    if (v.senha || v.confirmacao) return
    setEnviando(true)
    const { error } = await supabase.auth.updateUser({ password: senha })
    setEnviando(false)
    if (error) return setErroGeral(mensagemErroNovaSenha(error))
    await qc.invalidateQueries({ queryKey: ['eu'] })
    navigate('/mensagens', { replace: true })
  }

  return (
    <form className="flex flex-col gap-4" onSubmit={enviar} noValidate>
      <Campo rotulo="Senha" htmlFor="senha" erro={erros.senha} dica={`Mínimo de ${SENHA_MINIMA} caracteres`}>
        <InputSenha
          id="senha"
          autoComplete="new-password"
          autoFocus
          disabled={enviando}
          aria-invalid={Boolean(erros.senha) || undefined}
          aria-describedby={erros.senha ? 'senha-erro' : 'senha-dica'}
          value={senha}
          onChange={(e) => {
            setSenha(e.target.value)
            if (erros.senha && e.target.value.length >= SENHA_MINIMA) setErros((x) => ({ ...x, senha: undefined }))
          }}
        />
      </Campo>
      <Campo rotulo="Confirmar senha" htmlFor="confirmacao" erro={erros.confirmacao}>
        <InputSenha
          id="confirmacao"
          autoComplete="new-password"
          disabled={enviando}
          aria-invalid={Boolean(erros.confirmacao) || undefined}
          aria-describedby={erros.confirmacao ? 'confirmacao-erro' : undefined}
          value={confirmacao}
          onChange={(e) => {
            setConfirmacao(e.target.value)
            if (erros.confirmacao && e.target.value === senha) setErros((x) => ({ ...x, confirmacao: undefined }))
          }}
        />
      </Campo>
      <AvisoErro texto={erroGeral} />
      <Button type="submit" tamanho="lg" className="mt-1 w-full" carregando={enviando} textoCarregando="Salvando…">
        {rotuloBotao}
      </Button>
    </form>
  )
}

/** Usuário logado sem conta vinculada (`/api/eu` responde 403). */
export function SemAcessoPagina() {
  const { sessao } = useSessao()
  const [saindo, setSaindo] = useState(false)
  return (
    <MolduraAuth titulo="Acesso pendente">
      <div role="status" className="rounded-ui border border-aviso-borda bg-aviso-suave px-3.5 py-3 text-[13px] text-aviso-texto">
        Seu acesso ainda não foi liberado. Fale com o administrador da sua empresa.
      </div>
      {sessao?.user.email ? (
        <p className="mt-4 text-[13px] text-texto-2">
          Você entrou como <span className="font-medium text-texto">{sessao.user.email}</span>.
        </p>
      ) : null}
      <Button
        variant="secundaria"
        tamanho="lg"
        className="mt-5 w-full"
        carregando={saindo}
        onClick={() => {
          setSaindo(true)
          void sair().finally(() => setSaindo(false))
        }}
      >
        <LogOut /> Sair
      </Button>
    </MolduraAuth>
  )
}
