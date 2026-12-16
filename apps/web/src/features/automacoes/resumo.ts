import { ROTULO_TESTE, ROTULO_UNIDADE } from './catalogo'
import {
  ESPERA_MAX_MS,
  ESPERA_MIN_MS,
  MAX_OPCOES_MENU,
  MAX_TEXTO,
  MS_UNIDADE,
  opcoesDoMenu,
  type Config,
  type NoGrafo,
  type Unidade,
} from './tipos'

/** Nomes dos registros que os nós referenciam. `carregado = false` → não acusa referência quebrada. */
export type Referencias = {
  carregado: boolean
  etapas: ReadonlyMap<string, { nome: string; funilNome: string }>
  tags: ReadonlyMap<string, { nome: string }>
  membros: ReadonlyMap<string, { nome: string }>
  conexoes: ReadonlyMap<string, { nome: string }>
}

export const REFERENCIAS_VAZIAS: Referencias = {
  carregado: false,
  etapas: new Map(),
  tags: new Map(),
  membros: new Map(),
  conexoes: new Map(),
}

const texto = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined)

function nomeEtapa(id: string | undefined, refs: Referencias): string | null {
  if (!id) return null
  const e = refs.etapas.get(id)
  return e ? `${e.nome} · ${e.funilNome}` : null
}

/** Gatilho em texto curto, ex.: "Negócio entrou em Novo · Atendimento". */
export function textoGatilho(config: Config | null | undefined, refs: Referencias): string {
  const c = config ?? {}
  switch (c.tipo) {
    case 'lead_entrou_etapa': {
      const id = texto(c.etapaId)
      if (!id) return 'Negócio entrou na etapa · etapa não escolhida'
      const nome = nomeEtapa(id, refs)
      if (nome) return `Negócio entrou em ${nome}`
      return refs.carregado ? 'Negócio entrou em etapa excluída' : 'Negócio entrou na etapa'
    }
    case 'lead_novo': {
      const con = conexaoNome(c.conexaoId, refs)
      return con ? `Lead novo · ${con}` : 'Lead novo'
    }
    case 'mensagem_recebida': {
      const palavra = texto(c.palavraChave)
      const con = conexaoNome(c.conexaoId, refs)
      let t = 'Mensagem recebida'
      if (palavra) t += ` com “${palavra.trim()}”`
      if (con) t += ` · ${con}`
      return t
    }
    case 'tag_aplicada': {
      const id = texto(c.tagId)
      if (!id) return 'Tag aplicada · tag não escolhida'
      const tag = refs.tags.get(id)
      if (tag) return `Tag ${tag.nome} aplicada`
      return refs.carregado ? 'Tag excluída aplicada' : 'Tag aplicada'
    }
    case 'manual':
      return 'Disparo manual'
    default:
      return 'Gatilho não escolhido'
  }
}

function conexaoNome(id: unknown, refs: Referencias): string | null {
  const s = texto(id)
  if (!s) return null
  return refs.conexoes.get(s)?.nome ?? (refs.carregado ? 'conexão excluída' : null)
}

export function rotuloEspera(quantidade: unknown, unidade: unknown): string | null {
  const q = Number(quantidade)
  const u = unidade as Unidade
  if (!Number.isFinite(q) || q <= 0 || !ROTULO_UNIDADE[u]) return null
  return `${q} ${ROTULO_UNIDADE[u][q === 1 ? 0 : 1]}`
}

/** Erro da espera (1 min a 30 dias), ou null. */
export function erroEspera(config: Config): string | null {
  const q = Number(config.quantidade)
  const u = config.unidade as Unidade
  if (!Number.isInteger(q) || q <= 0 || !MS_UNIDADE[u]) return 'Informe um número inteiro maior que zero.'
  const ms = q * MS_UNIDADE[u]
  if (ms < ESPERA_MIN_MS || ms > ESPERA_MAX_MS) return 'Entre 1 minuto e 30 dias.'
  return null
}

function listaNomes(nomes: string[], max = 2): string {
  if (nomes.length <= max) return nomes.join(' e ')
  return `${nomes.slice(0, max).join(', ')} e mais ${nomes.length - max}`
}

/** Resumo de 1 a 2 linhas da config do nó, para o card do canvas. */
export function resumoNo(no: Pick<NoGrafo, 'tipo' | 'config'>, refs: Referencias): string {
  const c = no.config ?? {}
  switch (no.tipo) {
    case 'gatilho':
      return textoGatilho(c, refs)
    case 'enviar_mensagem': {
      const corpo = texto(c.texto)?.replace(/\s+/g, ' ').trim()
      const midia = c.midia as { nome?: string } | null | undefined
      if (c.tipo === 'imagem' || c.tipo === 'documento') {
        const rot = c.tipo === 'imagem' ? 'Imagem' : 'Documento'
        const faltando = texto(c.arquivoFaltando)
        const base = midia?.nome
          ? `${rot} · ${midia.nome}`
          : faltando
            ? `${rot} · arquivo faltando (${faltando})`
            : `${rot} · arquivo não escolhido`
        return corpo ? `${base} · ${corpo}` : base
      }
      return corpo ?? 'Mensagem sem texto'
    }
    case 'mover_etapa': {
      const id = texto(c.etapaId)
      if (!id) return 'Etapa não escolhida'
      return `Para ${nomeEtapa(id, refs) ?? 'etapa excluída'}`
    }
    case 'rodizio': {
      const ids = Array.isArray(c.usuarioIds) ? (c.usuarioIds as string[]) : []
      if (ids.length === 0) return 'Ninguém escolhido'
      const nomes = ids.map((id) => refs.membros.get(id)?.nome ?? 'pessoa removida')
      const base = `Entre ${listaNomes(nomes)}`
      return c.soSemResponsavel === false ? base : `${base} · só sem responsável`
    }
    case 'definir_responsavel': {
      const id = texto(c.usuarioId)
      if (!id) return 'Pessoa não escolhida'
      const base = `Para ${refs.membros.get(id)?.nome ?? 'pessoa removida'}`
      return c.soSemResponsavel ? `${base} · só sem responsável` : base
    }
    case 'aplicar_tag':
    case 'remover_tag': {
      const id = texto(c.tagId)
      if (!id) return 'Tag não escolhida'
      return `Tag ${refs.tags.get(id)?.nome ?? 'excluída'}`
    }
    case 'esperar_tempo': {
      const r = rotuloEspera(c.quantidade, c.unidade)
      return r ? `Por ${r}` : 'Tempo não definido'
    }
    case 'esperar_resposta': {
      const r = rotuloEspera(c.quantidade, c.unidade)
      return r ? `Até ${r} pela resposta` : 'Tempo não definido'
    }
    case 'esperar_horario_comercial':
      return 'Até abrir o horário comercial'
    case 'finalizar_atendimento':
      return 'Finaliza o atendimento da conversa'
    case 'menu': {
      const n = opcoesDoMenu(c).length
      const corpo = texto(c.texto)?.replace(/\s+/g, ' ').trim() ?? 'Menu sem texto'
      return `${corpo} · ${n} ${n === 1 ? 'opção' : 'opções'}`
    }
    case 'condicao': {
      const rot = ROTULO_TESTE[String(c.teste)]
      if (!rot) return 'Teste não escolhido'
      if (c.teste === 'tem_tag') {
        const id = texto(c.tagId)
        return id ? `${rot} ${refs.tags.get(id)?.nome ?? 'excluída'}?` : `${rot}: tag não escolhida`
      }
      if (c.teste === 'esta_na_etapa') {
        const id = texto(c.etapaId)
        return id ? `${rot} ${nomeEtapa(id, refs) ?? 'excluída'}?` : `${rot}: etapa não escolhida`
      }
      return `${rot}?`
    }
    default:
      return ''
  }
}

/**
 * Referência a etapa, tag, membro ou conexão que não existe mais (pelos dados carregados).
 * Mensagem curta para o card, ex.: "Etapa excluída: escolha outra".
 */
export function referenciaQuebrada(no: Pick<NoGrafo, 'tipo' | 'config'>, refs: Referencias): string | null {
  if (!refs.carregado) return null
  const c = no.config ?? {}
  const etapa = (v: unknown) => (texto(v) && !refs.etapas.has(v as string) ? 'Etapa excluída: escolha outra' : null)
  const tag = (v: unknown) => (texto(v) && !refs.tags.has(v as string) ? 'Tag excluída: escolha outra' : null)
  const membro = (v: unknown) => (texto(v) && !refs.membros.has(v as string) ? 'Pessoa removida: escolha outra' : null)
  const conexao = (v: unknown) => (texto(v) && !refs.conexoes.has(v as string) ? 'Conexão excluída: escolha outra' : null)
  switch (no.tipo) {
    case 'gatilho':
      return etapa(c.etapaId) ?? tag(c.tagId) ?? conexao(c.conexaoId)
    case 'mover_etapa':
      return etapa(c.etapaId)
    case 'condicao':
      return c.teste === 'tem_tag' ? tag(c.tagId) : c.teste === 'esta_na_etapa' ? etapa(c.etapaId) : null
    case 'aplicar_tag':
    case 'remover_tag':
      return tag(c.tagId)
    case 'definir_responsavel':
      return membro(c.usuarioId)
    case 'rodizio': {
      const ids = Array.isArray(c.usuarioIds) ? (c.usuarioIds as unknown[]) : []
      return ids.some((id) => membro(id)) ? 'Pessoa removida: escolha outra' : null
    }
    default:
      return null
  }
}

/** O que falta na config do nó para publicar, em texto curto (substitui as mensagens cruas da validação). */
export function pendenciasNo(no: Pick<NoGrafo, 'tipo' | 'config'>): string[] {
  const c = no.config ?? {}
  const falta = (v: unknown) => !texto(v)
  switch (no.tipo) {
    case 'gatilho':
      if (c.tipo === 'lead_entrou_etapa' && falta(c.etapaId)) return ['Escolha a etapa do gatilho']
      if (c.tipo === 'tag_aplicada' && falta(c.tagId)) return ['Escolha a tag do gatilho']
      if (!['lead_entrou_etapa', 'lead_novo', 'mensagem_recebida', 'tag_aplicada', 'manual'].includes(String(c.tipo)))
        return ['Escolha o gatilho']
      return []
    case 'enviar_mensagem': {
      const r: string[] = []
      if (c.tipo === 'texto' && falta(c.texto)) r.push('Escreva o texto da mensagem')
      if ((c.tipo === 'imagem' || c.tipo === 'documento') && !c.midia) {
        const faltando = texto(c.arquivoFaltando)
        r.push(faltando ? `Arquivo faltando (${faltando}): escolha de novo` : 'Escolha o arquivo da mensagem')
      }
      if (typeof c.texto === 'string' && c.texto.length > MAX_TEXTO) r.push('Texto longo demais')
      return r
    }
    case 'mover_etapa':
      return falta(c.etapaId) ? ['Escolha a etapa'] : []
    case 'rodizio':
      return Array.isArray(c.usuarioIds) && c.usuarioIds.length > 0 ? [] : ['Escolha ao menos 1 pessoa']
    case 'definir_responsavel':
      return falta(c.usuarioId) ? ['Escolha a pessoa'] : []
    case 'aplicar_tag':
    case 'remover_tag':
      return falta(c.tagId) ? ['Escolha a tag'] : []
    case 'esperar_tempo':
    case 'esperar_resposta': {
      const e = erroEspera(c)
      return e ? [e] : []
    }
    case 'menu': {
      const r: string[] = []
      const opcoes = opcoesDoMenu(c)
      if (falta(c.texto)) r.push('Escreva o texto do menu')
      if (typeof c.texto === 'string' && c.texto.length > MAX_TEXTO) r.push('Texto longo demais')
      if (opcoes.length === 0) r.push('Crie ao menos 1 opção')
      if (opcoes.length > MAX_OPCOES_MENU) r.push(`No máximo ${MAX_OPCOES_MENU} opções`)
      if (opcoes.some((o) => !o.texto.trim())) r.push('Escreva o texto de cada opção')
      const normais = opcoes.map((o) => normalizarComparacao(o.texto)).filter(Boolean)
      if (new Set(normais).size !== normais.length) r.push('Há opções repetidas')
      const e = erroEspera({ quantidade: c.quantidade ?? 1, unidade: c.unidade ?? 'dias' })
      if (e) r.push(e)
      return r
    }
    case 'condicao':
      if (c.teste === 'tem_tag' && falta(c.tagId)) return ['Escolha a tag da condição']
      if (c.teste === 'esta_na_etapa' && falta(c.etapaId)) return ['Escolha a etapa da condição']
      if (!['tem_tag', 'esta_na_etapa', 'tem_responsavel', 'horario_comercial'].includes(String(c.teste))) return ['Escolha o teste']
      return []
    default:
      return []
  }
}


/** Igual à API: sem maiúsculas, acentos e espaços (opções repetidas do menu). */
export function normalizarComparacao(t: string): string {
  return t.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').replace(/\s+/g, '')
}

/**
 * Pendências que o editor mostra já ao abrir: só nos passos que vieram incompletos de uma importação
 * (`importado` na config, que a publicação descarta). Nos outros, só depois de tentar publicar.
 */
export function pendenciasImportadas(no: Pick<NoGrafo, 'tipo' | 'config'>): string[] {
  return no.config?.importado === true ? pendenciasNo(no) : []
}

/** Mensagem da validação de forma (zod, "campo: …") que o editor troca por `pendenciasNo`. */
export function ehMensagemDeCampo(mensagem: string): boolean {
  return /^[A-Za-z][\w.]*: /.test(mensagem)
}
