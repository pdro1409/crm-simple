import { useState } from 'react'
import { Link } from 'react-router'
import { Eye, EyeOff, Phone, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ApiError, mensagemDeErro } from '@/lib/api'
import { formatarTelefone } from '@/lib/formato'
import type { LeadTelefone } from '@/lib/tipos'
import { usePode } from '../auth/sessao'
import { BlocoRecolhivel } from '../mensagens/BlocoRecolhivel'
import { useRenomearLead, type LeadDetalhe } from '../mensagens/hooks-lead'
import { aniversarioParaEdicao, lerAniversario, textoAniversario } from './aniversario'
import { CampoEditavel } from './CampoEditavel'
import { DialogoEndereco } from './DialogoEndereco'
import { documentoValido, emailValido, formatarCep, formatarDocumento, mascararDocumentoDigitando, tipoDocumento } from './formato'
import { FormTelefone } from './FormTelefone'
import { useAtualizarLead, useRevelarDocumento, useTelefonesLead, type DadosLead } from './hooks'
import { LinhaFicha } from './partes'

function useSalvarCampo(leadId: string) {
  const atualizar = useAtualizarLead()
  return (dados: DadosLead) => atualizar.mutateAsync({ leadId, dados })
}

/* ---------- Perfil ---------- */

/**
 * "Perfil": linhas rótulo/valor (Nome, E-mail, Telefone, Documento, Data de nascimento, Empresa), cada valor
 * editado no lugar (`CampoEditavel`), com as mesmas validações e estados de antes.
 */
export function BlocoPerfil({ lead }: { lead: LeadDetalhe }) {
  const podeEditar = usePode('leads.editar')
  const salvar = useSalvarCampo(lead.id)
  const renomear = useRenomearLead()
  const temAniversario = lead.aniversario_dia != null && lead.aniversario_mes != null
  return (
    <BlocoRecolhivel titulo="Perfil">
      <div className="flex flex-col">
        <LinhaFicha rotulo="Nome">
          <CampoEditavel
            rotulo="Nome"
            alinhar="direita"
            valor={lead.nome}
            vazio="Nome do lead"
            maxLength={120}
            autoComplete="name"
            validar={(t) => (t.trim() ? null : 'Informe o nome.')}
            aoSalvar={(t) => renomear.mutateAsync({ leadId: lead.id, nome: t.trim() })}
            somenteLeitura={!podeEditar}
          />
        </LinhaFicha>
        <LinhaFicha rotulo="E-mail">
          <CampoEditavel
            rotulo="E-mail"
            alinhar="direita"
            valor={lead.email}
            vazio="Email do lead"
            tipo="email"
            inputMode="email"
            autoComplete="email"
            maxLength={254}
            validar={(t) => (t.trim() && !emailValido(t) ? 'E-mail inválido.' : null)}
            aoSalvar={(t) => salvar({ email: t.trim() || null })}
            somenteLeitura={!podeEditar}
          />
        </LinhaFicha>
        <LinhaFicha rotulo="Telefone" alinhar="topo">
          <Telefones lead={lead} podeEditar={podeEditar} />
        </LinhaFicha>
        <LinhaFicha rotulo="Documento">
          <CampoDocumento lead={lead} />
        </LinhaFicha>
        <LinhaFicha rotulo="Data de nascimento">
          <CampoEditavel
            rotulo="Aniversário"
            alinhar="direita"
            valor={temAniversario ? 'sim' : null}
            exibir={() => textoAniversario(lead.aniversario_dia!, lead.aniversario_mes!, lead.aniversario_ano)}
            valorInicial={
              temAniversario ? aniversarioParaEdicao(lead.aniversario_dia!, lead.aniversario_mes!, lead.aniversario_ano) : ''
            }
            vazio="Informe a data"
            placeholder="dd/mm ou dd/mm/aaaa"
            inputMode="numeric"
            maxLength={10}
            validar={(t) => {
              if (!t.trim()) return null
              const r = lerAniversario(t)
              return 'erro' in r ? r.erro : null
            }}
            aoSalvar={(t) => {
              if (!t.trim()) return salvar({ aniversario: null })
              const r = lerAniversario(t)
              if ('erro' in r) throw new Error(r.erro)
              return salvar({ aniversario: r })
            }}
            somenteLeitura={!podeEditar}
          />
        </LinhaFicha>
        <LinhaFicha rotulo="Empresa">
          <CampoEditavel
            rotulo="Empresa"
            alinhar="direita"
            valor={lead.empresa}
            vazio="Nome da empresa"
            maxLength={120}
            autoComplete="organization"
            aoSalvar={(t) => salvar({ empresa: t.trim() || null })}
            somenteLeitura={!podeEditar}
          />
        </LinhaFicha>
      </div>
    </BlocoRecolhivel>
  )
}

/** Telefone principal (o do WhatsApp, só leitura) e os outros telefones, com "Adicionar telefone". */
function Telefones({ lead, podeEditar }: { lead: LeadDetalhe; podeEditar: boolean }) {
  const telefones = useTelefonesLead(lead.id)
  const [novo, setNovo] = useState(false)
  const lista = telefones.data ?? []
  const principal = formatarTelefone(lead.telefone)
  return (
    <div className="flex min-w-0 flex-1 flex-col items-end">
      <span className="flex min-h-8 max-w-full items-center truncate text-sm tabular-nums pointer-coarse:min-h-11" title={principal}>
        {principal}
      </span>
      <ul className="flex w-full min-w-0 flex-col items-end" aria-label="Outros telefones">
        {lista.map((t) => (
          <ItemTelefone key={t.id} leadId={lead.id} telefone={t} podeEditar={podeEditar} />
        ))}
      </ul>
      {telefones.isError ? <p className="text-xs text-texto-3">Não foi possível carregar os telefones.</p> : null}
      {podeEditar && lista.length < 10 ? (
        <Popover open={novo} onOpenChange={setNovo}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="-mr-1.5 flex min-h-8 items-center gap-1.5 rounded-ui px-1.5 text-[13px] text-texto-3 hover:bg-hover hover:text-texto-2 focus-visible:outline-2 focus-visible:outline-foco pointer-coarse:min-h-11"
            >
              <Plus className="size-3.5 shrink-0" aria-hidden />
              Adicionar telefone
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-72 max-w-[calc(100vw-2rem)] p-3">
            <FormTelefone leadId={lead.id} aoFechar={() => setNovo(false)} />
          </PopoverContent>
        </Popover>
      ) : null}
    </div>
  )
}

function ItemTelefone({ leadId, telefone, podeEditar }: { leadId: string; telefone: LeadTelefone; podeEditar: boolean }) {
  const [aberto, setAberto] = useState(false)
  const numero = formatarTelefone(telefone.numero)
  const conteudo = (
    <>
      {telefone.rotulo ? <span className="min-w-0 truncate text-xs text-texto-3">{telefone.rotulo}</span> : null}
      <span className="shrink-0 tabular-nums">{numero}</span>
      <Phone className="size-3.5 shrink-0 text-texto-3" aria-hidden />
    </>
  )
  const dica = telefone.rotulo ? `${numero} (${telefone.rotulo})` : numero
  if (!podeEditar) {
    return (
      <li className="flex min-h-8 max-w-full min-w-0 items-center justify-end gap-2 text-sm pointer-coarse:min-h-11" title={dica}>
        {conteudo}
      </li>
    )
  }
  return (
    <li className="max-w-full min-w-0">
      <Popover open={aberto} onOpenChange={setAberto}>
        <PopoverTrigger asChild>
          <button
            type="button"
            title={dica}
            aria-label={`Editar telefone ${numero}${telefone.rotulo ? ` (${telefone.rotulo})` : ''}`}
            className="-mr-1.5 flex min-h-8 max-w-[calc(100%+0.375rem)] min-w-0 items-center justify-end gap-2 rounded-ui px-1.5 text-sm hover:bg-hover focus-visible:outline-2 focus-visible:outline-foco pointer-coarse:min-h-11"
          >
            {conteudo}
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-72 max-w-[calc(100vw-2rem)] p-3">
          <FormTelefone leadId={leadId} telefone={telefone} aoFechar={() => setAberto(false)} />
        </PopoverContent>
      </Popover>
    </li>
  )
}

/** Mensagem do 409 `documento_duplicado`, com link para o lead que já tem o documento. */
export function ErroDocumentoDuplicado({ erro }: { erro: unknown }) {
  if (!(erro instanceof ApiError) || erro.codigo !== 'documento_duplicado') return null
  const leadId = typeof erro.dados.leadId === 'string' ? erro.dados.leadId : null
  const tipo = erro.message.includes('CNPJ') ? 'CNPJ' : 'CPF'
  return (
    <span>
      Já existe um lead com este {tipo}.{' '}
      {leadId ? (
        <Link to={`/leads?lead=${leadId}`} className="font-medium text-primaria-texto underline underline-offset-2">
          Abrir lead
        </Link>
      ) : null}
    </span>
  )
}

function CampoDocumento({ lead }: { lead: LeadDetalhe }) {
  // Editar e revelar o documento exigem `leads.editar` (não há chave própria para o documento).
  const podeEditar = usePode('leads.editar')
  const salvar = useSalvarCampo(lead.id)
  const revelar = useRevelarDocumento()
  // O número inteiro só fica na memória deste campo, enquanto estiver revelado.
  const [revelado, setRevelado] = useState<{ mascara: string | null; numero: string } | null>(null)
  const numero = revelado && revelado.mascara === lead.documento_mascarado ? revelado.numero : null
  const tipo = tipoDocumento(lead.documento_mascarado)

  const acessorio = lead.documento_mascarado && podeEditar ? (
    <Button
      variant="fantasma"
      tamanho="icone-sm"
      aria-label={numero ? `Ocultar ${tipo}` : `Revelar ${tipo}`}
      title={numero ? `Ocultar ${tipo}` : `Revelar ${tipo}`}
      carregando={revelar.isPending}
      onClick={() => {
        if (numero) {
          setRevelado(null)
          return
        }
        revelar.mutate(lead.id, {
          onSuccess: (r) => setRevelado({ mascara: lead.documento_mascarado, numero: r.documento }),
        })
      }}
      className="text-texto-3"
    >
      {numero ? <EyeOff /> : <Eye />}
    </Button>
  ) : null

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <CampoEditavel
        rotulo="CPF ou CNPJ"
        alinhar="direita"
        valor={numero ? formatarDocumento(numero) : lead.documento_mascarado}
        vazio="Informe o documento"
        valorInicial={numero ? formatarDocumento(numero) : ''}
        placeholder="000.000.000-00"
        inputMode="numeric"
        maxLength={18}
        mascara={mascararDocumentoDigitando}
        validar={(t) => {
          const d = t.replace(/\D/g, '')
          if (!d) return null
          if (d.length !== 11 && d.length !== 14) return 'Informe 11 dígitos (CPF) ou 14 (CNPJ).'
          return documentoValido(d) ? null : `${d.length === 14 ? 'CNPJ' : 'CPF'} inválido.`
        }}
        aoSalvar={async (t) => {
          await salvar({ documento: t.replace(/\D/g, '') || null })
          setRevelado(null)
        }}
        renderErro={(e) =>
          e instanceof ApiError && e.codigo === 'documento_duplicado' ? <ErroDocumentoDuplicado erro={e} /> : null
        }
        acessorio={acessorio}
        somenteLeitura={!podeEditar}
      />
      {revelar.isError ? (
        <p role="alert" className="text-xs text-perigo-texto">
          {mensagemDeErro(revelar.error)}
        </p>
      ) : null}
    </div>
  )
}

/* ---------- Endereço principal ---------- */

/**
 * "Endereço principal", recolhido por padrão: CEP, rua, número, complemento, bairro, cidade e UF em linhas
 * rótulo/valor. A edição segue no diálogo com a busca do CEP.
 */
export function BlocoEndereco({ lead }: { lead: LeadDetalhe }) {
  const podeEditar = usePode('leads.editar')
  const [aberto, setAberto] = useState(false)
  const temEndereco = [lead.cep, lead.logradouro, lead.numero, lead.complemento, lead.bairro, lead.cidade, lead.uf].some(Boolean)
  const linhas: [string, string | null, string][] = [
    ['CEP', lead.cep ? formatarCep(lead.cep) : null, 'Informe o CEP'],
    ['Rua', lead.logradouro, 'Informe a rua'],
    ['Número', lead.numero, 'Informe o número'],
    ['Complemento', lead.complemento, 'Informe o complemento'],
    ['Bairro', lead.bairro, 'Informe o bairro'],
    ['Cidade', lead.cidade, 'Informe a cidade'],
    ['Estado', lead.uf, 'Selecione o estado'],
  ]
  return (
    <BlocoRecolhivel titulo="Endereço principal" inicialAberto={false}>
      <div className="flex flex-col">
        {linhas.map(([rotulo, valor, vazio]) => (
          <LinhaFicha key={rotulo} rotulo={rotulo}>
            <span
              className={valor ? 'min-w-0 truncate text-sm text-texto' : 'min-w-0 truncate text-sm text-texto-3'}
              title={valor ?? undefined}
            >
              {valor ?? (podeEditar ? vazio : '—')}
            </span>
          </LinhaFicha>
        ))}
      </div>
      {podeEditar ? (
        <>
          <div className="mt-2 flex justify-end">
            <Button variant="secundaria" tamanho="sm" onClick={() => setAberto(true)}>
              {temEndereco ? 'Editar endereço' : 'Adicionar endereço'}
            </Button>
          </div>
          <DialogoEndereco lead={lead} aberto={aberto} aoMudar={setAberto} />
        </>
      ) : null}
    </BlocoRecolhivel>
  )
}
