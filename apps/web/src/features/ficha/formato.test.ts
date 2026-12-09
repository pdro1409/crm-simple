import { describe, expect, it } from 'vitest'
import { consultarCep } from './cep'
import {
  documentoValido,
  formatarCep,
  formatarDocumento,
  linhasEndereco,
  mascararCepDigitando,
  mascararDocumentoDigitando,
  tipoDocumento,
} from './formato'

describe('máscaras da ficha', () => {
  it('CPF, CNPJ e CEP', () => {
    expect(formatarDocumento('38471926555')).toBe('384.719.265-55')
    expect(formatarDocumento('11222333000181')).toBe('11.222.333/0001-81')
    expect(formatarCep('01310100')).toBe('01310-100')
    expect(mascararCepDigitando('013101')).toBe('01310-1')
    expect(mascararDocumentoDigitando('3847192')).toBe('384.719.2')
    expect(mascararDocumentoDigitando('38471926555')).toBe('384.719.265-55')
    expect(mascararDocumentoDigitando('112223330001')).toBe('11.222.333/0001')
    expect(tipoDocumento('***.***.***-55')).toBe('CPF')
    expect(tipoDocumento('**.***.***/****-81')).toBe('CNPJ')
  })

  it('dígito verificador', () => {
    expect(documentoValido('38471926555')).toBe(true)
    expect(documentoValido('38471926554')).toBe(false)
    expect(documentoValido('11222333000181')).toBe(true)
    expect(documentoValido('11111111111')).toBe(false)
  })

  it('linhas do endereço', () => {
    expect(
      linhasEndereco({
        cep: '01310100',
        logradouro: 'Avenida Paulista',
        numero: '1000',
        complemento: 'Sala 3',
        bairro: 'Bela Vista',
        cidade: 'São Paulo',
        uf: 'SP',
      }),
    ).toEqual(['Avenida Paulista, 1000 · Sala 3', 'Bela Vista', 'São Paulo/SP · 01310-100'])
    expect(linhasEndereco({ cep: null, logradouro: null, numero: null, complemento: null, bairro: null, cidade: 'Recife', uf: 'PE' })).toEqual([
      'Recife/PE',
    ])
  })
})

describe('consultarCep (ViaCEP)', () => {
  const resposta = (corpo: unknown, status = 200) => async () => new Response(JSON.stringify(corpo), { status })

  it('sucesso: devolve rua, bairro, cidade e UF', async () => {
    const urls: string[] = []
    const fetchFalso = (async (url: string) => {
      urls.push(url)
      return resposta({ logradouro: 'Avenida Paulista', bairro: 'Bela Vista', localidade: 'São Paulo', uf: 'SP' })()
    }) as unknown as typeof fetch
    expect(await consultarCep('01310-100', { fetch: fetchFalso })).toEqual({
      tipo: 'ok',
      logradouro: 'Avenida Paulista',
      bairro: 'Bela Vista',
      cidade: 'São Paulo',
      uf: 'SP',
    })
    expect(urls).toEqual(['https://viacep.com.br/ws/01310100/json/'])
  })

  it('erro: true vira nao_encontrado', async () => {
    expect(await consultarCep('99999999', { fetch: resposta({ erro: true }) as unknown as typeof fetch })).toEqual({
      tipo: 'nao_encontrado',
    })
    expect(await consultarCep('99999999', { fetch: resposta({ erro: 'true' }) as unknown as typeof fetch })).toEqual({
      tipo: 'nao_encontrado',
    })
  })

  it('falha de rede ou HTTP vira falha', async () => {
    const quebrado = (async () => {
      throw new TypeError('Failed to fetch')
    }) as unknown as typeof fetch
    expect(await consultarCep('01310100', { fetch: quebrado })).toEqual({ tipo: 'falha' })
    expect(await consultarCep('01310100', { fetch: resposta({}, 500) as unknown as typeof fetch })).toEqual({ tipo: 'falha' })
  })
})
