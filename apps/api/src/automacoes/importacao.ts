import { ESQUEMAS_NO, type Grafo, type No, type OpcoesSaida, type REENTRADAS, type TipoNo } from './grafo.js';

/**
 * Importação e exportação de automações: formato intermediário ("pacote") comum ao arquivo do Atendy
 * (formato-atendy.ts) e ao do DataCrazy (formato-datacrazy.ts).
 *
 * O grafo do pacote não leva ids de etapa, tag, membro nem conexão: cada referência fica em `refs`, apontando o
 * nó e o campo da config, e uma `chave` que junta as referências iguais (mesmo funil + etapa, mesma tag...).
 * A tela de correspondência escolhe, para cada chave, um registro da conta, "criar" (etapa e tag) ou nada.
 */

export type TipoRef = 'etapa' | 'tag' | 'membro' | 'conexao';
export type Reentrada = (typeof REENTRADAS)[number];

/** Campos da config que apontam para registros da conta, por tipo de nó. `lista` = array de ids. */
export const CAMPOS_REF: Readonly<Record<TipoNo, readonly { campo: string; tipo: TipoRef; lista?: true }[]>> = {
  gatilho: [
    { campo: 'etapaId', tipo: 'etapa' },
    { campo: 'tagId', tipo: 'tag' },
    { campo: 'conexaoId', tipo: 'conexao' },
  ],
  enviar_mensagem: [],
  mover_etapa: [{ campo: 'etapaId', tipo: 'etapa' }],
  rodizio: [{ campo: 'usuarioIds', tipo: 'membro', lista: true }],
  definir_responsavel: [{ campo: 'usuarioId', tipo: 'membro' }],
  finalizar_atendimento: [],
  aplicar_tag: [{ campo: 'tagId', tipo: 'tag' }],
  remover_tag: [{ campo: 'tagId', tipo: 'tag' }],
  esperar_tempo: [],
  esperar_resposta: [],
  esperar_horario_comercial: [],
  condicao: [
    { campo: 'etapaId', tipo: 'etapa' },
    { campo: 'tagId', tipo: 'tag' },
  ],
  menu: [],
};

/** Referência de um nó (ou das condições de saída, `no: null`) a um registro, pela chave. */
export interface RefPacote {
  no: string | null;
  campo: string;
  chave: string;
}

export interface AutomacaoPacote {
  nome: string;
  grupo: string | null;
  reentrada: Reentrada;
  /** Condições de saída sem `tagId` (que vai em `refs`, com `no: null`). */
  saida: OpcoesSaida;
  grafo: Grafo;
  refs: RefPacote[];
}

/** Registro citado no arquivo (uma linha da tela de correspondência). */
export interface ItemRef {
  chave: string;
  tipo: TipoRef;
  nome: string;
  /** Só etapa: nome do funil. */
  funil?: string;
  /** Quantas vezes aparece nas automações do arquivo. */
  usos: number;
}

export interface Pacote {
  formato: 'atendy' | 'datacrazy';
  automacoes: AutomacaoPacote[];
  referencias: ItemRef[];
  /** O que não tem equivalente no Atendy e ficou de fora (ex.: "Criar lead (6×)"). */
  avisos: string[];
}

/** Erro de leitura do arquivo (vira 422 com a mensagem para a pessoa). */
export class ErroArquivo extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ErroArquivo';
  }
}

export const MAX_AUTOMACOES_ARQUIVO = 50;
export const MAX_BYTES_ARQUIVO = 900 * 1024;
/** Registros distintos citados no arquivo (etapas, tags, atendentes, conexões). */
export const MAX_REFERENCIAS = 300;
/** Tags, funis, etapas e grupos criados por uma importação, somados. */
export const MAX_CRIADOS = 100;

/** Nome comparável: sem maiúsculas, acentos e espaços repetidos. */
export function normalizarNome(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ').trim();
}

export function chaveEtapa(funil: string, etapa: string): string {
  return `etapa:${normalizarNome(funil)}|${normalizarNome(etapa)}`;
}

export function chaveNome(tipo: Exclude<TipoRef, 'etapa'>, nome: string): string {
  return `${tipo}:${normalizarNome(nome)}`;
}

/** Junta as referências do arquivo por chave (contando os usos) e os avisos, sem repetir. */
export class Coletor {
  readonly itens = new Map<string, ItemRef>();
  private readonly contagemAvisos = new Map<string, number>();

  ref(item: Omit<ItemRef, 'usos'>): string {
    const atual = this.itens.get(item.chave);
    if (atual) atual.usos += 1;
    else this.itens.set(item.chave, { ...item, usos: 1 });
    return item.chave;
  }

  aviso(texto: string) {
    this.contagemAvisos.set(texto, (this.contagemAvisos.get(texto) ?? 0) + 1);
  }

  avisos(): string[] {
    return [...this.contagemAvisos].map(([t, n]) => (n > 1 ? `${t} (${n}×)` : t));
  }
}

/** Escolha para uma chave: id de registro da conta, `criar` (etapa, tag) ou null (fica vazio). */
export type Escolha = { id: string } | { criar: true } | null;

const uuidFalso = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const UUID_FALSO = uuidFalso(0);

/**
 * O nó ficou incompleto (config que a publicação recusa)? Os campos de referência preenchidos contam como válidos,
 * mesmo quando levam o marcador de um registro que ainda vai ser criado.
 */
function incompleto(no: No): boolean {
  const config = { ...no.config };
  for (const def of CAMPOS_REF[no.tipo]) {
    const v = config[def.campo];
    if (def.lista && Array.isArray(v)) config[def.campo] = v.map((_x, i) => uuidFalso(i + 1));
    else if (typeof v === 'string' && v) config[def.campo] = UUID_FALSO;
  }
  return !ESQUEMAS_NO[no.tipo].safeParse(config).success;
}

/**
 * Grafo da automação com as escolhas aplicadas. `valor` devolve o que vai no campo (id ou marcador de registro a
 * criar); null deixa o campo vazio (erro no editor até a pessoa escolher). O nó que ficou incompleto leva
 * `importado: true` na config: o editor mostra as pendências dele logo ao abrir (a publicação descarta a marca).
 */
export function aplicarRefs(
  a: AutomacaoPacote,
  valor: (chave: string) => string | null,
): { grafo: Grafo; saida: OpcoesSaida } {
  const nos: No[] = a.grafo.nos.map((n) => ({ ...n, config: structuredClone(n.config) }));
  const porId = new Map(nos.map((n) => [n.id, n]));
  const saida: OpcoesSaida = { ...a.saida };
  for (const r of a.refs) {
    const v = valor(r.chave);
    if (r.no === null) {
      if (v && r.campo === 'tagId') saida.tagId = v;
      continue;
    }
    const no = porId.get(r.no);
    if (!no) continue;
    const def = CAMPOS_REF[no.tipo].find((c) => c.campo === r.campo);
    if (!def) continue;
    if (def.lista) {
      const lista = Array.isArray(no.config[r.campo]) ? (no.config[r.campo] as string[]) : [];
      if (v && !lista.includes(v)) lista.push(v);
      no.config[r.campo] = lista;
    } else if (v) {
      no.config[r.campo] = v;
    }
  }
  // Rodízio sem ninguém escolhido continua com a lista (vazia), para o editor acusar.
  for (const n of nos) {
    for (const def of CAMPOS_REF[n.tipo]) if (def.lista && !Array.isArray(n.config[def.campo])) n.config[def.campo] = [];
    if (incompleto(n)) n.config.importado = true;
  }
  return { grafo: { nos, arestas: a.grafo.arestas.map((x) => ({ ...x })) }, saida };
}
