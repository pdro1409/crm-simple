import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { exigir, membroDe, pode, type Membro } from '../auth.js';
import { FORMATO_ATENDY, exportarAtendy, lerAtendy, type NomesConta } from '../automacoes/formato-atendy.js';
import { lerDataCrazy, pareceDataCrazy } from '../automacoes/formato-datacrazy.js';
import { tipoGatilhoDe, validarRascunho, type Grafo, type OpcoesSaida } from '../automacoes/grafo.js';
import {
  ErroArquivo,
  MAX_AUTOMACOES_ARQUIVO,
  MAX_BYTES_ARQUIVO,
  MAX_CRIADOS,
  MAX_REFERENCIAS,
  aplicarRefs,
  normalizarNome,
  type ItemRef,
  type Pacote,
  type Reentrada,
} from '../automacoes/importacao.js';
import type { Deps } from '../deps.js';
import { ok } from '../db/cliente.js';
import type { Json } from '../db/tipos.js';
import { ErroApi, invalido, naoEncontrado, proibido } from '../erros.js';
import { esquemaUuid, validar } from '../validacao.js';

const corpoExportar = z.object({ ids: z.array(esquemaUuid).min(1).max(MAX_AUTOMACOES_ARQUIVO) });
const corpoAnalisar = z.object({ arquivo: z.unknown() });
const corpoImportar = z.object({
  arquivo: z.unknown(),
  /** Por chave de referência: id de um registro da conta, "criar" (etapa e tag) ou null (fica vazio). */
  correspondencias: z
    .record(z.string().max(500), z.union([esquemaUuid, z.literal('criar'), z.null()]))
    .default({}),
});

/** Lê o arquivo enviado, no formato do Atendy ou do DataCrazy. Inválido → 422 arquivo_invalido. */
export function lerArquivo(dados: unknown): Pacote {
  try {
    if (dados === undefined || dados === null || typeof dados !== 'object') {
      throw new ErroArquivo('O arquivo não é um JSON de automações.');
    }
    if (Buffer.byteLength(JSON.stringify(dados), 'utf8') > MAX_BYTES_ARQUIVO) {
      throw new ErroArquivo('O arquivo passa do limite de 900 KB.');
    }
    let pacote: Pacote;
    if ((dados as { formato?: unknown }).formato === FORMATO_ATENDY) pacote = lerAtendy(dados);
    else if (pareceDataCrazy(dados)) pacote = lerDataCrazy(dados);
    else throw new ErroArquivo('Formato não reconhecido. Use um arquivo exportado do Atendy ou do DataCrazy.');
    if (pacote.referencias.length > MAX_REFERENCIAS) {
      throw new ErroArquivo(
        `O arquivo cita mais de ${MAX_REFERENCIAS} etapas, tags, atendentes e conexões. Importe menos automações por vez.`,
      );
    }
    return pacote;
  } catch (e) {
    if (e instanceof ErroArquivo) throw invalido('arquivo_invalido', e.message);
    // JSON aninhado demais estoura a pilha ao ser percorrido.
    if (e instanceof RangeError) throw invalido('arquivo_invalido', 'O arquivo tem uma estrutura aninhada demais.');
    throw e;
  }
}

/** Arquivo exportado, compacto, dentro do limite que a importação aceita. */
export function conferirTamanhoExportado(arquivo: unknown): void {
  if (Buffer.byteLength(JSON.stringify(arquivo), 'utf8') > MAX_BYTES_ARQUIVO) {
    throw invalido(
      'exportacao_grande',
      'O arquivo passaria do limite de 900 KB que a importação aceita. Exporte menos automações por vez.',
    );
  }
}

interface FonteExportacao {
  grafo: unknown;
  reentrada: Reentrada;
  saida: unknown;
}

/** Embutido 1:1 do PostgREST: pode vir como objeto ou como lista. */
function umOuNada<T>(v: T | T[] | null | undefined): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
}

interface RegistrosConta {
  funis: { id: string; nome: string; etapas: { id: string; nome: string }[] }[];
  tags: { id: string; nome: string }[];
  membros: { usuario_id: string; nome: string }[];
  conexoes: { id: string; nome: string }[];
  grupos: { id: string; nome: string }[];
}

/** Primeiro id por nome normalizado (o primeiro da lista vence, como no `find`). */
function porNome<T>(lista: readonly T[], nome: (x: T) => string, id: (x: T) => string): Map<string, string> {
  const m = new Map<string, string>();
  for (const x of lista) {
    const n = normalizarNome(nome(x));
    if (!m.has(n)) m.set(n, id(x));
  }
  return m;
}

/** Nomes da conta normalizados uma vez só (sem maiúsculas e acentos), para as sugestões e a gravação. */
interface IndiceConta {
  funis: Map<string, string>;
  /** Chave `funil|etapa`, os dois normalizados. */
  etapas: Map<string, string>;
  tags: Map<string, string>;
  membros: Map<string, string>;
  conexoes: Map<string, string>;
  grupos: Map<string, string>;
}

function indiceDe(regs: RegistrosConta): IndiceConta {
  const etapas = new Map<string, string>();
  for (const f of regs.funis) {
    const nf = normalizarNome(f.nome);
    for (const e of f.etapas) {
      const k = `${nf}|${normalizarNome(e.nome)}`;
      if (!etapas.has(k)) etapas.set(k, e.id);
    }
  }
  return {
    funis: porNome(regs.funis, (f) => f.nome, (f) => f.id),
    etapas,
    tags: porNome(regs.tags, (t) => t.nome, (t) => t.id),
    membros: porNome(regs.membros, (m) => m.nome, (m) => m.usuario_id),
    conexoes: porNome(regs.conexoes, (c) => c.nome, (c) => c.id),
    grupos: porNome(regs.grupos, (g) => g.nome, (g) => g.id),
  };
}

/** Sugestão para cada referência, pelo nome (sem maiúsculas e acentos): registro igual, "criar" ou nada. */
function sugestao(item: ItemRef, ind: IndiceConta, podeCriar: { etapa: boolean; tag: boolean }): string | null {
  const n = normalizarNome(item.nome);
  switch (item.tipo) {
    case 'etapa':
      return ind.etapas.get(`${normalizarNome(item.funil ?? '')}|${n}`) ?? (podeCriar.etapa ? 'criar' : null);
    case 'tag':
      return ind.tags.get(n) ?? (podeCriar.tag ? 'criar' : null);
    case 'membro':
      return ind.membros.get(n) ?? null;
    case 'conexao':
      return ind.conexoes.get(n) ?? null;
  }
}

function podeCriarDe(membro: Membro) {
  return {
    etapa: pode(membro, 'funis.gerenciar'),
    tag: pode(membro, 'tags.gerenciar') || pode(membro, 'leads.editar'),
  };
}

export function rotasImportacaoAutomacoes(deps: Deps): Router {
  const r = Router();
  const editar = exigir('automacoes.editar');

  async function registrosConta(contaId: string): Promise<RegistrosConta> {
    const [funis, tags, membros, conexoes, grupos] = await Promise.all([
      deps.supabase.from('funis').select('id, nome, etapas(id, nome)').eq('conta_id', contaId).order('posicao'),
      deps.supabase.from('tags').select('id, nome').eq('conta_id', contaId),
      deps.supabase.from('membros').select('usuario_id, nome').eq('conta_id', contaId),
      deps.supabase.from('conexoes').select('id, nome').eq('conta_id', contaId),
      deps.supabase.from('automacao_grupos').select('id, nome').eq('conta_id', contaId),
    ]);
    return { funis: ok(funis), tags: ok(tags), membros: ok(membros), conexoes: ok(conexoes), grupos: ok(grupos) };
  }

  // Exporta as automações marcadas (rascunho; sem rascunho, a versão publicada) no arquivo do Atendy.
  r.post('/automacoes/exportar', editar, async (req, res) => {
    const membro = membroDe(res);
    const { ids } = validar(corpoExportar, req.body);
    const linhas = ok(
      await deps.supabase
        .from('automacoes')
        .select(
          'id, nome, grupo:automacao_grupos(nome), rascunho:automacao_rascunhos(grafo, reentrada, saida), ' +
            'versao:automacao_versoes!automacoes_versao_publicada_fk(grafo, reentrada, saida)',
        )
        .eq('conta_id', membro.contaId)
        .is('excluido_em', null)
        .in('id', ids)
        .order('nome'),
    ) as unknown as {
      id: string;
      nome: string;
      grupo: { nome: string } | null;
      rascunho: FonteExportacao | FonteExportacao[] | null;
      versao: FonteExportacao | FonteExportacao[] | null;
    }[];
    if (linhas.length === 0) throw naoEncontrado('Automação não encontrada.');

    const regs = await registrosConta(membro.contaId);
    const nomes: NomesConta = {
      etapas: new Map(regs.funis.flatMap((f) => f.etapas.map((e) => [e.id, { nome: e.nome, funil: f.nome }] as const))),
      tags: new Map(regs.tags.map((t) => [t.id, t.nome])),
      membros: new Map(regs.membros.map((m) => [m.usuario_id, m.nome])),
      conexoes: new Map(regs.conexoes.map((c) => [c.id, c.nome])),
    };
    const automacoes = linhas.flatMap((l) => {
      const fonte = umOuNada(l.rascunho) ?? umOuNada(l.versao);
      if (!fonte) return [];
      const forma = validarRascunho(fonte.grafo);
      if (!forma.grafo) return [];
      return [
        {
          nome: l.nome,
          grupo: l.grupo?.nome ?? null,
          reentrada: fonte.reentrada,
          saida: (fonte.saida ?? {}) as OpcoesSaida,
          grafo: forma.grafo,
        },
      ];
    });
    if (automacoes.length === 0) throw naoEncontrado('Automação não encontrada.');
    const arquivo = exportarAtendy(automacoes, nomes);
    conferirTamanhoExportado(arquivo);
    res.json(arquivo);
  });

  // Lê o arquivo e devolve o que a tela de correspondência precisa (nada é gravado).
  r.post('/automacoes/importar/analisar', editar, async (req, res) => {
    const membro = membroDe(res);
    const { arquivo } = validar(corpoAnalisar, req.body);
    const pacote = lerArquivo(arquivo);
    const ind = indiceDe(await registrosConta(membro.contaId));
    const podeCriar = podeCriarDe(membro);
    res.json({
      formato: pacote.formato,
      automacoes: pacote.automacoes.map((a) => ({ nome: a.nome, grupo: a.grupo, passos: a.grafo.nos.length - 1 })),
      avisos: pacote.avisos,
      referencias: pacote.referencias.map((i) => ({ ...i, sugestao: sugestao(i, ind, podeCriar) })),
      podeCriar,
    });
  });

  // Grava as automações como rascunho desligado, criando antes o que a correspondência mandou criar.
  r.post('/automacoes/importar', editar, async (req, res) => {
    const membro = membroDe(res);
    const corpo = validar(corpoImportar, req.body);
    const pacote = lerArquivo(corpo.arquivo);
    const regs = await registrosConta(membro.contaId);
    const ind = indiceDe(regs);
    const podeCriar = podeCriarDe(membro);

    const idsConta = {
      etapa: new Set(regs.funis.flatMap((f) => f.etapas.map((e) => e.id))),
      tag: new Set(regs.tags.map((t) => t.id)),
      membro: new Set(regs.membros.map((m) => m.usuario_id)),
      conexao: new Set(regs.conexoes.map((c) => c.id)),
    };

    // Marcadores dos registros a criar: o banco troca pelo id criado (ver importar_automacoes).
    const prefixo = `imp:${randomUUID()}:`;
    const novasTags: { ref: string; nome: string }[] = [];
    const novosFunis: { ref: string; nome: string }[] = [];
    const novasEtapas: { ref: string; nome: string; funil_id?: string; funil_ref?: string }[] = [];
    const novosGrupos: { ref: string; nome: string }[] = [];
    const funilPorNome = new Map<string, { funil_id: string } | { funil_ref: string }>();
    const valores = new Map<string, string | null>();

    for (const item of pacote.referencias) {
      const escolha = item.chave in corpo.correspondencias ? corpo.correspondencias[item.chave]! : sugestao(item, ind, podeCriar);
      if (escolha === null) {
        valores.set(item.chave, null);
      } else if (escolha === 'criar') {
        if (item.tipo === 'tag') {
          if (!podeCriar.tag) throw proibido('Seu cargo não cria tags. Escolha uma tag existente.');
          const ref = `${prefixo}tag:${novasTags.length}`;
          novasTags.push({ ref, nome: item.nome.trim().slice(0, 40) });
          valores.set(item.chave, ref);
        } else if (item.tipo === 'etapa') {
          if (!podeCriar.etapa) throw proibido('Seu cargo não cria funis e etapas. Escolha uma etapa existente.');
          const nomeFunil = (item.funil ?? '').trim().slice(0, 80) || 'Funil importado';
          const chaveFunil = normalizarNome(nomeFunil);
          let funil = funilPorNome.get(chaveFunil);
          if (!funil) {
            const existente = ind.funis.get(chaveFunil);
            if (existente) {
              funil = { funil_id: existente };
            } else {
              const ref = `${prefixo}funil:${novosFunis.length}`;
              novosFunis.push({ ref, nome: nomeFunil });
              funil = { funil_ref: ref };
            }
            funilPorNome.set(chaveFunil, funil);
          }
          const ref = `${prefixo}etapa:${novasEtapas.length}`;
          novasEtapas.push({ ref, nome: item.nome.trim().slice(0, 60), ...funil });
          valores.set(item.chave, ref);
        } else {
          throw invalido('correspondencia_invalida', `"${item.nome}": escolha um registro da conta ou deixe vazio.`);
        }
      } else {
        if (!idsConta[item.tipo].has(escolha)) {
          throw invalido('correspondencia_invalida', `"${item.nome}": o registro escolhido não existe nesta conta.`);
        }
        valores.set(item.chave, escolha);
      }
    }

    const grupoPorNome = new Map<string, { grupo_id: string } | { grupo_ref: string }>();
    const automacoes = pacote.automacoes.map((a) => {
      const { grafo, saida } = aplicarRefs(a, (chave) => valores.get(chave) ?? null);
      const forma = validarRascunho(grafo);
      if (!forma.grafo) throw invalido('arquivo_invalido', `O fluxo de "${a.nome}" é inválido: ${forma.erros.map((e) => e.mensagem).join(' ')}`);
      let grupo: { grupo_id: string } | { grupo_ref: string } | null = null;
      if (a.grupo) {
        const chave = normalizarNome(a.grupo);
        grupo = grupoPorNome.get(chave) ?? null;
        if (!grupo) {
          const existente = ind.grupos.get(chave);
          if (existente) grupo = { grupo_id: existente };
          else {
            const ref = `${prefixo}grupo:${novosGrupos.length}`;
            novosGrupos.push({ ref, nome: a.grupo.trim().slice(0, 60) });
            grupo = { grupo_ref: ref };
          }
          grupoPorNome.set(chave, grupo);
        }
      }
      return {
        nome: a.nome,
        ...(grupo ?? {}),
        grafo: forma.grafo as Grafo,
        gatilho_tipo: tipoGatilhoDe(forma.grafo) ?? 'manual',
        reentrada: a.reentrada,
        saida,
      };
    });

    const criados = novasTags.length + novosFunis.length + novasEtapas.length + novosGrupos.length;
    if (criados > MAX_CRIADOS) {
      throw invalido(
        'importacao_grande',
        `A importação criaria ${criados} tags, funis, etapas e grupos (máximo ${MAX_CRIADOS}). ` +
          'Escolha registros existentes ou importe menos automações por vez.',
      );
    }

    const ids = ok(
      await deps.supabase.rpc('importar_automacoes', {
        p_conta_id: membro.contaId,
        p_usuario_id: membro.usuarioId,
        p_prefixo: prefixo,
        p_tags: novasTags as unknown as Json,
        p_funis: novosFunis as unknown as Json,
        p_etapas: novasEtapas as unknown as Json,
        p_grupos: novosGrupos as unknown as Json,
        p_automacoes: automacoes as unknown as Json,
      }),
      // Outra importação criou a mesma tag ou grupo no mesmo instante.
      { '23505': 'Outra alteração foi feita ao mesmo tempo. Tente de novo.' },
    );
    if (!Array.isArray(ids)) throw new ErroApi(500, 'erro', 'A importação não devolveu as automações.');
    res.status(201).json({ ids, avisos: pacote.avisos });
  });

  return r;
}
