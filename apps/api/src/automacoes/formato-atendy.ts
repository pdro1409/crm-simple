import { z } from 'zod';
import { MAX_NOS, REENTRADAS, esquemaSaida, validarRascunho, type Grafo, type No, type OpcoesSaida } from './grafo.js';
import {
  CAMPOS_REF,
  Coletor,
  ErroArquivo,
  MAX_AUTOMACOES_ARQUIVO,
  chaveEtapa,
  chaveNome,
  type AutomacaoPacote,
  type Pacote,
  type Reentrada,
  type RefPacote,
  type TipoRef,
} from './importacao.js';

/**
 * Arquivo de automações do Atendy, versão 1:
 *   { formato: "atendy-automacoes", versao: 1, exportado_em, automacoes: [{
 *       nome, grupo, reentrada, saida, grafo, referencias: [{ no, campo, tipo, nome, funil? }] }] }
 * O grafo vai sem ids de registros da conta (etapa, tag, membro, conexão): cada um vira uma referência por nome
 * (`no: null` = condições de saída). Mídia vai só com nome e tipo; ao importar vira "arquivo faltando".
 * Nada de dado de lead.
 */
export const FORMATO_ATENDY = 'atendy-automacoes';
export const VERSAO_ATENDY = 1;

const esquemaRef = z.object({
  no: z.string().min(1).max(64).nullable(),
  campo: z.string().min(1).max(40),
  tipo: z.enum(['etapa', 'tag', 'membro', 'conexao']),
  nome: z.string().trim().min(1).max(120),
  funil: z.string().trim().min(1).max(120).optional(),
});

const esquemaAutomacao = z.object({
  nome: z.string().trim().min(1).max(120),
  grupo: z.string().trim().max(60).nullable().optional(),
  reentrada: z.enum(REENTRADAS).default('apos_terminar'),
  saida: esquemaSaida.default({}),
  grafo: z.unknown(),
  referencias: z.array(esquemaRef).max(5000).default([]),
});

export const esquemaArquivoAtendy = z.object({
  formato: z.literal(FORMATO_ATENDY),
  versao: z.number().int().min(1),
  exportado_em: z.string().max(40).optional(),
  automacoes: z
    .array(z.unknown())
    .min(1, 'O arquivo não tem automações.')
    .max(MAX_AUTOMACOES_ARQUIVO, `O arquivo passa de ${MAX_AUTOMACOES_ARQUIVO} automações.`),
});

export type RefArquivo = z.infer<typeof esquemaRef>;
export interface AutomacaoArquivo {
  nome: string;
  grupo: string | null;
  reentrada: Reentrada;
  saida: Omit<OpcoesSaida, 'tagId'>;
  grafo: Grafo;
  referencias: RefArquivo[];
}
export interface ArquivoAtendy {
  formato: typeof FORMATO_ATENDY;
  versao: typeof VERSAO_ATENDY;
  exportado_em: string;
  automacoes: AutomacaoArquivo[];
}

/** Nomes dos registros da conta, para exportar as referências. */
export interface NomesConta {
  etapas: ReadonlyMap<string, { nome: string; funil: string }>;
  tags: ReadonlyMap<string, string>;
  membros: ReadonlyMap<string, string>;
  conexoes: ReadonlyMap<string, string>;
}

function nomeDe(nomes: NomesConta, tipo: TipoRef, id: string): Pick<RefArquivo, 'nome' | 'funil'> | null {
  if (tipo === 'etapa') {
    const e = nomes.etapas.get(id);
    return e ? { nome: e.nome, funil: e.funil } : null;
  }
  const mapa = tipo === 'tag' ? nomes.tags : tipo === 'membro' ? nomes.membros : nomes.conexoes;
  const nome = mapa.get(id);
  return nome ? { nome } : null;
}

/** Tira da config a mídia (fica só nome e tipo) e a marca de importação. */
function configExportada(no: No): Record<string, unknown> {
  const { importado: _i, arquivoFaltando: _a, ...config } = structuredClone(no.config);
  if (no.tipo === 'enviar_mensagem' && config.midia && typeof config.midia === 'object') {
    const m = config.midia as { nome?: unknown; mime?: unknown };
    config.midia = { nome: typeof m.nome === 'string' ? m.nome : 'arquivo', mime: typeof m.mime === 'string' ? m.mime : '' };
  }
  return config;
}

/**
 * Monta o arquivo do Atendy. Referência a registro que não existe mais (id sem nome) sai do arquivo: ao importar,
 * o campo fica vazio, como já estava quebrado aqui.
 */
export function exportarAtendy(
  automacoes: readonly { nome: string; grupo: string | null; reentrada: Reentrada; saida: OpcoesSaida; grafo: Grafo }[],
  nomes: NomesConta,
  agora = new Date(),
): ArquivoAtendy {
  return {
    formato: FORMATO_ATENDY,
    versao: VERSAO_ATENDY,
    exportado_em: agora.toISOString(),
    automacoes: automacoes.map((a) => {
      const referencias: RefArquivo[] = [];
      const nos = a.grafo.nos.map((n) => {
        const config = configExportada(n);
        for (const def of CAMPOS_REF[n.tipo]) {
          const v = config[def.campo];
          delete config[def.campo];
          const ids = def.lista ? (Array.isArray(v) ? v : []) : [v];
          for (const id of ids) {
            if (typeof id !== 'string' || !id) continue;
            const nome = nomeDe(nomes, def.tipo, id);
            if (nome) referencias.push({ no: n.id, campo: def.campo, tipo: def.tipo, ...nome });
          }
        }
        return { ...n, config };
      });
      const { tagId, ...saida } = a.saida ?? {};
      if (tagId) {
        const nome = nomeDe(nomes, 'tag', tagId);
        if (nome) referencias.push({ no: null, campo: 'tagId', tipo: 'tag', ...nome });
      }
      return {
        nome: a.nome,
        grupo: a.grupo,
        reentrada: a.reentrada,
        saida,
        grafo: { nos, arestas: a.grafo.arestas },
        referencias,
      };
    }),
  };
}

function mensagensZod(e: z.ZodError): string {
  return e.issues
    .slice(0, 3)
    .map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message))
    
    .join('; ')
    .replace(/\.$/, '');
}

/** Lê o arquivo do Atendy (já reconhecido pelo `formato`). Arquivo inválido → ErroArquivo com a causa. */
export function lerAtendy(dados: unknown): Pacote {
  const arq = esquemaArquivoAtendy.safeParse(dados);
  if (!arq.success) throw new ErroArquivo(`Arquivo do Atendy inválido: ${mensagensZod(arq.error)}.`);
  if (arq.data.versao > VERSAO_ATENDY) {
    throw new ErroArquivo('Este arquivo foi exportado por uma versão mais nova do Atendy. Atualize a página e tente de novo.');
  }

  const coletor = new Coletor();
  const automacoes: AutomacaoPacote[] = arq.data.automacoes.map((bruta, i) => {
    const r = esquemaAutomacao.safeParse(bruta);
    if (!r.success) throw new ErroArquivo(`Automação ${i + 1} do arquivo é inválida: ${mensagensZod(r.error)}.`);
    const a = r.data;
    const forma = validarRascunho(a.grafo);
    if (!forma.grafo) {
      throw new ErroArquivo(`O fluxo de "${a.nome}" é inválido: ${forma.erros.map((e) => e.mensagem).slice(0, 3).join(' ')}`);
    }
    if (forma.grafo.nos.length > MAX_NOS) throw new ErroArquivo(`O fluxo de "${a.nome}" passa do limite de ${MAX_NOS} passos.`);

    // Ids de registros que vierem na config são descartados: só valem as referências por nome.
    const nos: No[] = forma.grafo.nos.map((n) => {
      const { importado: _i, arquivoFaltando: _a, ...config } = n.config;
      for (const def of CAMPOS_REF[n.tipo]) delete config[def.campo];
      if (n.tipo === 'enviar_mensagem' && config.midia !== undefined) {
        const m = config.midia as { nome?: unknown } | null;
        if (m && typeof m === 'object') config.arquivoFaltando = typeof m.nome === 'string' && m.nome.trim() ? m.nome.trim().slice(0, 200) : 'arquivo';
        config.midia = null;
      }
      return { ...n, config };
    });
    const porId = new Map(nos.map((n) => [n.id, n]));

    const refs: RefPacote[] = [];
    for (const ref of a.referencias) {
      if (ref.no === null) {
        if (ref.campo !== 'tagId' || ref.tipo !== 'tag') continue;
      } else {
        const no = porId.get(ref.no);
        const def = no ? CAMPOS_REF[no.tipo].find((c) => c.campo === ref.campo) : undefined;
        if (!def || def.tipo !== ref.tipo) continue;
      }
      let chave: string;
      if (ref.tipo === 'etapa') {
        if (!ref.funil) throw new ErroArquivo(`Automação "${a.nome}": a etapa "${ref.nome}" está sem o nome do funil.`);
        chave = coletor.ref({ chave: chaveEtapa(ref.funil, ref.nome), tipo: 'etapa', nome: ref.nome, funil: ref.funil });
      } else {
        chave = coletor.ref({ chave: chaveNome(ref.tipo, ref.nome), tipo: ref.tipo, nome: ref.nome });
      }
      refs.push({ no: ref.no, campo: ref.campo, chave });
    }

    const { tagId: _t, ...saida } = a.saida;
    return {
      nome: a.nome,
      grupo: a.grupo?.trim() || null,
      reentrada: a.reentrada,
      saida,
      grafo: { nos, arestas: forma.grafo.arestas },
      refs,
    };
  });

  return { formato: 'atendy', automacoes, referencias: [...coletor.itens.values()], avisos: coletor.avisos() };
}
