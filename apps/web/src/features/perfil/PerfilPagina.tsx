import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { EstadoErro } from '@/components/estado'
import { Button } from '@/components/ui/button'
import { Campo, Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Interruptor } from '@/components/ui/switch'
import { useEuObrigatorio, useSessao } from '../auth/sessao'
import { useSomNovasMensagens } from '../alertas/hooks'
import { Cartao, TituloSecao } from '../config/partes'
import {
  MAX_NOME_ASSINATURA,
  prefixoAssinatura,
  usePerfil,
  useSalvarConta,
  useSalvarPerfil,
  validarNomeAssinatura,
  type Perfil,
} from './hooks'

const ROTULO_PAPEL = { admin: 'Admin', atendente: 'Atendente' } as const

/** Configurações › Meu perfil: dados da conta (só leitura), nome da assinatura e som. Todos os papéis. */
export function PerfilPagina() {
  const perfil = usePerfil()
  return (
    <div className="flex flex-col gap-4">
      <TituloSecao titulo="Meu perfil" descricao="Seus dados, a assinatura das mensagens e os avisos." />
      {perfil.isPending ? (
        <Cartao>
          <div className="flex flex-col gap-3 p-5" aria-busy="true" aria-label="Carregando perfil">
            <Skeleton className="h-4 w-1/3" />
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
          <DadosConta perfil={perfil.data} />
          <FormAssinatura key={perfil.data.nomeAssinatura ?? ''} perfil={perfil.data} />
          <PreferenciaSom />
        </>
      )}
    </div>
  )
}

function DadosConta({ perfil }: { perfil: Perfil }) {
  const { sessao } = useSessao()
  const linhas: [string, string][] = [
    ['Nome', perfil.nome],
    ['Papel', ROTULO_PAPEL[perfil.papel]],
    ['E-mail', sessao?.user.email ?? '—'],
  ]
  return (
    <Cartao>
      <dl className="divide-y divide-borda">
        {linhas.map(([rotulo, valor]) => (
          <div key={rotulo} className="flex items-center gap-4 px-5 py-3 text-sm">
            <dt className="w-24 shrink-0 text-[13px] text-texto-3">{rotulo}</dt>
            <dd className="min-w-0 truncate font-medium">{valor}</dd>
          </div>
        ))}
      </dl>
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
            Nome que vai em negrito antes das suas mensagens, quando a assinatura está ligada. Vazio usa o seu nome.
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

/** Configurações › Empresa (admin): assinatura padrão dos envios. */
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
                Assinar mensagens por padrão
              </p>
              <p className="text-[13px] text-texto-2">
                A caixa de envio começa com a assinatura ligada. Cada atendente pode desligar na hora de enviar.
              </p>
            </div>
            <Interruptor
              ligado={salvar.isPending ? Boolean(salvar.variables) : perfil.data.assinaturaPadrao}
              disabled={salvar.isPending}
              aoMudar={(v) =>
                salvar.mutate(v, {
                  onSuccess: () => toast.success(v ? 'Assinatura padrão ligada' : 'Assinatura padrão desligada'),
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
