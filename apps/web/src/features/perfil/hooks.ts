import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api, avisarErro } from '@/lib/api'
import { supabase } from '@/lib/supabase'
import { CHAVE_EU } from '../auth/sessao'

/** `GET /api/eu/perfil`. `assinatura` é o nome efetivo (nome da assinatura ou, vazio, o nome). */
export type Perfil = {
  usuarioId: string
  contaId: string
  cargo: { id: string; nome: string; acessoTotal: boolean }
  nome: string
  nomeAssinatura: string | null
  assinatura: string
  /** Regra da conta: ligada, toda mensagem digitada pelo atendente sai assinada. */
  assinaturaPadrao: boolean
  /** Foto no bucket `avatares` (null = iniciais). */
  fotoPath: string | null
}

export const CHAVE_PERFIL = ['eu-perfil'] as const

/** Opções da consulta (também usadas para adiantar a busca ao abrir uma conversa, ver `useAdiantarConversa`). */
export const consultaPerfil = queryOptions({
  queryKey: CHAVE_PERFIL,
  staleTime: 5 * 60_000,
  queryFn: ({ signal }) => api.get<Perfil>('/api/eu/perfil', signal),
})

export function usePerfil() {
  return useQuery(consultaPerfil)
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
// Assinatura no envio: segue a regra da conta (`contas.assinatura_padrao`), sem escolha por mensagem. A caixa de
// envio só precisa saber se a regra está ligada e o nome, para a prévia do agendamento e a bolha otimista (a API
// decide de verdade).

export type EstadoAssinar = 'carregando' | 'erro' | 'pronto'

export type AssinaturaConta = {
  estado: EstadoAssinar
  /** A conta assina as mensagens digitadas pelos atendentes. Enquanto o perfil carrega, `false`. */
  ligado: boolean
  /** Nome que vai na assinatura (`*Nome:*`), ou null antes do perfil. */
  nome: string | null
}

export function useAssinar(): AssinaturaConta {
  const { data, isError } = usePerfil()
  return {
    estado: data ? 'pronto' : isError ? 'erro' : 'carregando',
    ligado: data?.assinaturaPadrao ?? false,
    nome: data?.assinatura ?? null,
  }
}

// ---------------------------------------------------------------------------------------------
// Nome, foto e e-mail do próprio usuário.

/** Depois de mudar nome ou foto: perfil, `/api/eu` (nome no menu) e a lista de membros (bolhas, responsável). */
function aoMudarMembro(qc: ReturnType<typeof useQueryClient>, perfil: Perfil) {
  qc.setQueryData(CHAVE_PERFIL, perfil)
  void qc.invalidateQueries({ queryKey: [CHAVE_EU] })
  void qc.invalidateQueries({ queryKey: ['membros'] })
  void qc.invalidateQueries({ queryKey: ['membros-admin'] })
}

export const MAX_NOME = 120

/** Mesma regra do banco: 1 a 120 caracteres depois do trim. */
export function validarNome(valor: string): string | null {
  const v = valor.trim()
  if (!v) return 'Informe o seu nome.'
  if (v.length > MAX_NOME) return `Use até ${MAX_NOME} caracteres.`
  return null
}

export function useSalvarNome() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (nome: string) => api.patch<Perfil>('/api/eu/perfil', { nome: nome.trim() }),
    onSuccess: (perfil) => aoMudarMembro(qc, perfil),
    onError: avisarErro,
  })
}

/** Recorte em pixels da imagem como o navegador mostra (o `croppedAreaPixels` do react-easy-crop). */
export type RecorteFoto = { x: number; y: number; largura: number; altura: number }

export const LIMITE_FOTO_BYTES = 5 * 1024 * 1024
export const TIPOS_FOTO = ['image/png', 'image/jpeg', 'image/webp'] as const

/** Confere tipo e tamanho antes do recorte. `null` = arquivo aceito. */
export function validarArquivoFoto(arquivo: Pick<File, 'type' | 'size'>): string | null {
  if (!(TIPOS_FOTO as readonly string[]).includes(arquivo.type)) return 'Use uma imagem PNG, JPG ou WebP.'
  if (arquivo.size > LIMITE_FOTO_BYTES) return 'A imagem passa de 5 MB.'
  return null
}

export function useEnviarFoto() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ arquivo, recorte }: { arquivo: File; recorte: RecorteFoto }) => {
      const form = new FormData()
      form.append('arquivo', arquivo)
      form.append('recorte', JSON.stringify(recorte))
      return api.post<Perfil>('/api/eu/foto', form)
    },
    onSuccess: (perfil) => aoMudarMembro(qc, perfil),
    onError: avisarErro,
  })
}

export function useRemoverFoto() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api.delete<Perfil>('/api/eu/foto'),
    onSuccess: (perfil) => aoMudarMembro(qc, perfil),
    onError: avisarErro,
  })
}

export const CHAVE_USUARIO_AUTH = ['auth-usuario'] as const

/** Usuário do Auth (e-mail atual e `new_email` da troca pendente), lido do servidor do Auth. */
export function useUsuarioAuth() {
  return useQuery({
    queryKey: CHAVE_USUARIO_AUTH,
    refetchOnWindowFocus: 'always',
    queryFn: async () => {
      const { data, error } = await supabase.auth.getUser()
      if (error) throw error
      return { email: data.user.email ?? '', novoEmail: data.user.new_email || null }
    },
  })
}

/**
 * Erros do Auth na troca de e-mail, em português. E-mail já cadastrado recebe mensagem genérica, como no convite:
 * a tela não revela quem usa o sistema.
 */
export function mensagemErroEmail(erro: unknown): string {
  const e = erro as { code?: string; status?: number; message?: string } | null
  if (e?.code === 'email_exists' || /already been registered/i.test(e?.message ?? '')) return 'Não foi possível usar este e-mail.'
  if (e?.code === 'email_address_invalid' || e?.code === 'validation_failed') return 'E-mail inválido.'
  if (e?.status === 429 || e?.code === 'over_email_send_rate_limit' || /security purposes/i.test(e?.message ?? '')) {
    return 'Aguarde um pouco antes de pedir outro e-mail.'
  }
  return 'Não foi possível pedir a troca do e-mail. Tente de novo.'
}

/**
 * Pede (ou reenvia) a troca do e-mail de acesso pelo Auth do próprio usuário: o Supabase manda o link de
 * confirmação e o login continua com o e-mail atual até a confirmação.
 */
export function useTrocarEmail() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (email: string) => {
      const { data, error } = await supabase.auth.updateUser(
        { email: email.trim().toLowerCase() },
        { emailRedirectTo: `${window.location.origin}/configuracoes/perfil` },
      )
      if (error) throw error
      return data.user
    },
    onSuccess: (u) =>
      qc.setQueryData(CHAVE_USUARIO_AUTH, { email: u.email ?? '', novoEmail: u.new_email || null }),
    onError: (e) => toast.error(mensagemErroEmail(e)),
  })
}

/** Cancela a troca pendente (pela API: o Auth não tem rota para isso). */
export function useCancelarTrocaEmail() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api.delete('/api/eu/email-pendente'),
    onSuccess: () => qc.setQueryData<{ email: string; novoEmail: string | null }>(CHAVE_USUARIO_AUTH, (u) => (u ? { ...u, novoEmail: null } : u)),
    onSettled: () => void qc.invalidateQueries({ queryKey: CHAVE_USUARIO_AUTH }),
    onError: avisarErro,
  })
}
