import { describe, expect, it } from 'vitest'
import type { Etapa } from '@/lib/tipos'
import { abaElegivel, etapaDoTipo, idAba, idColuna, idZona, primeiraEtapa, resolverDestino, zonaHabilitada } from './destinos'
import type { FunilComEtapas } from './hooks-funis'

const etapa = (id: string, funil: string, posicao: number, tipo: Etapa['tipo'] = 'normal'): Etapa =>
  ({ id, nome: `Etapa ${id} com nome comprido de propósito`, posicao, tipo, funil_id: funil, conta_id: 'ct', criado_em: '' }) as Etapa

const funil = (id: string, etapas: Etapa[]): FunilComEtapas =>
  ({ id, nome: `Funil ${id}`, conta_id: 'ct', criado_em: '', etapas }) as FunilComEtapas

// Fora de ordem de propósito: a escolha usa `posicao`, não a ordem do array.
const vendas = funil('vendas', [
  etapa('v-perdido-2', 'vendas', 6, 'perdido'),
  etapa('v-novo', 'vendas', 1),
  etapa('v-ganho-1', 'vendas', 4, 'ganho'),
  etapa('v-proposta', 'vendas', 2),
  etapa('v-perdido-1', 'vendas', 5, 'perdido'),
  etapa('v-ganho-0', 'vendas', 3, 'ganho'),
])
const posVenda = funil('pos', [etapa('p-2', 'pos', 2), etapa('p-1', 'pos', 1)])
const semGanho = funil('sg', [etapa('sg-1', 'sg', 1)])
const vazio = funil('vazio', [])
const funis = [vendas, posVenda, semGanho, vazio]

const card = { etapa_id: 'v-proposta', funil_id: 'vendas' }

describe('zonas Ganho/Perdido', () => {
  it('escolhe a primeira etapa do tipo pela posição', () => {
    expect(etapaDoTipo(vendas, 'ganho')?.id).toBe('v-ganho-0')
    expect(etapaDoTipo(vendas, 'perdido')?.id).toBe('v-perdido-1')
  })

  it('funil sem etapa do tipo: zona desabilitada e soltar não faz nada', () => {
    expect(etapaDoTipo(semGanho, 'ganho')).toBeNull()
    expect(zonaHabilitada(null, card)).toBe(false)
    expect(resolverDestino(idZona('ganho'), { etapa_id: 'sg-1', funil_id: 'sg' }, funis, semGanho)).toBeNull()
  })

  it('card já na etapa de ganho: zona desabilitada', () => {
    const ganho = etapaDoTipo(vendas, 'ganho')
    expect(zonaHabilitada(ganho, { etapa_id: 'v-ganho-0' })).toBe(false)
    expect(zonaHabilitada(ganho, card)).toBe(true)
    expect(resolverDestino(idZona('ganho'), { etapa_id: 'v-ganho-0', funil_id: 'vendas' }, funis, vendas)).toBeNull()
  })

  it('soltar na zona leva para a etapa escolhida do funil atual', () => {
    const d = resolverDestino(idZona('perdido'), card, funis, vendas)
    expect(d).toMatchObject({ tipo: 'perdido', funil: { id: 'vendas' }, etapa: { id: 'v-perdido-1' } })
  })
})

describe('aba de funil como alvo', () => {
  it('só abas de outro funil com etapas são elegíveis', () => {
    expect(abaElegivel(vendas, card)).toBe(false)
    expect(abaElegivel(posVenda, card)).toBe(true)
    expect(abaElegivel(vazio, card)).toBe(false)
  })

  it('soltar na aba move para a primeira etapa daquele funil', () => {
    expect(primeiraEtapa(posVenda)?.id).toBe('p-1')
    const d = resolverDestino(idAba('pos'), card, funis, vendas)
    expect(d).toMatchObject({ tipo: 'aba', funil: { id: 'pos' }, etapa: { id: 'p-1' } })
  })

  it('aba do próprio funil, funil vazio ou desconhecido: nada', () => {
    expect(resolverDestino(idAba('vendas'), card, funis, vendas)).toBeNull()
    expect(resolverDestino(idAba('vazio'), card, funis, vendas)).toBeNull()
    expect(resolverDestino(idAba('nao-existe'), card, funis, vendas)).toBeNull()
  })
})

describe('coluna', () => {
  it('outra coluna do funil atual', () => {
    expect(resolverDestino(idColuna('v-novo'), card, funis, vendas)).toMatchObject({ tipo: 'coluna', etapa: { id: 'v-novo' } })
  })

  it('mesma coluna, coluna de outro funil ou alvo vazio: nada', () => {
    expect(resolverDestino(idColuna('v-proposta'), card, funis, vendas)).toBeNull()
    expect(resolverDestino(idColuna('p-1'), card, funis, vendas)).toBeNull()
    expect(resolverDestino(null, card, funis, vendas)).toBeNull()
    expect(resolverDestino('qualquer-coisa', card, funis, vendas)).toBeNull()
  })
})
