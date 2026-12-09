import { normalizarTelefone } from '../telefone.js';

/** Telefone de um contato compartilhado: o texto do vCard e, quando dá, o número em dígitos (waid ou TEL). */
export interface TelefoneContato {
  /** Como veio no vCard (ex.: "+55 11 98765-4321"). */
  exibicao: string;
  /**
   * Só dígitos, normalizado como os leads: do `waid` ou de um TEL com DDI. Null se não dá para ter certeza do
   * número (TEL sem DDI): a tela mostra só `exibicao` e não oferece "Abrir conversa".
   */
  numero: string | null;
  /** O vCard trouxe `waid` (o número tem WhatsApp). */
  whatsapp: boolean;
}

export interface ContatoCompartilhado {
  nome: string;
  telefones: TelefoneContato[];
}

export const MAX_TELEFONES_CONTATO = 5;
const MAX_NOME = 120;

/** Junta as linhas dobradas do vCard (RFC 6350: continuação começa com espaço ou tab). */
function linhas(vcard: string): string[] {
  return vcard.replace(/\r\n|\r/g, '\n').replace(/\n[ \t]/g, '').split('\n');
}

/** Desfaz o escape de texto do vCard (\, \; \n). */
function desescapar(v: string): string {
  return v.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();
}

/**
 * Número de um TEL sem `waid`, só quando vem com DDI: começa com `+`, ou são 12 ou 13 dígitos começando com 55 (Brasil).
 * Sem DDI ("(11) 98765-4321", "98765-4321") não dá para saber o país: null (a tela mostra só o texto do vCard).
 */
function numeroComDdi(exibicao: string): string | null {
  const digitos = exibicao.replace(/\D/g, '');
  if (exibicao.trimStart().startsWith('+')) return normalizarTelefone(digitos);
  if (/^55\d{10,11}$/.test(digitos)) return normalizarTelefone(digitos);
  return null;
}

/**
 * Parser mínimo de vCard (o WhatsApp manda 3.0): nome (FN, senão N) e telefones (TEL, com `waid`).
 * Ex.: `item1.TEL;waid=5511987654321:+55 11 98765-4321`. Linhas desconhecidas são ignoradas.
 */
export function lerVcard(vcard: string | null | undefined, nomeReserva: string | null = null): ContatoCompartilhado | null {
  let fn: string | null = null;
  let n: string | null = null;
  const telefones: TelefoneContato[] = [];
  for (const linha of linhas(vcard ?? '')) {
    const sep = linha.indexOf(':');
    if (sep < 0) continue;
    const cabeca = linha.slice(0, sep);
    const valor = linha.slice(sep + 1);
    const [nomeCampo = '', ...params] = cabeca.split(';');
    const campo = nomeCampo.split('.').pop()!.toUpperCase();
    if (campo === 'FN') fn = desescapar(valor) || fn;
    else if (campo === 'N' && !n) {
      const partes = valor.split(';').map(desescapar);
      n = [partes[3], partes[1], partes[2], partes[0], partes[4]].filter(Boolean).join(' ') || null;
    } else if (campo === 'TEL' && telefones.length < MAX_TELEFONES_CONTATO) {
      const waid = params.map((p) => p.split('=')).find(([k]) => k?.toLowerCase() === 'waid')?.[1] ?? null;
      const exibicao = desescapar(valor).slice(0, 40);
      const numero = normalizarTelefone(waid) ?? numeroComDdi(exibicao);
      if (!exibicao && !numero) continue;
      telefones.push({ exibicao: exibicao || numero!, numero, whatsapp: Boolean(waid) });
    }
  }
  const nome = (fn ?? n ?? nomeReserva ?? '').trim().slice(0, MAX_NOME);
  if (!nome && telefones.length === 0) return null;
  return { nome: nome || telefones[0]!.exibicao, telefones };
}
