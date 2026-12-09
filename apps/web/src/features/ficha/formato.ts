/** Máscaras de exibição da ficha. Os valores vêm do banco só com dígitos. */

/** "384.719.265-55" (CPF) ou "11.222.333/0001-81" (CNPJ). Outro tamanho volta como veio. */
export function formatarDocumento(digitos: string): string {
  const d = digitos.replace(/\D/g, '')
  if (d.length === 11) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
  if (d.length === 14) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
  return digitos
}

/** "CPF" ou "CNPJ" pela máscara (`***.***.***-55`; CNPJ tem a barra) ou pelos dígitos. */
export function tipoDocumento(valor: string | null | undefined): 'CPF' | 'CNPJ' {
  if (!valor) return 'CPF'
  return valor.includes('/') || valor.replace(/\D/g, '').length === 14 ? 'CNPJ' : 'CPF'
}

/** "01310-100". */
export function formatarCep(cep: string | null | undefined): string {
  const d = (cep ?? '').replace(/\D/g, '')
  return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : d
}

/** Máscara enquanto digita: "01310-1". */
export function mascararCepDigitando(texto: string): string {
  const d = texto.replace(/\D/g, '').slice(0, 8)
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d
}

export const UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
  'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const

export type Endereco = {
  cep: string | null
  logradouro: string | null
  numero: string | null
  complemento: string | null
  bairro: string | null
  cidade: string | null
  uf: string | null
}

/** Linhas do endereço para a ficha: "Av. Paulista, 1000 · Sala 3", "Bela Vista", "São Paulo/SP · 01310-100". */
export function linhasEndereco(e: Endereco): string[] {
  const rua = [e.logradouro, e.numero].filter(Boolean).join(', ')
  const linha1 = [rua, e.complemento].filter(Boolean).join(' · ')
  const cidade = [e.cidade, e.uf].filter(Boolean).join('/')
  const linha3 = [cidade, e.cep ? formatarCep(e.cep) : null].filter(Boolean).join(' · ')
  return [linha1, e.bairro ?? '', linha3].filter((l) => l.trim() !== '')
}

/** Máscara enquanto digita: CPF até 11 dígitos, CNPJ de 12 a 14. */
export function mascararDocumentoDigitando(texto: string): string {
  const d = texto.replace(/\D/g, '').slice(0, 14)
  if (d.length <= 11) {
    return [d.slice(0, 3), d.slice(3, 6), d.slice(6, 9)].filter(Boolean).join('.') + (d.length > 9 ? `-${d.slice(9)}` : '')
  }
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}${d.length > 12 ? `-${d.slice(12)}` : ''}`
}

function todosIguais(d: string): boolean {
  return /^(\d)\1+$/.test(d)
}

/** Dígitos verificadores do CPF (11) ou do CNPJ (14). A API confere de novo. */
export function documentoValido(digitos: string): boolean {
  const n = [...digitos].map(Number)
  if (digitos.length === 11 && !todosIguais(digitos)) {
    for (const t of [9, 10]) {
      let soma = 0
      for (let i = 0; i < t; i++) soma += n[i]! * (t + 1 - i)
      const resto = (soma * 10) % 11
      if ((resto === 10 ? 0 : resto) !== n[t]) return false
    }
    return true
  }
  if (digitos.length === 14 && !todosIguais(digitos)) {
    for (const t of [12, 13]) {
      let soma = 0
      let peso = t - 7
      for (let i = 0; i < t; i++) {
        soma += n[i]! * peso
        peso = peso === 2 ? 9 : peso - 1
      }
      const resto = soma % 11
      if ((resto < 2 ? 0 : 11 - resto) !== n[t]) return false
    }
    return true
  }
  return false
}

/** E-mail com cara de e-mail (a API valida de novo). */
export function emailValido(texto: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(texto.trim())
}
