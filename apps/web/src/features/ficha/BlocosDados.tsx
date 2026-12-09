import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Building2, Cake, Eye, EyeOff, IdCard, Mail, MapPin, Phone, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ApiError, mensagemDeErro } from '@/lib/api'
import { formatarTelefone } from '@/lib/formato'
import type { LeadTelefone } from '@/lib/tipos'
import { usePode } from '../auth/sessao'
import { BlocoRecolhivel } from '../mensagens/BlocoRecolhivel'
import type { LeadDetalhe } from '../mensagens/hooks-lead'
import { aniversarioParaEdicao, lerAniversario, textoAniversario } from './aniversario'
import { CampoEditavel } from './CampoEditavel'
import { DialogoEndereco } from './DialogoEndereco'
import { documentoValido, emailValido, formatarDocumento, linhasEndereco, mascararDocumentoDigitando, tipoDocumento } from './formato'
import { FormTelefone } from './FormTelefone'
import { useAtualizarLead, useRevelarDocumento, useTelefonesLead, type DadosLead } from './hooks'

function useSalvarCampo(leadId: string) {
  const atualizar = useAtualizarLead()
  return (dados: DadosLead) => atualizar.mutateAsync({ leadId, dados })
}

/** Linha "rótulo: campo" da ficha, com o rótulo pequeno acima (cabe em 360 px). */
function Linha({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-xs text-texto-3">{rotulo}</span>
      {children}
    </div>
  )
}

/* ---------- Dados de contato ---------- */

export function BlocoContato({ lead }: { lead: LeadDetalhe }) {
  const podeEditar = usePode('leads.editar')
  const salvar = useSalvarCampo(lead.id)
  const telefones = useTelefonesLead(lead.id)
  const [novo, setNovo] = useState(false)
  const lista = telefones.data ?? []
  return (
    <BlocoRecolhivel titulo="Dados de contato">
      <div className="flex flex-col gap-3">
        <Linha rotulo="E-mail">
          <CampoEditavel
            rotulo="E-mail"
            icone={<Mail />}
            valor={lead.email}
            vazio="Adicionar e-mail"
            tipo="email"
            inputMode="email"
            autoComplete="email"
            maxLength={254}
            validar={(t) => (t.trim() && !emailValido(t) ? 'E-mail inválido.' : null)}
            aoSalvar={(t) => salvar({ email: t.trim() || null })}
            somenteLeitura={!podeEditar}
          />
        </Linha>
        <Linha rotulo="Outros telefones">
          <ul className="flex flex-col">
            {lista.map((t) => (
              <ItemTelefone key={t.id} leadId={lead.id} telefone={t} podeEditar={podeEditar} />
            ))}
          </ul>
          {telefones.isError ? <p className="text-xs text-texto-3">Não foi possível carregar os telefones.</p> : null}
          {!podeEditar && lista.length === 0 && !telefones.isError ? <p className="text-sm text-texto-3">—</p> : null}
          {podeEditar && lista.length < 10 ? (
            <Popover open={novo} onOpenChange={setNovo}>
              <PopoverTrigger asChild>
                <button
                  type="button"
                  className="-mx-1.5 flex min-h-8 items-center gap-2 rounded-ui px-1.5 text-left text-sm text-texto-3 hover:bg-hover focus-visible:outline-2 focus-visible:outline-foco pointer-coarse:min-h-11"
                >
                  <Plus className="size-4 shrink-0" aria-hidden />
                  Adicionar telefone
                </button>
              </PopoverTrigger>
              <PopoverContent className="w-72 max-w-[calc(100vw-2rem)] p-3">
                <FormTelefone leadId={lead.id} aoFechar={() => setNovo(false)} />
              </PopoverContent>
            </Popover>
          ) : null}
        </Linha>
      </div>
    </BlocoRecolhivel>
  )
}

function ItemTelefone({ leadId, telefone, podeEditar }: { leadId: string; telefone: LeadTelefone; podeEditar: boolean }) {
  const [aberto, setAberto] = useState(false)
  const numero = formatarTelefone(telefone.numero)
  if (!podeEditar) {
    return (
      <li className="flex min-h-8 min-w-0 items-center gap-2 text-sm pointer-coarse:min-h-11">
        <Phone className="size-4 shrink-0 text-texto-3" aria-hidden />
        <span className="shrink-0 tabular-nums">{numero}</span>
        {telefone.rotulo ? <span className="min-w-0 truncate text-xs text-texto-3">{telefone.rotulo}</span> : null}
      </li>
    )
  }
  return (
    <li>
      <Popover open={aberto} onOpenChange={setAberto}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`Editar telefone ${numero}${telefone.rotulo ? ` (${telefone.rotulo})` : ''}`}
            className="-mx-1.5 flex min-h-8 w-[calc(100%+0.75rem)] min-w-0 items-center gap-2 rounded-ui px-1.5 text-left text-sm hover:bg-hover focus-visible:outline-2 focus-visible:outline-foco pointer-coarse:min-h-11"
          >
            <Phone className="size-4 shrink-0 text-texto-3" aria-hidden />
            <span className="shrink-0 tabular-nums">{numero}</span>
            {telefone.rotulo ? <span className="min-w-0 truncate text-xs text-texto-3">{telefone.rotulo}</span> : null}
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-72 max-w-[calc(100vw-2rem)] p-3">
          <FormTelefone leadId={leadId} telefone={telefone} aoFechar={() => setAberto(false)} />
        </PopoverContent>
      </Popover>
    </li>
  )
}

/* ---------- Dados pessoais ---------- */

export function BlocoPessoal({ lead }: { lead: LeadDetalhe }) {
  const podeEditar = usePode('leads.editar')
  const salvar = useSalvarCampo(lead.id)
  const temAniversario = lead.aniversario_dia != null && lead.aniversario_mes != null
  return (
    <BlocoRecolhivel titulo="Dados pessoais">
      <div className="flex flex-col gap-3">
        <Linha rotulo="Aniversário">
          <CampoEditavel
            rotulo="Aniversário"
            icone={<Cake />}
            valor={temAniversario ? 'sim' : null}
            exibir={() => textoAniversario(lead.aniversario_dia!, lead.aniversario_mes!, lead.aniversario_ano)}
            valorInicial={
              temAniversario ? aniversarioParaEdicao(lead.aniversario_dia!, lead.aniversario_mes!, lead.aniversario_ano) : ''
            }
            vazio="Adicionar aniversário"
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
        </Linha>
        <Linha rotulo="CPF ou CNPJ">
          <CampoDocumento lead={lead} />
        </Linha>
      </div>
    </BlocoRecolhivel>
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
    <div className="flex flex-col gap-1">
      <CampoEditavel
        rotulo="CPF ou CNPJ"
        icone={<IdCard />}
        valor={numero ? formatarDocumento(numero) : lead.documento_mascarado}
        vazio="Adicionar CPF ou CNPJ"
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

/* ---------- Empresa e endereço ---------- */

export function BlocoEmpresa({ lead }: { lead: LeadDetalhe }) {
  const podeEditar = usePode('leads.editar')
  const salvar = useSalvarCampo(lead.id)
  const [aberto, setAberto] = useState(false)
  const linhas = linhasEndereco(lead)
  return (
    <BlocoRecolhivel titulo="Empresa e endereço">
      <div className="flex flex-col gap-3">
        <Linha rotulo="Empresa">
          <CampoEditavel
            rotulo="Empresa"
            icone={<Building2 />}
            valor={lead.empresa}
            vazio="Adicionar empresa"
            maxLength={120}
            autoComplete="organization"
            aoSalvar={(t) => salvar({ empresa: t.trim() || null })}
            somenteLeitura={!podeEditar}
          />
        </Linha>
        <Linha rotulo="Endereço">
          {!podeEditar ? (
            <div className="flex min-h-8 min-w-0 items-start gap-2 py-1 text-sm pointer-coarse:min-h-11">
              <MapPin className="mt-0.5 size-4 shrink-0 text-texto-3" aria-hidden />
              {linhas.length ? (
                <span className="flex min-w-0 flex-col">
                  {linhas.map((l, i) => (
                    <span key={i} className={i === 0 ? 'break-words text-texto' : 'break-words text-[13px] text-texto-2'}>
                      {l}
                    </span>
                  ))}
                </span>
              ) : (
                <span className="text-texto-3">—</span>
              )}
            </div>
          ) : (
          <button
            type="button"
            onClick={() => setAberto(true)}
            aria-label={linhas.length ? 'Editar endereço' : 'Adicionar endereço'}
            className="-mx-1.5 flex min-h-8 min-w-0 items-start gap-2 rounded-ui px-1.5 py-1 text-left text-sm hover:bg-hover focus-visible:outline-2 focus-visible:outline-foco pointer-coarse:min-h-11"
          >
            <MapPin className="mt-0.5 size-4 shrink-0 text-texto-3" aria-hidden />
            {linhas.length ? (
              <span className="flex min-w-0 flex-col">
                {linhas.map((l, i) => (
                  <span key={i} className={i === 0 ? 'break-words text-texto' : 'break-words text-[13px] text-texto-2'}>
                    {l}
                  </span>
                ))}
              </span>
            ) : (
              <span className="text-texto-3">Adicionar endereço</span>
            )}
          </button>
          )}
        </Linha>
      </div>
      {podeEditar ? <DialogoEndereco lead={lead} aberto={aberto} aoMudar={setAberto} /> : null}
    </BlocoRecolhivel>
  )
}
