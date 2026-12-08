/**
 * Normaliza um JID do WhatsApp ou um número para só dígitos.
 * Celular BR sem o nono dígito (55 + DDD + 8 dígitos começando em 6-9) ganha o 9.
 * Retorna null se sobrar menos de 8 ou mais de 15 dígitos.
 */
export function normalizarTelefone(jidOuNumero: string | null | undefined): string | null {
  if (!jidOuNumero) return null;
  const base = jidOuNumero.split('@')[0]!.split(':')[0]!;
  let digitos = base.replace(/\D/g, '');
  if (digitos.length < 8 || digitos.length > 15) return null;
  if (/^55[1-9][0-9][6-9][0-9]{7}$/.test(digitos)) {
    digitos = `${digitos.slice(0, 4)}9${digitos.slice(4)}`;
  }
  return digitos;
}
