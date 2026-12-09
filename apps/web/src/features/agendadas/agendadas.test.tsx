import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/lib/api'
import type { MensagemAgendada } from '@/lib/tipos'
import {
  agendadaVisivel,
  atalhosAgendamento,
  deCampoLocal,
  mensagemErroAgendar,
  paraCampoLocal,
  resumoAgendadas,
  rotuloQuando,
  validarHorario,
} from './horario'
import { aplicarAgendada, corpoAgendada } from './hooks'

const h = vi.hoisted(() => ({
  post: vi.fn(),
  patch: vi.fn(),
  del: vi.fn(),
  linhas: [] as unknown[],
  realtime: null as null | ((p: unknown) => void),
  acessoTotal: false,
  permissoes: ['mensagens.ver', 'mensagens.enviar'] as string[],
}))
vi.mock('@/lib/supabase', () => {
  const cadeia = {
    select: () => cadeia,
    eq: () => cadeia,
    in: () => cadeia,
    order: () => cadeia,
    abortSignal: async () => ({ data: h.linhas, error: null }),
  }
  return { supabase: { from: () => cadeia } }
})
vi.mock('@/lib/realtime', () => ({
  useRealtime: (_t: string, f: (p: unknown) => void) => {
    h.realtime = f
  },
}))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>()
  return { ...real, api: { ...real.api, post: h.post, patch: h.patch, delete: h.del } }
})
vi.mock('../auth/sessao', () => ({
  useEuObrigatorio: () => ({
    usuarioId: 'u1',
    contaId: 'ct',
    nome: 'Pedro',
    cargo: { id: 'cg', nome: h.acessoTotal ? 'Administrador' : 'Atendente', acessoTotal: h.acessoTotal },
    permissoes: h.permissoes,
  }),
  pode: (eu: { cargo: { acessoTotal: boolean }; permissoes: readonly string[] }, chave: string) =>
    eu.cargo.acessoTotal || eu.permissoes.includes(chave),
  useEu: () => ({ data: { usuarioId: 'u1' } }),
}))
vi.mock('../config/hooks', () => ({ useMapaMembros: () => new Map() }))
vi.mock('../perfil/hooks', () => ({ useAssinar: () => ({ ligado: true, nome: 'Pedro', alternar: () => {} }) }))
// O seletor de emoji busca dados na rede.
vi.mock('../emoji/SeletorEmoji', () => ({ SeletorEmoji: () => null }))

import { DialogoAgendar } from './DialogoAgendar'
import { FaixaAgendadas } from './FaixaAgendadas'
import { toast } from 'sonner'

// Radix Checkbox mede o tamanho com ResizeObserver (o jsdom não tem).
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

// Terça, 8 de dezembro de 2026, 14:20:30.
const AGORA = new Date(2026, 11, 8, 14, 20, 30)

describe('horário do agendamento', () => {
  it('atalhos: daqui a 1 hora (minuto cheio), amanhã às 9h e a próxima segunda às 9h', () => {
    const [hora, amanha, segunda] = atalhosAgendamento(AGORA)
    expect(hora!.rotulo).toBe('Daqui a 1 hora')
    expect(hora!.quando).toEqual(new Date(2026, 11, 8, 15, 21))
    expect(amanha!.quando).toEqual(new Date(2026, 11, 9, 9, 0))
    expect(segunda!.quando).toEqual(new Date(2026, 11, 14, 9, 0))
    // Numa segunda, "Segunda às 9h" é a da semana seguinte.
    expect(atalhosAgendamento(new Date(2026, 11, 14, 8, 0))[2]!.quando).toEqual(new Date(2026, 11, 21, 9, 0))
  })

  it('valida: vazio, passado, até 1 ano', () => {
    expect(validarHorario(null, AGORA)).toBe('Escolha a data e a hora.')
    expect(validarHorario(new Date(2026, 11, 8, 14, 0), AGORA)).toBe('Escolha um horário no futuro.')
    expect(validarHorario(new Date(2028, 0, 1), AGORA)).toBe('Dá para agendar até 1 ano à frente.')
    expect(validarHorario(new Date(2026, 11, 9, 9, 0), AGORA)).toBeNull()
  })

  it('campo datetime-local ida e volta', () => {
    const d = new Date(2026, 11, 9, 9, 5)
    expect(paraCampoLocal(d)).toBe('2026-12-09T09:05')
    expect(deCampoLocal('2026-12-09T09:05')).toEqual(d)
    expect(deCampoLocal('lixo')).toBeNull()
  })

  it('rótulo curto do horário', () => {
    expect(rotuloQuando(new Date(2026, 11, 8, 18, 0), AGORA)).toBe('hoje 18:00')
    expect(rotuloQuando(new Date(2026, 11, 9, 9, 0), AGORA)).toBe('amanhã 09:00')
    expect(rotuloQuando(new Date(2026, 11, 11, 9, 0), AGORA)).toBe('sex 09:00')
    expect(rotuloQuando(new Date(2027, 0, 20, 9, 0), AGORA)).toBe('20/01/27 09:00')
  })

  it('erros 422/409 em português', () => {
    expect(mensagemErroAgendar(new ApiError(422, 'horario_no_passado', 'x'))).toBe('Escolha um horário no futuro.')
    expect(mensagemErroAgendar(new ApiError(422, 'horario_distante', 'x'))).toBe('Dá para agendar até 1 ano à frente.')
    expect(mensagemErroAgendar(new ApiError(409, 'agendada_nao_pendente', 'x'))).toBe('Este agendamento já foi enviado ou cancelado.')
  })
})

const ag = (extra: Partial<MensagemAgendada>): MensagemAgendada => ({
  id: 'a1',
  conta_id: 'ct',
  conversa_id: 'cv1',
  usuario_id: 'u1',
  tipo: 'texto',
  texto: 'Lembrete da visita',
  midia_path: null,
  midia_mime: null,
  midia_nome: null,
  assinar: true,
  agendada_para: new Date(2026, 11, 9, 9, 0).toISOString(),
  status: 'pendente',
  mensagem_id: null,
  erro: null,
  tentado_em: null,
  criado_em: AGORA.toISOString(),
  atualizado_em: AGORA.toISOString(),
  ...extra,
})

describe('lista e faixa', () => {
  it('resumo com contagem e próxima; falhas à parte', () => {
    const lista = [ag({}), ag({ id: 'a2', agendada_para: new Date(2026, 11, 8, 18, 0).toISOString() })]
    expect(resumoAgendadas(lista, AGORA)).toBe('2 mensagens agendadas · próxima hoje 18:00')
    expect(resumoAgendadas([ag({})], AGORA)).toBe('1 mensagem agendada · próxima amanhã 09:00')
    expect(resumoAgendadas([ag({ status: 'falhou' })], AGORA)).toBe('1 falhou')
    expect(resumoAgendadas([], AGORA)).toBeNull()
  })

  it('cancelada e enviada saem do cache; falha antiga some da faixa', () => {
    expect(aplicarAgendada([ag({})], ag({ status: 'cancelada' }))).toEqual([])
    expect(aplicarAgendada([ag({})], ag({ status: 'enviada' }))).toEqual([])
    expect(aplicarAgendada([], ag({ id: 'a3' }))).toHaveLength(1)
    expect(agendadaVisivel(ag({ status: 'falhou', tentado_em: new Date(2026, 11, 6).toISOString() }), AGORA)).toBe(false)
    expect(agendadaVisivel(ag({ status: 'falhou', tentado_em: new Date(2026, 11, 8, 13).toISOString() }), AGORA)).toBe(true)
  })

  it('corpo: JSON para texto; multipart para mídia', () => {
    const quando = new Date(2026, 11, 9, 9, 0)
    expect(corpoAgendada({ texto: 'Oi', quando, assinar: true })).toEqual({
      texto: 'Oi',
      agendadaPara: quando.toISOString(),
      assinar: true,
    })
    const arquivo = new File(['x'], 'a.pdf', { type: 'application/pdf' })
    const form = corpoAgendada({ texto: 'veja', quando, assinar: false, anexo: { arquivo, tipo: 'documento' } }) as FormData
    expect(form.get('tipo')).toBe('documento')
    expect(form.get('legenda')).toBe('veja')
    expect(form.get('assinar')).toBe('false')
    expect(form.get('agendadaPara')).toBe(quando.toISOString())
  })
})

describe('DialogoAgendar', () => {
  function abrir(aoConfirmar = vi.fn().mockResolvedValue(undefined), extra: Partial<Parameters<typeof DialogoAgendar>[0]> = {}) {
    const aoMudar = vi.fn()
    render(
      <DialogoAgendar
        aberto
        aoMudar={aoMudar}
        modo="criar"
        inicial={{ texto: 'Bom dia!', assinar: true }}
        nomeAssinatura="Pedro"
        aoConfirmar={aoConfirmar}
        agora={() => AGORA}
        {...extra}
      />,
    )
    return { aoConfirmar, aoMudar }
  }

  it('atalho preenche o campo e cria com texto, hora e assinatura', async () => {
    const { aoConfirmar, aoMudar } = abrir()
    expect(screen.getByTestId('previa-agendada')).toHaveTextContent('Pedro:')
    await userEvent.click(screen.getByRole('button', { name: 'Amanhã às 9h' }))
    expect(screen.getByLabelText('Data e hora')).toHaveValue('2026-12-09T09:00')
    await userEvent.click(screen.getByRole('button', { name: 'Agendar' }))
    expect(aoConfirmar).toHaveBeenCalledWith({ texto: 'Bom dia!', quando: new Date(2026, 11, 9, 9, 0), assinar: true })
    await waitFor(() => expect(aoMudar).toHaveBeenCalledWith(false))
  })

  it('hora no passado não envia', async () => {
    const { aoConfirmar } = abrir()
    await userEvent.type(screen.getByLabelText('Data e hora'), '2026-12-08T10:00')
    await userEvent.click(screen.getByRole('button', { name: 'Agendar' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Escolha um horário no futuro.')
    expect(aoConfirmar).not.toHaveBeenCalled()
  })

  it('erro 422 da API aparece em português e o dialog fica aberto', async () => {
    const { aoMudar } = abrir(vi.fn().mockRejectedValue(new ApiError(422, 'horario_distante', 'x')))
    await userEvent.click(screen.getByRole('button', { name: 'Daqui a 1 hora' }))
    await userEvent.click(screen.getByRole('button', { name: 'Agendar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Dá para agendar até 1 ano à frente.')
    expect(aoMudar).not.toHaveBeenCalledWith(false)
  })

  it('desligar a assinatura tira o nome da prévia e do envio', async () => {
    const { aoConfirmar } = abrir()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Assinar como Pedro' }))
    expect(screen.getByTestId('previa-agendada')).not.toHaveTextContent('Pedro:')
    await userEvent.click(screen.getByRole('button', { name: 'Segunda às 9h' }))
    await userEvent.click(screen.getByRole('button', { name: 'Agendar' }))
    expect(aoConfirmar).toHaveBeenCalledWith(expect.objectContaining({ assinar: false }))
  })
})

function comQuery(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
}

describe('FaixaAgendadas', () => {
  beforeEach(() => {
    h.post.mockReset()
    h.patch.mockReset()
    h.del.mockReset()
    h.acessoTotal = false
    h.permissoes = ['mensagens.ver', 'mensagens.enviar']
    vi.mocked(toast.error).mockClear()
    vi.mocked(toast.success).mockClear()
    h.linhas = [ag({}), ag({ id: 'a2', texto: 'Segunda', agendada_para: new Date(2026, 11, 8, 18, 0).toISOString() })]
  })

  it('mostra a contagem, abre a lista e se atualiza pelo Realtime', async () => {
    render(comQuery(<FaixaAgendadas conversaId="cv1" agora={() => AGORA} />))
    const faixa = await screen.findByRole('button', { name: /2 mensagens agendadas · próxima hoje 18:00/ })
    await userEvent.click(faixa)
    expect(faixa).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    act(() => h.realtime!({ eventType: 'UPDATE', new: ag({ id: 'a2', status: 'cancelada' }) }))
    await waitFor(() => expect(screen.getByRole('button', { name: /1 mensagem agendada · próxima amanhã 09:00/ })).toBeInTheDocument())
  })

  it('editar troca texto e hora', async () => {
    h.linhas = [ag({})]
    h.patch.mockResolvedValue(ag({ texto: 'Lembrete novo', agendada_para: new Date(2026, 11, 14, 9, 0).toISOString() }))
    render(comQuery(<FaixaAgendadas conversaId="cv1" agora={() => AGORA} />))
    await userEvent.click(await screen.findByRole('button', { name: /1 mensagem agendada/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Editar agendamento' }))
    const dialog = await screen.findByRole('dialog', { name: 'Editar agendamento' })
    const texto = within(dialog).getByLabelText('Mensagem')
    await userEvent.clear(texto)
    await userEvent.type(texto, 'Lembrete novo')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Segunda às 9h' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }))
    await waitFor(() =>
      expect(h.patch).toHaveBeenCalledWith('/api/agendadas/a1', {
        texto: 'Lembrete novo',
        agendadaPara: new Date(2026, 11, 14, 9, 0).toISOString(),
        assinar: true,
      }),
    )
  })

  it('cancelar pede confirmação e some da faixa', async () => {
    h.linhas = [ag({})]
    h.del.mockResolvedValue(ag({ status: 'cancelada' }))
    render(comQuery(<FaixaAgendadas conversaId="cv1" agora={() => AGORA} />))
    await userEvent.click(await screen.findByRole('button', { name: /1 mensagem agendada/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar agendamento' }))
    const confirmar = await screen.findByRole('alertdialog')
    await userEvent.click(within(confirmar).getByRole('button', { name: 'Cancelar agendamento' }))
    expect(h.del).toHaveBeenCalledWith('/api/agendadas/a1')
    await waitFor(() => expect(screen.queryByRole('button', { name: /mensagem agendada/ })).not.toBeInTheDocument())
  })

  it('enviar agora e falha com motivo', async () => {
    h.linhas = [ag({}), ag({ id: 'a9', status: 'falhou', erro: 'Número desconectado', mensagem_id: 'm9', tentado_em: AGORA.toISOString() })]
    h.post.mockResolvedValue({ agendada: ag({ status: 'enviada' }) })
    render(comQuery(<FaixaAgendadas conversaId="cv1" agora={() => AGORA} />))
    await userEvent.click(await screen.findByRole('button', { name: /1 mensagem agendada · próxima amanhã 09:00 · 1 falhou/ }))
    expect(screen.getByText('Número desconectado')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Enviar agora' }))
    expect(h.post).toHaveBeenCalledWith('/api/agendadas/a1/enviar-agora')
    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect(h.post).toHaveBeenLastCalledWith('/api/mensagens/m9/reenviar')
  })

  it('enviar agora que falhou mostra o erro (a API responde 200 com status falhou)', async () => {
    h.linhas = [ag({})]
    h.post.mockResolvedValue({ agendada: ag({ status: 'falhou', erro: 'O número estava desconectado.' }), mensagem: null })
    render(comQuery(<FaixaAgendadas conversaId="cv1" agora={() => AGORA} />))
    await userEvent.click(await screen.findByRole('button', { name: /1 mensagem agendada/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Enviar agora' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('O número estava desconectado.'))
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('cargo sem mensagens.enviar vê a própria agendada, mas sem editar, cancelar nem enviar agora', async () => {
    h.permissoes = ['mensagens.ver']
    h.linhas = [ag({})]
    render(comQuery(<FaixaAgendadas conversaId="cv1" agora={() => AGORA} />))
    await userEvent.click(await screen.findByRole('button', { name: /1 mensagem agendada/ }))
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Editar agendamento' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancelar agendamento' })).not.toBeInTheDocument()
  })

  it('admin cancela e envia agora a agendada de outro, mas não edita', async () => {
    h.acessoTotal = true
    h.permissoes = []
    h.linhas = [ag({ usuario_id: 'outro' })]
    render(comQuery(<FaixaAgendadas conversaId="cv1" agora={() => AGORA} />))
    await userEvent.click(await screen.findByRole('button', { name: /1 mensagem agendada/ }))
    expect(screen.getByRole('button', { name: 'Cancelar agendamento' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enviar agora' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Editar agendamento' })).not.toBeInTheDocument()
  })
})
