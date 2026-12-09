import { describe, expect, it } from 'vitest'
import fonteApi from '../../../api/src/permissoes.ts?raw'
import { alternarChave, CHAVES, GRUPOS, pode, ROTULOS } from './permissoes'

const aspas = (trecho: string) => [...trecho.matchAll(/'([^']+)'/g)].map((m) => m[1])

/** Lê o catálogo da API direto do código-fonte (o web não importa o módulo da API). */
function catalogoDaApi() {
  const chaves = fonteApi.match(/export const CHAVES = \[([\s\S]*?)\] as const/)
  if (!chaves) throw new Error('CHAVES não encontrado em apps/api/src/permissoes.ts')
  const grupos = [...fonteApi.matchAll(/\{\s*nome:\s*'([^']+)',\s*ver:\s*(null|'[^']+'),\s*chaves:\s*\[([^\]]*)\]/g)].map((m) => ({
    nome: m[1],
    ver: m[2] === 'null' ? null : m[2].slice(1, -1),
    chaves: aspas(m[3]),
  }))
  return { chaves: aspas(chaves[1]), grupos }
}

describe('catálogo de permissões', () => {
  it('é igual ao da API (chaves, ordem e grupos)', () => {
    const api = catalogoDaApi()
    expect([...CHAVES]).toEqual(api.chaves)
    expect(GRUPOS.map((g) => ({ nome: g.nome, ver: g.ver, chaves: [...g.chaves] }))).toEqual(api.grupos)
  })

  it('toda chave tem rótulo e está em um grupo só', () => {
    for (const c of CHAVES) {
      expect(ROTULOS[c]).toBeTruthy()
      expect(GRUPOS.filter((g) => g.chaves.includes(c))).toHaveLength(1)
    }
  })
})

describe('pode', () => {
  it('acesso total libera tudo; senão, só as chaves do cargo', () => {
    const admin = { cargo: { acessoTotal: true }, permissoes: [] }
    const atendente = { cargo: { acessoTotal: false }, permissoes: ['mensagens.ver' as const] }
    expect(pode(admin, 'leads.excluir')).toBe(true)
    expect(pode(atendente, 'mensagens.ver')).toBe(true)
    expect(pode(atendente, 'leads.excluir')).toBe(false)
    expect(pode(null, 'mensagens.ver')).toBe(false)
  })
})

describe('alternarChave', () => {
  it('desligar o ver tira as ações do grupo', () => {
    expect(alternarChave(['mensagens.ver', 'mensagens.enviar', 'funil.ver'], 'mensagens.ver', false)).toEqual(['funil.ver'])
  })
  it('ação sem o ver não liga; com o ver, liga na ordem do catálogo', () => {
    expect(alternarChave([], 'leads.excluir', true)).toEqual([])
    expect(alternarChave(['leads.excluir', 'leads.ver'], 'leads.editar', true)).toEqual(['leads.ver', 'leads.editar', 'leads.excluir'])
  })
  it('Configurações não tem ver', () => {
    expect(alternarChave([], 'tags.gerenciar', true)).toEqual(['tags.gerenciar'])
  })
})
