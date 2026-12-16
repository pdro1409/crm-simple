import type { LeadEventoTipo, LeadMovimento, MensagemTipo } from './tipos'

/** Telefone salvo só com dígitos. BR (55 + DDD) vira "(11) 98765-4321". */
export function formatarTelefone(telefone: string | null | undefined): string {
  if (!telefone) return ''
  const d = telefone.replace(/\D/g, '')
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) {
    const ddd = d.slice(2, 4)
    const numero = d.slice(4)
    const meio = numero.length === 9 ? 5 : 4
    return `(${ddd}) ${numero.slice(0, meio)}-${numero.slice(meio)}`
  }
  return d ? `+${d}` : ''
}

export function nomeOuTelefone(nome: string | null | undefined, telefone: string): string {
  const limpo = nome?.trim()
  return limpo ? limpo : formatarTelefone(telefone)
}

export function iniciais(texto: string | null | undefined): string {
  const limpo = (texto ?? '').trim()
  if (!limpo) return '?'
  if (/^[+(\d]/.test(limpo)) return '#'
  // Por grafema: só palavras que começam com letra ou número contam; emoji e símbolos são ignorados.
  const partes = limpo
    .normalize('NFC')
    .split(/\s+/)
    .map(primeiraLetra)
    .filter((l): l is string => Boolean(l))
  if (partes.length === 0) {
    // Sem letra: um sinal como "—" (avatar "Sem responsável") fica; emoji vira "?".
    const g = grafemas(limpo)[0] ?? ''
    return g && !/\p{Extended_Pictographic}/u.test(g) ? g : '?'
  }
  const primeira = partes[0]!
  const ultima = partes.length > 1 ? partes[partes.length - 1]! : ''
  return (primeira + ultima).toLocaleUpperCase('pt-BR')
}

/** Primeira letra (ou dígito) de uma palavra, com o acento junto; `null` se a palavra não tem nenhuma. */
function primeiraLetra(palavra: string): string | null {
  for (const g of grafemas(palavra)) {
    if (/^[\p{L}\p{N}]/u.test(g)) return g
  }
  return null
}

const segmentador =
  typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('pt-BR', { granularity: 'grapheme' }) : null

function grafemas(texto: string): string[] {
  return segmentador ? Array.from(segmentador.segment(texto), (s) => s.segment) : Array.from(texto)
}

/** Prévia curta, igual à função SQL `previa_mensagem`. */
export function previaMensagem(tipo: MensagemTipo, texto: string | null | undefined): string {
  const t = (texto ?? '').trim()
  switch (tipo) {
    case 'texto':
      return t.slice(0, 140)
    case 'imagem':
      return t ? `📷 ${t.slice(0, 120)}` : '📷 Imagem'
    case 'audio':
      return '🎤 Áudio'
    case 'video':
      return t ? `🎬 ${t.slice(0, 120)}` : '🎬 Vídeo'
    case 'documento':
      return t ? `📄 ${t.slice(0, 120)}` : '📄 Documento'
    default:
      return t ? t.slice(0, 140) : 'Mensagem não suportada'
  }
}

function inicioDoDia(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

function diasEntre(data: Date, agora: Date): number {
  return Math.round((inicioDoDia(agora) - inicioDoDia(data)) / 86_400_000)
}

const dois = (n: number) => String(n).padStart(2, '0')
const DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
const MESES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
]

export function horaCurta(data: string | Date): string {
  const d = typeof data === 'string' ? new Date(data) : data
  return `${dois(d.getHours())}:${dois(d.getMinutes())}`
}

/**
 * Tempo curto para listas: "agora", "5 min", "14:32" (hoje), "ontem",
 * dia da semana (até 6 dias), "12/11" (mesmo ano) ou "12/11/25".
 */
export function tempoRelativo(data: string | Date | null | undefined, agora: Date = new Date()): string {
  if (!data) return ''
  const d = typeof data === 'string' ? new Date(data) : data
  if (Number.isNaN(d.getTime())) return ''
  const segundos = Math.floor((agora.getTime() - d.getTime()) / 1000)
  if (segundos < 60) return 'agora'
  if (segundos < 3600) return `${Math.floor(segundos / 60)} min`
  const dias = diasEntre(d, agora)
  if (dias <= 0) return horaCurta(d)
  if (dias === 1) return 'ontem'
  if (dias < 7) return DIAS_SEMANA[d.getDay()] ?? ''
  if (d.getFullYear() === agora.getFullYear()) return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}`
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${String(d.getFullYear()).slice(2)}`
}

/** Rótulo do separador de dia no chat. */
export function rotuloDia(data: string | Date, agora: Date = new Date()): string {
  const d = typeof data === 'string' ? new Date(data) : data
  const dias = diasEntre(d, agora)
  if (dias === 0) return 'Hoje'
  if (dias === 1) return 'Ontem'
  const base = `${d.getDate()} de ${MESES[d.getMonth()]}`
  return d.getFullYear() === agora.getFullYear() ? base : `${base} de ${d.getFullYear()}`
}

export function chaveDia(data: string | Date): string {
  const d = typeof data === 'string' ? new Date(data) : data
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

/** "08/12/2026". */
export function dataCompleta(data: string | Date): string {
  const d = typeof data === 'string' ? new Date(data) : data
  if (Number.isNaN(d.getTime())) return ''
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()}`
}

export function dataHora(data: string | Date): string {
  const d = typeof data === 'string' ? new Date(data) : data
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()} ${horaCurta(d)}`
}

export const CAMPO_EVENTO: Record<string, string> = {
  nome: 'o nome',
  email: 'o e-mail',
  aniversario: 'o aniversário',
  cpf: 'o CPF',
  cnpj: 'o CNPJ',
  empresa: 'a empresa',
  endereco: 'o endereço',
}

const ACAO_EVENTO: Partial<Record<LeadEventoTipo, string>> = {
  telefone_adicionado: 'adicionou um telefone',
  telefone_alterado: 'alterou um telefone',
  telefone_removido: 'removeu um telefone',
  anotacao_adicionada: 'adicionou uma anotação',
  anotacao_editada: 'editou uma anotação',
  anotacao_apagada: 'apagou uma anotação',
}

/**
 * Texto de um item do histórico do lead: movimento no funil ("Movido para Ganho por Maria") ou
 * evento da ficha ("Maria alterou o e-mail", "Maria revelou o CPF", "Maria buscou pelo CPF"). Nunca mostra valores.
 */
export function descreverMovimento(
  mov: Pick<LeadMovimento, 'motivo' | 'para_etapa_nome' | 'usuario_id'> &
    Partial<Pick<LeadMovimento, 'tipo' | 'campo'>>,
  nomeUsuario?: string | null,
): string {
  const tipo = mov.tipo ?? 'movimento'
  if (tipo !== 'movimento') {
    const quem = nomeUsuario || 'Alguém'
    const campo = CAMPO_EVENTO[mov.campo ?? ''] ?? 'um dado'
    if (tipo === 'dado_alterado') return `${quem} alterou ${campo}`
    if (tipo === 'documento_revelado') return `${quem} revelou ${campo}`
    if (tipo === 'documento_buscado') return `${quem} buscou pelo ${mov.campo === 'cnpj' ? 'CNPJ' : 'CPF'}`
    return `${quem} ${ACAO_EVENTO[tipo] ?? 'alterou a ficha'}`
  }
  switch (mov.motivo) {
    case 'entrada':
      return `Entrou em ${mov.para_etapa_nome}`
    case 'reentrada_automatica':
      return `Voltou para ${mov.para_etapa_nome} (mensagem nova)`
    default:
      return nomeUsuario
        ? `Movido para ${mov.para_etapa_nome} por ${nomeUsuario}`
        : `Movido para ${mov.para_etapa_nome}`
  }
}

export function duracao(segundos: number): string {
  const s = Math.max(0, Math.floor(segundos))
  return `${Math.floor(s / 60)}:${dois(s % 60)}`
}

export function tamanhoArquivo(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** Rótulo curto do tipo do arquivo, pela extensão do nome ou pelo mime. */
export function rotuloArquivo(nome: string | null, mime: string | null): string {
  const ext = nome?.includes('.') ? nome.split('.').pop() : null
  if (ext && ext.length <= 5) return ext.toUpperCase()
  if (mime?.includes('pdf')) return 'PDF'
  return 'ARQUIVO'
}

const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

/**
 * Último contato em formato curto, para cards: "agora", "12m", "3h" (menos de 24 h),
 * "ontem", "5d" (até 6 dias), "8 dez" (mesmo ano) ou "8 dez 25".
 */
export function tempoCurto(data: string | Date | null | undefined, agora: Date = new Date()): string {
  if (!data) return ''
  const d = typeof data === 'string' ? new Date(data) : data
  if (Number.isNaN(d.getTime())) return ''
  const segundos = Math.floor((agora.getTime() - d.getTime()) / 1000)
  if (segundos < 60) return 'agora'
  if (segundos < 3600) return `${Math.floor(segundos / 60)}m`
  if (segundos < 86_400) return `${Math.floor(segundos / 3600)}h`
  const dias = diasEntre(d, agora)
  if (dias <= 1) return 'ontem'
  if (dias < 7) return `${dias}d`
  const base = `${d.getDate()} ${MESES_CURTOS[d.getMonth()]}`
  return d.getFullYear() === agora.getFullYear() ? base : `${base} ${String(d.getFullYear()).slice(2)}`
}
