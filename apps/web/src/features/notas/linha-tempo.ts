import { chaveDia } from '@/lib/formato'
import type { Mensagem } from '@/lib/tipos'
import { agruparMensagens, type PosicaoGrupo } from '../mensagens/agrupamento'
import type { NotaInterna } from './tipos'

type MensagemLinha = Pick<Mensagem, 'id' | 'direcao' | 'origem' | 'enviado_por' | 'assinatura' | 'criado_em'>
type NotaLinha = Pick<NotaInterna, 'id' | 'criado_em'>

export type ItemLinha<M, N> =
  | { tipo: 'mensagem'; mensagem: M; novoDia: boolean; posicao: PosicaoGrupo }
  | { tipo: 'nota'; nota: N; novoDia: boolean }

const instante = (iso: string) => {
  const t = Date.parse(iso)
  return Number.isNaN(t) ? 0 : t
}

/**
 * Intercala as notas internas com as mensagens por `criado_em` (empate: a mensagem vem antes). A nota é
 * centralizada e quebra o bloco do autor como o separador de não lidas: a bolha antes dela fecha o bloco (foto e
 * nome na meta) e a de depois abre outro (rabinho). O separador de dia vale para os dois tipos.
 * Com páginas antigas ainda por carregar (`desde`), notas mais antigas que a primeira mensagem carregada ficam de
 * fora até a página delas chegar (não aparecem soltas no topo).
 */
export function montarLinhaDoTempo<M extends MensagemLinha, N extends NotaLinha>(
  mensagens: readonly M[],
  notas: readonly N[],
  opcoes: { euId: string; idNaoLidas?: string | null; desde?: string | null },
): ItemLinha<M, N>[] {
  const limite = opcoes.desde ? instante(opcoes.desde) : -Infinity
  const visiveis = notas.filter((n) => instante(n.criado_em) >= limite).sort((a, b) => instante(a.criado_em) - instante(b.criado_em))

  type Bruto = { tipo: 'mensagem'; mensagem: M } | { tipo: 'nota'; nota: N }
  const brutos: Bruto[] = []
  let j = 0
  for (const m of mensagens) {
    while (j < visiveis.length && instante(visiveis[j]!.criado_em) < instante(m.criado_em)) brutos.push({ tipo: 'nota', nota: visiveis[j++]! })
    brutos.push({ tipo: 'mensagem', mensagem: m })
  }
  while (j < visiveis.length) brutos.push({ tipo: 'nota', nota: visiveis[j++]! })

  const quebras = new Set<string>()
  if (opcoes.idNaoLidas) quebras.add(opcoes.idNaoLidas)
  for (let i = 1; i < brutos.length; i++) {
    const item = brutos[i]!
    if (item.tipo === 'mensagem' && brutos[i - 1]!.tipo === 'nota') quebras.add(item.mensagem.id)
  }
  const grupos = agruparMensagens(mensagens, opcoes.euId, quebras)
  const posicaoPorId = new Map(mensagens.map((m, i) => [m.id, grupos[i]!.posicao]))

  let diaAnterior: string | null = null
  return brutos.map((b) => {
    const criado = b.tipo === 'mensagem' ? b.mensagem.criado_em : b.nota.criado_em
    const dia = chaveDia(criado)
    const novoDia = dia !== diaAnterior
    diaAnterior = dia
    return b.tipo === 'mensagem'
      ? { tipo: 'mensagem', mensagem: b.mensagem, novoDia, posicao: posicaoPorId.get(b.mensagem.id) ?? 'unica' }
      : { tipo: 'nota', nota: b.nota, novoDia }
  })
}
