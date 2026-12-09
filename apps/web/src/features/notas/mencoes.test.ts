import { describe, expect, it } from 'vitest'
import {
  filtrarMencionaveis,
  idsMencionados,
  inserirMencao,
  mencaoEmDigitacao,
  partesDaNota,
  rotuloSino,
  type Mencionavel,
} from './mencoes'
import { montarLinhaDoTempo } from './linha-tempo'

const pessoas: Mencionavel[] = [
  { usuario_id: 'u2', nome: 'Bruna Lima', foto_path: null },
  { usuario_id: 'u3', nome: 'Ângela Prado', foto_path: null },
  { usuario_id: 'u4', nome: 'Carlos Dias', foto_path: null },
]

describe('mencaoEmDigitacao', () => {
  it('"@" no começo ou depois de espaço/quebra; a busca é o que vem até o cursor', () => {
    expect(mencaoEmDigitacao('@br', 3)).toEqual({ inicio: 0, busca: 'br' })
    expect(mencaoEmDigitacao('oi @', 4)).toEqual({ inicio: 3, busca: '' })
    expect(mencaoEmDigitacao('oi\n@an', 6)).toEqual({ inicio: 3, busca: 'an' })
    expect(mencaoEmDigitacao('oi @Ana P', 9)).toEqual({ inicio: 3, busca: 'Ana P' })
  })
  it('e-mail, sem "@" ou com quebra depois do "@" não abre', () => {
    expect(mencaoEmDigitacao('ana@x', 5)).toBeNull()
    expect(mencaoEmDigitacao('oi', 2)).toBeNull()
    expect(mencaoEmDigitacao('@an\nx', 5)).toBeNull()
  })
})

describe('filtrarMencionaveis', () => {
  it('sem acento nem caixa, por qualquer trecho, em ordem alfabética', () => {
    expect(filtrarMencionaveis(pessoas, 'ange').map((p) => p.nome)).toEqual(['Ângela Prado'])
    expect(filtrarMencionaveis(pessoas, 'DIAS').map((p) => p.nome)).toEqual(['Carlos Dias'])
    expect(filtrarMencionaveis(pessoas, '').map((p) => p.nome)).toEqual(['Ângela Prado', 'Bruna Lima', 'Carlos Dias'])
  })
})

describe('inserirMencao e idsMencionados', () => {
  it('troca "@busca" por "@Nome " e põe o cursor depois', () => {
    expect(inserirMencao('oi @br tudo', 3, 6, 'Bruna Lima')).toEqual({ texto: 'oi @Bruna Lima  tudo', cursor: 15 })
  })
  it('só os ids cujo "@Nome" ainda está no texto, sem casar dentro de outra palavra', () => {
    const escolhidas = [
      { id: 'u2', nome: 'Bruna Lima' },
      { id: 'u4', nome: 'Carlos Dias' },
      { id: 'u5', nome: 'Ana' },
    ]
    expect(idsMencionados('@Bruna Lima veja. @Anabela', escolhidas)).toEqual(['u2'])
    expect(idsMencionados('@Carlos Dias, e @Ana!', escolhidas)).toEqual(['u4', 'u5'])
  })
})

describe('partesDaNota', () => {
  it('destaca cada "@Nome" mencionado; o nome mais longo ganha', () => {
    expect(partesDaNota('Oi @Ana Paula e @Ana', ['Ana', 'Ana Paula'])).toEqual([
      { texto: 'Oi ', mencao: false },
      { texto: '@Ana Paula', mencao: true },
      { texto: ' e ', mencao: false },
      { texto: '@Ana', mencao: true },
    ])
    expect(partesDaNota('sem menção', ['Ana'])).toEqual([{ texto: 'sem menção', mencao: false }])
  })
})

describe('rotuloSino', () => {
  it('com e sem não lidas', () => {
    expect(rotuloSino(0)).toBe('Menções')
    expect(rotuloSino(1)).toBe('Menções, 1 não lida')
    expect(rotuloSino(3)).toBe('Menções, 3 não lidas')
  })
})

describe('montarLinhaDoTempo', () => {
  const m = (id: string, criado_em: string, extra: object = {}) => ({
    id,
    direcao: 'saida' as const,
    origem: 'crm' as const,
    enviado_por: 'u2',
    assinatura: null,
    criado_em,
    ...extra,
  })
  const n = (id: string, criado_em: string) => ({ id, criado_em })

  it('intercala por horário (empate: mensagem antes) e a nota quebra o bloco do autor', () => {
    const linha = montarLinhaDoTempo(
      [m('m1', '2026-12-08T10:00:00Z'), m('m2', '2026-12-08T10:05:00Z'), m('m3', '2026-12-08T10:10:00Z')],
      [n('n1', '2026-12-08T10:02:00Z'), n('n2', '2026-12-08T10:10:00Z')],
      { euId: 'u1' },
    )
    expect(linha.map((i) => (i.tipo === 'nota' ? i.nota.id : i.mensagem.id))).toEqual(['m1', 'n1', 'm2', 'm3', 'n2'])
    const posicao = (id: string) => linha.find((i) => i.tipo === 'mensagem' && i.mensagem.id === id)
    // m1 fecha o bloco antes da nota; m2 abre outro (com m3 junto).
    expect(posicao('m1')).toMatchObject({ posicao: 'unica' })
    expect(posicao('m2')).toMatchObject({ posicao: 'primeira' })
    expect(posicao('m3')).toMatchObject({ posicao: 'ultima' })
  })

  it('separador de dia vale para a nota', () => {
    const linha = montarLinhaDoTempo([m('m1', '2026-12-07T12:00:00')], [n('n1', '2026-12-08T12:00:00')], { euId: 'u1' })
    expect(linha.map((i) => i.novoDia)).toEqual([true, true])
  })

  it('com páginas antigas por carregar, notas anteriores à primeira mensagem carregada ficam de fora', () => {
    const linha = montarLinhaDoTempo(
      [m('m1', '2026-12-08T10:00:00Z')],
      [n('velha', '2026-12-08T09:00:00Z'), n('nova', '2026-12-08T11:00:00Z')],
      { euId: 'u1', desde: '2026-12-08T10:00:00Z' },
    )
    expect(linha.map((i) => (i.tipo === 'nota' ? i.nota.id : i.mensagem.id))).toEqual(['m1', 'nova'])
  })
})
