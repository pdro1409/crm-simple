import { useSyncExternalStore } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, avisarErro } from '@/lib/api'

/** `GET /api/eu/perfil`. `assinatura` é o nome efetivo (nome da assinatura ou, vazio, o nome). */
export type Perfil = {
  usuarioId: string
  contaId: string
  cargo: { id: string; nome: string; acessoTotal: boolean }
  nome: string
  nomeAssinatura: string | null
  assinatura: string
  assinaturaPadrao: boolean
}

export const CHAVE_PERFIL = ['eu-perfil'] as const

export function usePerfil() {
  return useQuery({
    queryKey: CHAVE_PERFIL,
    staleTime: 5 * 60_000,
    queryFn: ({ signal }) => api.get<Perfil>('/api/eu/perfil', signal),
  })
}

export const MAX_NOME_ASSINATURA = 60

/** Mesma regra da API: até 60 caracteres, sem `*` nem quebra de linha. `null` = válido. */
export function validarNomeAssinatura(valor: string): string | null {
  const v = valor.trim()
  if (v.length > MAX_NOME_ASSINATURA) return `Use até ${MAX_NOME_ASSINATURA} caracteres.`
  if (/[*\r\n]/.test(v)) return 'Não use asterisco (*) nem quebra de linha.'
  return null
}

/** Texto como o WhatsApp recebe: "*Nome:*". */
export function prefixoAssinatura(nome: string): string {
  return `*${nome}:*`
}

export function useSalvarPerfil() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (nomeAssinatura: string | null) =>
      api.patch<Perfil>('/api/eu/perfil', { nomeAssinatura: nomeAssinatura?.trim() || null }),
    onSuccess: (perfil) => qc.setQueryData(CHAVE_PERFIL, perfil),
    onError: avisarErro,
  })
}

export function useSalvarConta() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (assinaturaPadrao: boolean) =>
      api.patch<{ id: string; nome: string; assinaturaPadrao: boolean }>('/api/conta', { assinaturaPadrao }),
    onSuccess: (conta) =>
      qc.setQueryData<Perfil>(CHAVE_PERFIL, (p) => (p ? { ...p, assinaturaPadrao: conta.assinaturaPadrao } : p)),
    onError: avisarErro,
  })
}

// ---------------------------------------------------------------------------------------------
// "Assinar" da caixa de envio: começa no padrão da conta; a escolha do usuário vale até ele trocar
// de novo, só em memória (some ao recarregar a página). Guardada por usuário e zerada ao sair: quem
// entra depois no mesmo navegador não herda a escolha de outro.

const escolhasAssinar = new Map<string, boolean>()
const ouvintes = new Set<() => void>()
const avisar = () => ouvintes.forEach((f) => f())

export function escolherAssinar(usuarioId: string, v: boolean | null) {
  if (v === null) escolhasAssinar.delete(usuarioId)
  else escolhasAssinar.set(usuarioId, v)
  avisar()
}

/** Esquece as escolhas (SIGNED_OUT). */
export function limparEscolhasAssinar() {
  escolhasAssinar.clear()
  avisar()
}

function assinarEscolha(f: () => void) {
  ouvintes.add(f)
  return () => {
    ouvintes.delete(f)
  }
}

export type EstadoAssinar = 'carregando' | 'erro' | 'pronto'

/**
 * Estado do botão de assinar. Enquanto o perfil carrega (ou se falhou), não se sabe o padrão da conta nem o
 * nome: `assinar` fica `undefined` (o envio não manda o campo e a API aplica o padrão da conta) e o botão
 * fica desabilitado ("Carregando perfil…") ou oferece nova tentativa (`tentarDeNovo`).
 */
export function useAssinar(): {
  estado: EstadoAssinar
  ligado: boolean
  nome: string | null
  /** O que vai no envio: a escolha, com o perfil carregado; senão `undefined` (padrão da conta, na API). */
  assinar: boolean | undefined
  alternar: () => void
  tentarDeNovo: () => void
} {
  const { data, isError, refetch } = usePerfil()
  const usuarioId = data?.usuarioId ?? null
  const escolha = useSyncExternalStore(
    assinarEscolha,
    () => (usuarioId ? (escolhasAssinar.get(usuarioId) ?? null) : null),
    () => null,
  )
  const estado: EstadoAssinar = data ? 'pronto' : isError ? 'erro' : 'carregando'
  const ligado = data ? (escolha ?? data.assinaturaPadrao) : false
  return {
    estado,
    ligado,
    nome: data?.assinatura ?? null,
    assinar: data ? ligado : undefined,
    alternar: () => {
      if (usuarioId) escolherAssinar(usuarioId, !ligado)
    },
    tentarDeNovo: () => void refetch(),
  }
}
