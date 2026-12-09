import type { Json } from '@/lib/tipos-db'

/**
 * Leitura tipada de `mensagens.dados` (conteúdo estruturado dos tipos novos, gravado pela API a partir do webhook).
 * Tudo defensivo: dados malformados viram null e a bolha cai no aviso genérico.
 */

type Obj = Record<string, unknown>
const obj = (v: Json | unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {})
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export type DadosLocalizacao = {
  latitude: number
  longitude: number
  nome: string | null
  endereco: string | null
  aoVivo: boolean
  legenda: string | null
}

export function lerLocalizacao(dados: Json | null | undefined): DadosLocalizacao | null {
  const d = obj(dados)
  const latitude = num(d.latitude)
  const longitude = num(d.longitude)
  if (latitude === null || longitude === null) return null
  return { latitude, longitude, nome: str(d.nome), endereco: str(d.endereco), aoVivo: d.ao_vivo === true, legenda: str(d.legenda) }
}

/** Link do Google Maps para a coordenada (sem chave de API e sem imagem de mapa externa). */
export function linkMapa(l: Pick<DadosLocalizacao, 'latitude' | 'longitude'>): string {
  return `https://www.google.com/maps?q=${l.latitude},${l.longitude}`
}

export type TelefoneContato = { exibicao: string; numero: string | null; whatsapp: boolean }
export type ContatoCompartilhado = { nome: string; telefones: TelefoneContato[] }

export function lerContatos(dados: Json | null | undefined): ContatoCompartilhado[] {
  const lista = obj(dados).contatos
  if (!Array.isArray(lista)) return []
  return lista.flatMap((c) => {
    const o = obj(c)
    const nome = str(o.nome)
    if (!nome) return []
    const telefones = (Array.isArray(o.telefones) ? o.telefones : []).flatMap((t) => {
      const x = obj(t)
      const numero = str(x.numero)
      const exibicao = str(x.exibicao) ?? numero
      return exibicao ? [{ exibicao, numero: numero && /^\d{8,15}$/.test(numero) ? numero : null, whatsapp: x.whatsapp === true }] : []
    })
    return [{ nome, telefones }]
  })
}

export type DadosEnquete = { pergunta: string; opcoes: string[]; multipla: boolean }

export function lerEnquete(dados: Json | null | undefined, texto: string | null): DadosEnquete | null {
  const d = obj(dados)
  const pergunta = str(d.pergunta) ?? str(texto)
  if (!pergunta) return null
  const opcoes = (Array.isArray(d.opcoes) ? d.opcoes : []).filter((o): o is string => typeof o === 'string' && o.trim() !== '')
  return { pergunta, opcoes, multipla: d.multipla !== false }
}

export type MidiaVisualizacaoUnica = 'imagem' | 'video' | 'audio'

export function midiaVisualizacaoUnica(dados: Json | null | undefined): MidiaVisualizacaoUnica {
  const m = obj(dados).midia
  return m === 'video' || m === 'audio' ? m : 'imagem'
}

export const ROTULO_VISUALIZACAO_UNICA: Record<MidiaVisualizacaoUnica, string> = {
  imagem: '📷 Foto de visualização única',
  video: '🎥 Vídeo de visualização única',
  audio: '🎤 Áudio de visualização única',
}

export function chamadaDeVideo(dados: Json | null | undefined): boolean {
  return obj(dados).video === true
}

/** Hash do conteúdo da figurinha (recentes sem repetição; favorita = {conta}/figurinhas/{hash}.webp). */
export function hashFigurinha(dados: Json | null | undefined): string | null {
  const h = str(obj(dados).hash)
  return h && /^[0-9a-f]{64}$/.test(h) ? h : null
}
