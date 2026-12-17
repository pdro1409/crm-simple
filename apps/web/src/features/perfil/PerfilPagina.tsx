import { useEffect, useRef, useState, type FormEvent } from 'react'
import Cropper, { type Area } from 'react-easy-crop'
import { Camera, MailCheck, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { AvatarMembro } from '@/components/avatar-membro'
import { EstadoErro } from '@/components/estado'
import { ConfirmarDialog } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogRodape } from '@/components/ui/dialog'
import { AvisoErro, Campo, Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Interruptor } from '@/components/ui/switch'
import { useEuObrigatorio } from '../auth/sessao'
import { useSomNovasMensagens } from '../alertas/hooks'
import { Cartao, TituloSecao } from '../config/partes'
import { LinkTemaDoSistema, SwitchTema } from '../tema/SwitchTema'
import {
  MAX_NOME,
  MAX_NOME_ASSINATURA,
  prefixoAssinatura,
  useCancelarTrocaEmail,
  useEnviarFoto,
  usePerfil,
  useRemoverFoto,
  useSalvarConta,
  useSalvarNome,
  useSalvarPerfil,
  useTrocarEmail,
  useUsuarioAuth,
  validarArquivoFoto,
  validarNome,
  validarNomeAssinatura,
  type Perfil,
  type RecorteFoto,
} from './hooks'

/** Configurações › Meu perfil: foto, nome, e-mail de acesso, nome da assinatura e som. Todos os cargos. */
export function PerfilPagina() {
  const perfil = usePerfil()
  return (
    <div className="flex flex-col gap-4">
      <TituloSecao titulo="Meu perfil" descricao="Sua foto, seu nome, o e-mail de acesso e os avisos." />
      {perfil.isPending ? (
        <Cartao>
          <div className="flex flex-col gap-3 p-5" aria-busy="true" aria-label="Carregando perfil">
            <Skeleton className="size-20 rounded-full" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-9 w-full" />
          </div>
        </Cartao>
      ) : perfil.isError ? (
        <Cartao>
          <EstadoErro texto="Não foi possível carregar o perfil." aoTentar={() => void perfil.refetch()} />
        </Cartao>
      ) : (
        <>
          <CartaoIdentidade perfil={perfil.data} />
          <CartaoEmail />
          <FormAssinatura key={perfil.data.nomeAssinatura ?? ''} perfil={perfil.data} />
          <PreferenciaSom />
          <PreferenciaTema />
        </>
      )}
    </div>
  )
}

/** Foto (com recorte), nome editável e cargo (só leitura). */
function CartaoIdentidade({ perfil }: { perfil: Perfil }) {
  const inputFoto = useRef<HTMLInputElement>(null)
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [confirmarRemover, setConfirmarRemover] = useState(false)
  const remover = useRemoverFoto()

  function escolher(lista: FileList | null) {
    const f = lista?.[0]
    if (inputFoto.current) inputFoto.current.value = ''
    if (!f) return
    const problema = validarArquivoFoto(f)
    if (problema) {
      toast.error(problema)
      return
    }
    setArquivo(f)
  }

  return (
    <Cartao>
      <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-start">
        <div className="flex items-center gap-4 sm:flex-col sm:items-center sm:gap-2">
          <AvatarMembro
            membro={{ usuario_id: perfil.usuarioId, nome: perfil.nome, foto_path: perfil.fotoPath }}
            className="size-20 text-xl"
            titulo={perfil.fotoPath ? 'Sua foto' : 'Sem foto: aparecem as suas iniciais'}
          />
          <div className="flex flex-wrap gap-1">
            <input
              ref={inputFoto}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              data-testid="input-foto"
              onChange={(e) => escolher(e.target.files)}
            />
            <Button variant="secundaria" tamanho="sm" onClick={() => inputFoto.current?.click()}>
              <Camera /> {perfil.fotoPath ? 'Trocar foto' : 'Adicionar foto'}
            </Button>
            {perfil.fotoPath ? (
              <Button variant="fantasma" tamanho="sm" onClick={() => setConfirmarRemover(true)} carregando={remover.isPending}>
                <Trash2 /> Remover
              </Button>
            ) : null}
          </div>
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <FormNome key={perfil.nome} perfil={perfil} />
          <p className="text-[13px] text-texto-2">
            Cargo: <span className="font-medium text-texto">{perfil.cargo.nome}</span>
          </p>
          <p className="text-xs text-texto-3">PNG, JPG ou WebP até 5 MB. A foto aparece nas suas mensagens e nas conversas de que você cuida.</p>
        </div>
      </div>
      <DialogoRecorte arquivo={arquivo} aoFechar={() => setArquivo(null)} />
      <ConfirmarDialog
        aberto={confirmarRemover}
        aoMudar={setConfirmarRemover}
        titulo="Remover a foto?"
        descricao="No lugar dela aparecem as suas iniciais."
        rotuloConfirmar="Remover foto"
        destrutivo
        aoConfirmar={() => remover.mutate(undefined, { onSuccess: () => toast.success('Foto removida') })}
      />
    </Cartao>
  )
}

function FormNome({ perfil }: { perfil: Perfil }) {
  const [valor, setValor] = useState(perfil.nome)
  const salvar = useSalvarNome()
  const erro = validarNome(valor)
  const mudou = valor.trim() !== perfil.nome

  function enviar(e: FormEvent) {
    e.preventDefault()
    if (erro || !mudou) return
    salvar.mutate(valor, { onSuccess: () => toast.success('Nome salvo') })
  }

  return (
    <form onSubmit={enviar} noValidate className="flex flex-col gap-2">
      <Campo rotulo="Nome" htmlFor="perfil-nome" erro={mudou ? erro : null}>
        <div className="flex gap-2">
          <Input
            id="perfil-nome"
            value={valor}
            maxLength={MAX_NOME + 10}
            autoComplete="name"
            aria-invalid={(mudou && Boolean(erro)) || undefined}
            onChange={(e) => setValor(e.target.value)}
          />
          <Button type="submit" carregando={salvar.isPending} disabled={!mudou || Boolean(erro)} className="shrink-0">
            Salvar
          </Button>
        </div>
      </Campo>
    </form>
  )
}

/** Quadro redondo com arrastar e zoom; envia o recorte em pixels da imagem e o servidor corta. */
function DialogoRecorte({ arquivo, aoFechar }: { arquivo: File | null; aoFechar: () => void }) {
  return (
    <Dialog open={Boolean(arquivo)} onOpenChange={(v) => (!v ? aoFechar() : undefined)}>
      <DialogContent titulo="Ajustar foto" descricao="Arraste para posicionar e use o zoom para enquadrar.">
        {arquivo ? <Recorte arquivo={arquivo} aoFechar={aoFechar} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function Recorte({ arquivo, aoFechar }: { arquivo: File; aoFechar: () => void }) {
  const [url] = useState(() => URL.createObjectURL(arquivo))
  const [posicao, setPosicao] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [recorte, setRecorte] = useState<RecorteFoto | null>(null)
  const enviar = useEnviarFoto()
  useEffect(() => () => URL.revokeObjectURL(url), [url])

  function aoRecortar(_: Area, px: Area) {
    setRecorte({ x: Math.round(px.x), y: Math.round(px.y), largura: Math.round(px.width), altura: Math.round(px.height) })
  }

  function salvar() {
    if (!recorte) return
    enviar.mutate(
      { arquivo, recorte },
      {
        onSuccess: () => {
          toast.success('Foto atualizada')
          aoFechar()
        },
      },
    )
  }

  return (
    <>
      <div className="relative h-72 overflow-hidden rounded-ui bg-superficie-2">
        <Cropper
          image={url}
          crop={posicao}
          zoom={zoom}
          aspect={1}
          cropShape="round"
          showGrid={false}
          onCropChange={setPosicao}
          onZoomChange={setZoom}
          onCropComplete={aoRecortar}
          classes={{ cropAreaClassName: 'border-2 !border-superficie' }}
        />
      </div>
      <label className="mt-4 flex items-center gap-3 text-[13px] text-texto-2">
        Zoom
        <input
          type="range"
          min={1}
          max={3}
          step={0.05}
          value={zoom}
          aria-label="Zoom"
          onChange={(e) => setZoom(Number(e.target.value))}
          className="h-11 flex-1 accent-primaria"
        />
      </label>
      <DialogRodape>
        <Button variant="secundaria" onClick={aoFechar}>
          Cancelar
        </Button>
        <Button onClick={salvar} carregando={enviar.isPending} disabled={!recorte}>
          Salvar foto
        </Button>
      </DialogRodape>
    </>
  )
}

/**
 * E-mail de acesso. A troca passa pelo Auth (link de confirmação no endereço novo); até a confirmação o login
 * continua com o atual, e o cartão mostra a troca pendente com Reenviar e Cancelar.
 */
function CartaoEmail() {
  const usuario = useUsuarioAuth()
  const trocar = useTrocarEmail()
  const cancelar = useCancelarTrocaEmail()
  const [editando, setEditando] = useState(false)
  const [valor, setValor] = useState('')
  const [erro, setErro] = useState<string | null>(null)

  function enviar(e: FormEvent) {
    e.preventDefault()
    const v = valor.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return setErro('Informe um e-mail válido.')
    if (v === usuario.data?.email.toLowerCase()) return setErro('Este já é o seu e-mail.')
    setErro(null)
    trocar.mutate(v, {
      onSuccess: () => {
        setEditando(false)
        setValor('')
        toast.success('Enviamos o link de confirmação')
      },
    })
  }

  return (
    <Cartao>
      <div className="flex flex-col gap-3 p-5">
        <div>
          <h3 className="text-sm font-semibold">E-mail de acesso</h3>
          {usuario.isPending ? (
            <Skeleton className="mt-1 h-4 w-48" />
          ) : usuario.isError ? (
            <p className="text-[13px] text-texto-2">Não foi possível carregar o e-mail.</p>
          ) : (
            <p className="truncate text-[13px] text-texto-2">{usuario.data.email}</p>
          )}
        </div>
        {usuario.data?.novoEmail ? (
          <div role="status" className="flex flex-col gap-2 rounded-ui border border-aviso-borda bg-aviso-suave px-3 py-2.5 text-[13px] text-aviso-texto">
            <p className="flex items-start gap-2">
              <MailCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span className="min-w-0">
                Aguardando confirmação em <strong className="break-all font-semibold">{usuario.data.novoEmail}</strong>. Até lá,
                o login continua com o e-mail atual.
              </span>
            </p>
            <div className="flex flex-wrap gap-2 pl-6">
              <Button
                variant="secundaria"
                tamanho="sm"
                carregando={trocar.isPending}
                onClick={() => trocar.mutate(usuario.data!.novoEmail!, { onSuccess: () => toast.success('Link reenviado') })}
              >
                Reenviar
              </Button>
              <Button
                variant="fantasma"
                tamanho="sm"
                carregando={cancelar.isPending}
                onClick={() => cancelar.mutate(undefined, { onSuccess: () => toast.success('Troca de e-mail cancelada') })}
              >
                Cancelar troca
              </Button>
            </div>
          </div>
        ) : editando ? (
          <form onSubmit={enviar} noValidate className="flex flex-col gap-2">
            <Campo rotulo="Novo e-mail" htmlFor="perfil-email" dica="Enviamos um link para confirmar o endereço novo.">
              <Input
                id="perfil-email"
                type="email"
                autoComplete="email"
                value={valor}
                autoFocus
                aria-invalid={Boolean(erro) || undefined}
                onChange={(e) => setValor(e.target.value)}
              />
            </Campo>
            <AvisoErro texto={erro} />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secundaria"
                onClick={() => {
                  setEditando(false)
                  setErro(null)
                }}
              >
                Cancelar
              </Button>
              <Button type="submit" carregando={trocar.isPending}>
                Enviar link
              </Button>
            </div>
          </form>
        ) : usuario.data ? (
          <div>
            <Button variant="secundaria" tamanho="sm" onClick={() => setEditando(true)}>
              Trocar e-mail
            </Button>
          </div>
        ) : null}
      </div>
    </Cartao>
  )
}

function FormAssinatura({ perfil }: { perfil: Perfil }) {
  const [valor, setValor] = useState(perfil.nomeAssinatura ?? '')
  const [tocado, setTocado] = useState(false)
  const salvar = useSalvarPerfil()
  const erro = validarNomeAssinatura(valor)
  const efetivo = valor.trim() || perfil.nome
  const mudou = (valor.trim() || null) !== (perfil.nomeAssinatura ?? null)

  function enviar(e: FormEvent) {
    e.preventDefault()
    setTocado(true)
    if (erro || !mudou) return
    salvar.mutate(valor.trim() || null, { onSuccess: () => toast.success('Assinatura salva') })
  }

  return (
    <Cartao>
      <form onSubmit={enviar} className="flex flex-col gap-4 p-5" noValidate>
        <div>
          <h3 className="text-sm font-semibold">Assinatura</h3>
          <p className="text-[13px] text-texto-2">
            {perfil.assinaturaPadrao
              ? 'A empresa assina as mensagens: este nome vai em negrito antes de cada mensagem sua.'
              : 'Nome que vai em negrito antes das suas mensagens se a empresa ligar a assinatura.'}{' '}
            Vazio usa o seu nome.
          </p>
        </div>
        <Campo
          rotulo="Nome da assinatura"
          htmlFor="nome-assinatura"
          erro={tocado || valor.length > 0 ? erro : null}
          dica={`Até ${MAX_NOME_ASSINATURA} caracteres, sem asterisco.`}
        >
          <Input
            id="nome-assinatura"
            value={valor}
            placeholder={perfil.nome}
            maxLength={MAX_NOME_ASSINATURA + 20}
            aria-invalid={Boolean(erro) || undefined}
            aria-describedby={erro ? 'nome-assinatura-erro' : 'nome-assinatura-dica'}
            onChange={(e) => setValor(e.target.value)}
            onBlur={() => setTocado(true)}
          />
        </Campo>
        <div className="flex flex-col gap-1.5">
          <p className="text-[13px] font-medium">Prévia</p>
          <div className="fundo-chat flex justify-end rounded-ui px-3 py-3">
            <div className="max-w-[85%] rounded-ui bg-bolha-saida px-2 py-1.5 text-[14.2px] leading-[19px] shadow-bolha">
              <p className="text-[13px] font-semibold text-texto-2" data-testid="previa-assinatura">
                {efetivo}:
              </p>
              <p>Olá! Como posso ajudar?</p>
            </div>
          </div>
          <p className="text-xs text-texto-3">
            O lead recebe: <code className="font-mono">{prefixoAssinatura(efetivo)}</code>
          </p>
        </div>
        <div className="flex justify-end">
          <Button type="submit" carregando={salvar.isPending} disabled={!mudou || Boolean(erro)}>
            Salvar
          </Button>
        </div>
      </form>
    </Cartao>
  )
}

function PreferenciaSom() {
  const eu = useEuObrigatorio()
  const [som, setSom] = useSomNovasMensagens(eu.usuarioId)
  return (
    <Cartao>
      <div className="flex items-center gap-4 px-5 py-4">
        <div className="min-w-0 flex-1">
          <p id="rotulo-som" className="text-sm font-semibold">
            Som de novas mensagens
          </p>
          <p className="text-[13px] text-texto-2">
            Toca quando um lead escreve e você está em outra conversa ou em outra aba. Vale só neste navegador.
          </p>
        </div>
        <Interruptor ligado={som} aoMudar={setSom} aria-labelledby="rotulo-som" />
      </div>
    </Cartao>
  )
}

/** Tema claro/escuro: segue o sistema até a pessoa escolher; a escolha vale neste navegador. */
function PreferenciaTema() {
  return (
    <Cartao>
      <div className="flex items-center gap-4 px-5 py-4">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Tema escuro</p>
          <p className="text-[13px] text-texto-2">Segue o tema do sistema até você escolher. Vale só neste navegador.</p>
          <LinkTemaDoSistema />
        </div>
        <SwitchTema />
      </div>
    </Cartao>
  )
}

/** Configurações › Empresa (só acesso total): assinatura das mensagens, regra da conta inteira. */
export function EmpresaPagina() {
  const perfil = usePerfil()
  const salvar = useSalvarConta()
  return (
    <div className="flex flex-col gap-4">
      <TituloSecao titulo="Empresa" descricao="Regras que valem para toda a equipe." />
      <Cartao>
        {perfil.isPending ? (
          <div className="p-5" aria-busy="true" aria-label="Carregando">
            <Skeleton className="h-10 w-full" />
          </div>
        ) : perfil.isError ? (
          <EstadoErro texto="Não foi possível carregar." aoTentar={() => void perfil.refetch()} />
        ) : (
          <div className="flex items-center gap-4 px-5 py-4">
            <div className="min-w-0 flex-1">
              <p id="rotulo-assinar-padrao" className="text-sm font-semibold">
                Assinar mensagens com o nome do atendente
              </p>
              <p className="text-[13px] text-texto-2">
                Ligado, toda mensagem digitada pela equipe (envio, resposta e agendada) sai com o nome em negrito no
                começo. Automação, fora do horário, áudio e figurinha vão sem assinatura.
              </p>
            </div>
            <Interruptor
              ligado={salvar.isPending ? Boolean(salvar.variables) : perfil.data.assinaturaPadrao}
              disabled={salvar.isPending}
              aoMudar={(v) =>
                salvar.mutate(v, {
                  onSuccess: () => toast.success(v ? 'Assinatura ligada' : 'Assinatura desligada'),
                })
              }
              aria-labelledby="rotulo-assinar-padrao"
            />
          </div>
        )}
      </Cartao>
    </div>
  )
}
