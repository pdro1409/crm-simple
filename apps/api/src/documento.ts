/** Só os dígitos de um texto (CPF, CNPJ, CEP, telefone digitados com máscara). */
export function digitos(texto: string): string {
  return texto.replace(/\D/g, '');
}

function todosIguais(d: string): boolean {
  return /^(\d)\1+$/.test(d);
}

/** CPF com os dois dígitos verificadores certos (11 dígitos, sem todos iguais). */
export function cpfValido(cpf: string): boolean {
  if (!/^\d{11}$/.test(cpf) || todosIguais(cpf)) return false;
  const n = [...cpf].map(Number);
  for (const tamanho of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < tamanho; i++) soma += n[i]! * (tamanho + 1 - i);
    const resto = (soma * 10) % 11;
    if ((resto === 10 ? 0 : resto) !== n[tamanho]) return false;
  }
  return true;
}

/** CNPJ com os dois dígitos verificadores certos (14 dígitos, sem todos iguais). */
export function cnpjValido(cnpj: string): boolean {
  if (!/^\d{14}$/.test(cnpj) || todosIguais(cnpj)) return false;
  const n = [...cnpj].map(Number);
  for (const tamanho of [12, 13]) {
    let soma = 0;
    let peso = tamanho - 7;
    for (let i = 0; i < tamanho; i++) {
      soma += n[i]! * peso;
      peso = peso === 2 ? 9 : peso - 1;
    }
    const resto = soma % 11;
    if ((resto < 2 ? 0 : 11 - resto) !== n[tamanho]) return false;
  }
  return true;
}

/** CPF (11 dígitos) ou CNPJ (14 dígitos) válido, já só com dígitos. */
export function documentoValido(documento: string): boolean {
  return documento.length === 11 ? cpfValido(documento) : documento.length === 14 ? cnpjValido(documento) : false;
}

export function tipoDocumento(documento: string): 'CPF' | 'CNPJ' {
  return documento.length === 14 ? 'CNPJ' : 'CPF';
}

/**
 * Telefone extra digitado pelo atendente, só com dígitos. Número brasileiro com DDD e sem o 55
 * (10 ou 11 dígitos) ganha o 55, como o telefone do WhatsApp. Fora de 8 a 15 dígitos: null.
 */
export function normalizarTelefoneExtra(texto: string): string | null {
  let d = digitos(texto);
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  return d.length >= 8 && d.length <= 15 ? d : null;
}
