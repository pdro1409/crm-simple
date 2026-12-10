import { describe, expect, it } from 'vitest'
import type { Mensagem } from '@/lib/tipos'
import {
  achatarMensagens,
  aplicarDelete,
  aplicarInsert,
  aplicarRespostaEnvio,
  aplicarUpdate,
  ehLinhaMensagem,
  filtroCursor,
  inserirNoTopo,
  type CacheMensagens,
  type MensagemVista,
} from './reconciliar-mensagens'

let seq = 0
function msg(over: Partial<MensagemVista> = {}): MensagemVista {
  seq += 1
  return {
    id: `m${seq}`,
    conta_id: 'ct',
    conversa_id: 'cv',
    direcao: 'saida',
    origem: 'crm',
    tipo: 'texto',
    texto: 'oi',
    midia_path: null,
    midia_mime: null,
    midia_nome: null,
    status: 'pendente',
    externo_id: null,
    enviado_por: 'u1',
    erro: null,
    assinatura: null,
    responde_a_id: null,
    citacao_externo_id: null,
    citacao_previa: null,
    dados: null,
    apagada_em: null,
    editada_em: null,
    texto_anterior: null,
    transcricao: null,
    transcricao_status: null,
    criado_em: `2026-12-08T10:00:${String(seq).padStart(2, '0')}+00:00`,
    tentado_em: `2026-12-08T10:00:${String(seq).padStart(2, '0')}+00:00`,
    ...over,
  }
}

const cache = (...itens: MensagemVista[]): CacheMensagens => ({
  pages: [{ itens, proximo: null }],
  pageParams: [null],
})

const ids = (d: CacheMensagens | undefined) => achatarMensagens(d?.pages).map((m) => m.id)
const pega = (d: CacheMensagens | undefined, id: string) => achatarMensagens(d?.pages).find((m) => m.id === id)

describe('reconciliação otimista', () => {
  it('INSERT casa com a bolha temporária', () => {
    const antiga = msg({ direcao: 'entrada', origem: 'lead', status: 'recebida' })
    const temp = msg({ id: 'tmp-1', local: {} })
    const d = cache(temp, antiga)
    const real = msg({ id: 'r1', texto: 'oi' })
    const r = aplicarInsert(d, real)
    expect(ids(r)).toEqual([antiga.id, 'r1'])
    expect(pega(r, 'r1')?.local).toBeUndefined()
  })

  it('INSERT não casa com bolha que já falhou nem com texto diferente', () => {
    const falhou = msg({ id: 'tmp-1', status: 'falhou', local: { erro: 'x' } })
    const r = aplicarInsert(cache(falhou), msg({ id: 'r1', texto: 'outro' }))
    expect(ids(r)).toEqual(['tmp-1', 'r1'])
    const r2 = aplicarInsert(cache(falhou), msg({ id: 'r2', texto: 'oi' }))
    expect(ids(r2)).toEqual(['tmp-1', 'r2'])
  })

  it('duas bolhas iguais: o INSERT casa com a mais antiga', () => {
    const t1 = msg({ id: 'tmp-1', local: {} })
    const t2 = msg({ id: 'tmp-2', local: {} })
    const r = aplicarInsert(cache(t2, t1), msg({ id: 'r1' }))
    expect(ids(r)).toEqual(['r1', 'tmp-2'])
  })

  it('INSERT do eco "pelo celular" seguido do DELETE dele (confirmar_envio)', () => {
    const temp = msg({ id: 'tmp-1', local: {} })
    let d = aplicarInsert(cache(temp), msg({ id: 'eco', origem: 'celular', status: 'enviada' }))
    // O eco não casa com a bolha do CRM: aparece separado até ser apagado.
    expect(ids(d)).toEqual(['tmp-1', 'eco'])
    d = aplicarRespostaEnvio(d, 'tmp-1', msg({ id: 'r1', status: 'enviada', externo_id: 'ext' }))
    d = aplicarDelete(d, 'eco')
    expect(ids(d)).toEqual(['r1'])
    expect(pega(d, 'r1')?.status).toBe('enviada')
  })

  it('resposta da API antes do Realtime: troca a bolha pela linha e o INSERT depois não duplica', () => {
    const temp = msg({ id: 'tmp-1', tipo: 'imagem', texto: null, midia_nome: 'foto.png', local: {} })
    const linha = msg({
      id: 'r1',
      tipo: 'imagem',
      texto: null,
      midia_nome: 'foto.png',
      midia_path: 'ct/cv/r1.png',
      status: 'enviada',
    })
    let d = aplicarRespostaEnvio(cache(temp), 'tmp-1', linha)
    expect(ids(d)).toEqual(['r1'])
    expect(pega(d, 'r1')).toMatchObject({ status: 'enviada', midia_path: 'ct/cv/r1.png', local: undefined })
    // INSERT atrasado (ainda `pendente`) não regride o status nem duplica.
    d = aplicarInsert(d, { ...linha, status: 'pendente' })
    expect(ids(d)).toEqual(['r1'])
    expect(pega(d, 'r1')?.status).toBe('enviada')
  })

  it('resposta da API depois do Realtime: a linha já está no cache, a bolha some e a resposta é fundida', () => {
    const temp = msg({ id: 'tmp-1', local: {} })
    let d = aplicarInsert(cache(temp), msg({ id: 'r1', status: 'pendente' }))
    expect(ids(d)).toEqual(['r1'])
    d = aplicarRespostaEnvio(d, 'tmp-1', msg({ id: 'r1', status: 'falhou', erro: 'Número inválido' }))
    expect(ids(d)).toEqual(['r1'])
    expect(pega(d, 'r1')).toMatchObject({ status: 'falhou', erro: 'Número inválido' })
  })

  it('resposta da API quando o INSERT casou com outra bolha igual: não duplica', () => {
    const t1 = msg({ id: 'tmp-1', local: {} })
    const t2 = msg({ id: 'tmp-2', local: {} })
    // O INSERT da segunda mensagem chega primeiro e casa com a bolha mais antiga.
    let d = aplicarInsert(cache(t2, t1), msg({ id: 'r2' }))
    d = aplicarRespostaEnvio(d, 'tmp-2', msg({ id: 'r2', status: 'enviada' }))
    d = aplicarRespostaEnvio(d, 'tmp-1', msg({ id: 'r1', status: 'enviada' }))
    d = aplicarInsert(d, msg({ id: 'r1' }))
    expect(ids(d).sort()).toEqual(['r1', 'r2'])
  })

  it('status de saída não regride, mas falhou → pendente (reenvio) passa', () => {
    let d = cache(msg({ id: 'r1', status: 'entregue' }))
    d = aplicarUpdate(d, msg({ id: 'r1', status: 'enviada' }))!
    expect(pega(d, 'r1')?.status).toBe('entregue')
    d = aplicarUpdate(d, msg({ id: 'r1', status: 'lida' }))!
    expect(pega(d, 'r1')?.status).toBe('lida')
    d = cache(msg({ id: 'r2', status: 'falhou' }))
    d = aplicarUpdate(d, msg({ id: 'r2', status: 'pendente' }))!
    expect(pega(d, 'r2')?.status).toBe('pendente')
  })

  it('DELETE de id desconhecido não muda nada', () => {
    const d = cache(msg({ id: 'r1' }))
    expect(aplicarDelete(d, 'outro')).toBe(d)
    expect(aplicarDelete(d, undefined)).toBe(d)
    expect(aplicarDelete(undefined, 'r1')).toBeUndefined()
  })

  it('UPDATE de id desconhecido é ignorado', () => {
    const d = cache(msg({ id: 'r1' }))
    expect(aplicarUpdate(d, msg({ id: 'x' }))).toBe(d)
  })

  it('INSERT duplicado não duplica a bolha', () => {
    const recebida = msg({ id: 'r1', direcao: 'entrada', origem: 'lead', status: 'recebida' })
    let d = aplicarInsert(cache(), recebida)
    d = aplicarInsert(d, recebida)
    expect(ids(d)).toEqual(['r1'])
  })

  it('sem cache carregado não cria nada', () => {
    expect(aplicarInsert(undefined, msg())).toBeUndefined()
    expect(inserirNoTopo(undefined, msg())).toBeUndefined()
  })

  it('achatar põe em ordem cronológica e tira ids repetidos entre páginas', () => {
    const a = msg({ id: 'a' })
    const b = msg({ id: 'b' })
    const c = msg({ id: 'c' })
    const d: CacheMensagens = {
      pages: [
        { itens: [c, b], proximo: { criado_em: b.criado_em, id: 'b' } },
        { itens: [b, a], proximo: null },
      ],
      pageParams: [null, { criado_em: b.criado_em, id: 'b' }],
    }
    expect(ids(d)).toEqual(['a', 'b', 'c'])
  })
})

describe('filtroCursor', () => {
  it('cursor composto por criado_em e id', () => {
    expect(filtroCursor({ criado_em: '2026-12-08T10:00:00.5+00:00', id: 'abc' })).toBe(
      'criado_em.lt."2026-12-08T10:00:00.5+00:00",and(criado_em.eq."2026-12-08T10:00:00.5+00:00",id.lt.abc)',
    )
  })
})

describe('ehLinhaMensagem', () => {
  it('reconhece a linha devolvida pela API', () => {
    expect(ehLinhaMensagem(msg() as Mensagem)).toBe(true)
    expect(ehLinhaMensagem({ id: 'x' })).toBe(false)
    expect(ehLinhaMensagem(null)).toBe(false)
  })
})

describe('reconciliação da figurinha otimista', () => {
  const figurinha = (over: Partial<MensagemVista> = {}) => msg({ tipo: 'figurinha', texto: null, midia_mime: 'image/webp', ...over })

  it('texto null: o INSERT da figurinha casa com a bolha temporária', () => {
    const temp = figurinha({ id: 'tmp-1', local: { urlLocal: 'blob:fig-1' } })
    const r = aplicarInsert(cache(temp), figurinha({ id: 'r1', midia_path: 'ct/cv/f.webp', status: 'enviada' }))
    expect(ids(r)).toEqual(['r1'])
    expect(pega(r, 'r1')).toMatchObject({ texto: null, midia_path: 'ct/cv/f.webp', local: undefined })
  })

  it('duas figurinhas seguidas: cada INSERT casa com a mais antiga ainda temporária, sem duplicar', () => {
    const t1 = figurinha({ id: 'tmp-1', local: { urlLocal: 'blob:fig-1' } })
    const t2 = figurinha({ id: 'tmp-2', local: { urlLocal: 'blob:fig-2' } })
    let d = aplicarInsert(cache(t2, t1), figurinha({ id: 'r1' }))
    expect(ids(d)).toEqual(['r1', 'tmp-2'])
    d = aplicarInsert(d, figurinha({ id: 'r2' }))
    expect(ids(d)).toEqual(['r1', 'r2'])
    // A resposta da API depois dos INSERTs só atualiza as linhas.
    d = aplicarRespostaEnvio(d, 'tmp-1', figurinha({ id: 'r1', status: 'enviada' }))
    d = aplicarRespostaEnvio(d, 'tmp-2', figurinha({ id: 'r2', status: 'enviada' }))
    expect(ids(d)).toEqual(['r1', 'r2'])
  })

  it('bolha que falhou mantém a urlLocal: o INSERT de outra figurinha não a troca', () => {
    const falhou = figurinha({ id: 'tmp-1', status: 'falhou', local: { urlLocal: 'blob:fig-1', erro: 'sem rede' } })
    const r = aplicarInsert(cache(falhou), figurinha({ id: 'r1' }))
    expect(ids(r)).toEqual(['tmp-1', 'r1'])
    expect(pega(r, 'tmp-1')?.local).toMatchObject({ urlLocal: 'blob:fig-1', erro: 'sem rede' })
  })
})
