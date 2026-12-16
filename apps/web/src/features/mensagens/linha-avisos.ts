import type { ReactNode } from 'react'
import { chaveDia, horaCurta } from '@/lib/formato'
import type { ItemLinha } from '../notas/linha-tempo'
import { primeiraDoGrupo, type PosicaoGrupo } from './agrupamento'

/**
 * Aviso do sistema no histórico ("Atendente Teste finalizou o atendimento #14803", "Espera encerrada"). Quem monta a
 * lista (eventos de `conversa_eventos`) já entrega o conteúdo pronto para o `AvisoSistema`.
 */
export type AvisoLinha = {
  id: string
  criado_em: string
  conteudo: ReactNode
  icone?: ReactNode
}

export type ItemAviso<A> = { tipo: 'aviso'; aviso: A; novoDia: boolean }

/** Linha do tempo do chat: mensagens, notas internas e avisos do sistema, em ordem. */
export type ItemLinhaComAvisos<M, N, A> = ItemLinha<M, N> | ItemAviso<A>

const instante = (iso: string) => {
  const t = Date.parse(iso)
  return Number.isNaN(t) ? 0 : t
}

const criadoEm = <M extends { criado_em: string }, N extends { criado_em: string }, A extends { criado_em: string }>(
  item: ItemLinhaComAvisos<M, N, A>,
) => (item.tipo === 'mensagem' ? item.mensagem.criado_em : item.tipo === 'nota' ? item.nota.criado_em : item.aviso.criado_em)

/** O aviso quebra o bloco do autor: a bolha antes dele fecha o grupo e a de depois abre outro (com cabeçalho). */
const fechar = (p: PosicaoGrupo): PosicaoGrupo => (p === 'primeira' ? 'unica' : p === 'meio' ? 'ultima' : p)
const abrir = (p: PosicaoGrupo): PosicaoGrupo => (p === 'meio' ? 'primeira' : p === 'ultima' ? 'unica' : p)

/**
 * Mescla os avisos do sistema na linha do tempo já montada (mensagens e notas, ver `montarLinhaDoTempo`), por
 * `criado_em`. Empate: o aviso vem depois (o evento costuma ser consequência da mensagem do mesmo instante).
 * Refaz o separador de dia e quebra o grupo de bolhas em volta de cada aviso. Com páginas antigas por carregar
 * (`desde`), avisos mais antigos que o primeiro item carregado ficam de fora até a página deles chegar.
 */
export function mesclarLinhaDoTempo<
  M extends { criado_em: string },
  N extends { criado_em: string },
  A extends { id: string; criado_em: string },
>(itens: readonly ItemLinha<M, N>[], avisos: readonly A[], opcoes: { desde?: string | null } = {}): ItemLinhaComAvisos<M, N, A>[] {
  const limite = opcoes.desde ? instante(opcoes.desde) : -Infinity
  const visiveis = avisos.filter((a) => instante(a.criado_em) >= limite).sort((a, b) => instante(a.criado_em) - instante(b.criado_em))
  if (visiveis.length === 0) return [...itens]

  const juntos: ItemLinhaComAvisos<M, N, A>[] = []
  let j = 0
  for (const item of itens) {
    const t = instante(criadoEm(item))
    while (j < visiveis.length && instante(visiveis[j]!.criado_em) < t) juntos.push({ tipo: 'aviso', aviso: visiveis[j++]!, novoDia: false })
    juntos.push({ ...item })
  }
  while (j < visiveis.length) juntos.push({ tipo: 'aviso', aviso: visiveis[j++]!, novoDia: false })

  let diaAnterior: string | null = null
  return juntos.map((item, i) => {
    const dia = chaveDia(criadoEm(item))
    const novoDia = dia !== diaAnterior
    diaAnterior = dia
    if (item.tipo !== 'mensagem') return { ...item, novoDia }
    let posicao = item.posicao
    if (juntos[i - 1]?.tipo === 'aviso') posicao = abrir(posicao)
    if (juntos[i + 1]?.tipo === 'aviso') posicao = fechar(posicao)
    return { ...item, novoDia, posicao }
  })
}

/**
 * Mensagens que levam o cabeçalho do grupo (foto, nome e hora): a primeira de cada grupo. A chamada perdida é uma
 * pílula central e não leva cabeçalho; ele passa para a próxima bolha do mesmo grupo.
 */
export function idsComCabecalho<M extends { id: string; tipo?: string }>(
  itens: readonly ({ tipo: 'mensagem'; mensagem: M; posicao: PosicaoGrupo } | { tipo: 'nota' | 'aviso' })[],
): Set<string> {
  const ids = new Set<string>()
  let pendente = false
  for (const item of itens) {
    if (item.tipo !== 'mensagem') {
      pendente = false
      continue
    }
    if (primeiraDoGrupo(item.posicao)) pendente = true
    if (pendente && item.mensagem.tipo !== 'chamada') {
      ids.add(item.mensagem.id)
      pendente = false
    }
  }
  return ids
}

const DIA_SEMANA = new Intl.DateTimeFormat('pt-BR', { weekday: 'long' })

/** "quarta-feira 15:00": dia da semana e hora do aviso do sistema. */
export function rotuloAviso(data: string | Date): string {
  const d = typeof data === 'string' ? new Date(data) : data
  if (Number.isNaN(d.getTime())) return ''
  return `${DIA_SEMANA.format(d)} ${horaCurta(d)}`
}
