import { Router } from 'express';
import { z } from 'zod';
import { exigir, membroDe, type Membro } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok, talvez, type Atualizacao, type Linha } from '../db/cliente.js';
import { ErroApi, invalido, naoEncontrado } from '../erros.js';
import { esquemaUuid, idDe, texto, validar } from '../validacao.js';
import { negocioVisivel } from './negocios.js';
import { esquemaPreco, VALOR_MAXIMO } from './produtos.js';

/** Itens, "usar soma", atividades e valores dos campos adicionais do negócio (docs/plano-card-negocio.md, seção 3). */

export const QUANTIDADE_MAXIMA = 99_999;
export const TEXTO_CAMPO_MAXIMO = 1000;

const quantidade = z.number().int().min(1).max(QUANTIDADE_MAXIMA);
const corpoItem = z.object({ produtoId: esquemaUuid, quantidade: quantidade.optional(), preco: esquemaPreco.optional() }).strict();
const corpoEditarItem = z
  .object({ quantidade: quantidade.optional(), preco: esquemaPreco.optional() })
  .strict()
  .refine((c) => c.quantidade !== undefined || c.preco !== undefined, 'Nenhum campo para alterar.');

const venceEm = z.iso.datetime({ offset: true });
const corpoAtividade = z
  .object({ titulo: texto(200), venceEm, responsavelId: esquemaUuid.nullable().optional() })
  .strict();
const corpoEditarAtividade = z
  .object({
    titulo: texto(200).optional(),
    venceEm: venceEm.optional(),
    responsavelId: esquemaUuid.nullable().optional(),
    feita: z.boolean().optional(),
  })
  .strict()
  .refine((c) => Object.values(c).some((v) => v !== undefined), 'Nenhum campo para alterar.');

const corpoValorCampo = z.object({ valor: z.union([z.string(), z.number(), z.boolean(), z.null()]) }).strict();

const DATA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Data de calendário YYYY-MM-DD que existe (rejeita 2026-02-30). */
export function dataValida(v: string): boolean {
  const m = DATA.exec(v);
  if (!m) return false;
  const [a, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(a, mes - 1, d));
  return dt.getUTCFullYear() === a && dt.getUTCMonth() === mes - 1 && dt.getUTCDate() === d;
}

type Campo = Pick<Linha<'funil_campos'>, 'tipo' | 'opcoes'>;

/**
 * Valor de campo adicional já no formato guardado, ou null (apagar). `null` e texto vazio apagam.
 * Erro: 422 `valor_invalido` com a regra do tipo.
 */
export function valorDoCampo(campo: Campo, valor: string | number | boolean | null): string | number | boolean | null {
  if (valor === null) return null;
  if (typeof valor === 'string' && valor.trim() === '') return null;
  const erro = (m: string) => invalido('valor_invalido', m);
  switch (campo.tipo) {
    case 'texto': {
      if (typeof valor !== 'string') throw erro('O campo é de texto.');
      const t = valor.trim();
      if (t.length > TEXTO_CAMPO_MAXIMO) throw erro(`O texto pode ter no máximo ${TEXTO_CAMPO_MAXIMO} caracteres.`);
      return t;
    }
    case 'numero':
      if (typeof valor !== 'number' || !Number.isFinite(valor)) throw erro('O campo é numérico.');
      return valor;
    case 'data':
      if (typeof valor !== 'string' || !dataValida(valor)) throw erro('Data inválida. Use AAAA-MM-DD.');
      return valor;
    case 'lista':
      if (typeof valor !== 'string' || !(campo.opcoes ?? []).includes(valor)) throw erro('Escolha uma das opções da lista.');
      return valor;
    case 'sim_nao':
      if (typeof valor !== 'boolean') throw erro('O campo é sim ou não.');
      return valor;
    default:
      throw erro('Tipo de campo desconhecido.');
  }
}

/** Centavos exatos (BigInt): quantidade × preço passa de 2^53 no limite de numeric(14,2). */
const centavos = (v: number) => BigInt(Math.round(v * 100));
const MAXIMO_CENTAVOS = centavos(VALOR_MAXIMO);

/** Total dos itens (com a mudança) cabe em numeric(14,2)? Senão 422 `valor_grande`. */
function conferirTotal(itens: readonly { quantidade: number; preco: number }[]): void {
  const total = itens.reduce((s, i) => s + BigInt(i.quantidade) * centavos(i.preco), 0n);
  if (total > MAXIMO_CENTAVOS) {
    throw invalido('valor_grande', 'O total dos produtos passa do limite de R$ 999.999.999.999,99.');
  }
}

/** 404 de negócio visível vira o 404 do recurso filho (não revela que o negócio existe). */
async function negocioDoFilho(deps: Deps, membro: Membro, negocioId: string, mensagem: string) {
  try {
    return await negocioVisivel(deps, membro, negocioId);
  } catch (e) {
    if (e instanceof ErroApi && e.status === 404) throw naoEncontrado(mensagem);
    throw e;
  }
}

export function rotasCardNegocio(deps: Deps): Router {
  const r = Router();
  const editar = exigir('negocios.editar');

  async function itensDoNegocio(contaId: string, negocioId: string) {
    return ok(
      await deps.supabase
        .from('negocio_itens')
        .select('id, produto_id, quantidade, preco')
        .eq('conta_id', contaId)
        .eq('negocio_id', negocioId),
    );
  }

  async function itemVisivel(membro: Membro, id: string) {
    const item = talvez(
      await deps.supabase.from('negocio_itens').select('*').eq('id', id).eq('conta_id', membro.contaId).maybeSingle(),
    );
    if (!item) throw naoEncontrado('Item não encontrado.');
    await negocioDoFilho(deps, membro, item.negocio_id, 'Item não encontrado.');
    return item;
  }

  async function atividadeVisivel(membro: Membro, id: string) {
    const a = talvez(
      await deps.supabase.from('negocio_atividades').select('*').eq('id', id).eq('conta_id', membro.contaId).maybeSingle(),
    );
    if (!a) throw naoEncontrado('Atividade não encontrada.');
    await negocioDoFilho(deps, membro, a.negocio_id, 'Atividade não encontrada.');
    return a;
  }

  /** Responsável da atividade precisa ser membro da conta. */
  async function conferirResponsavel(contaId: string, usuarioId: string): Promise<void> {
    const m = talvez(
      await deps.supabase
        .from('membros')
        .select('usuario_id')
        .eq('conta_id', contaId)
        .eq('usuario_id', usuarioId)
        .maybeSingle(),
    );
    if (!m) throw invalido('responsavel_invalido', 'O responsável precisa ser um usuário desta conta.');
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Itens (produtos do negócio). A soma no valor é do banco (trigger negocio_itens_somar, só com valor_manual = false).
  // ---------------------------------------------------------------------------------------------------------------

  /** Produto da conta e não arquivado. Já no negócio: soma a quantidade (e troca o preço, se veio). */
  r.post('/negocios/:id/itens', editar, async (req, res) => {
    const membro = membroDe(res);
    const negocio = await negocioVisivel(deps, membro, idDe(req));
    const corpo = validar(corpoItem, req.body);
    const produto = talvez(
      await deps.supabase
        .from('produtos')
        .select('id, preco, arquivado_em')
        .eq('id', corpo.produtoId)
        .eq('conta_id', membro.contaId)
        .maybeSingle(),
    );
    if (!produto || produto.arquivado_em) throw invalido('produto_invalido', 'Produto não encontrado ou arquivado.');
    const qtd = corpo.quantidade ?? 1;

    const itens = await itensDoNegocio(membro.contaId, negocio.id);
    const existente = itens.find((i) => i.produto_id === produto.id);
    if (existente) {
      const nova = existente.quantidade + qtd;
      if (nova > QUANTIDADE_MAXIMA) {
        throw invalido('quantidade_grande', `A quantidade passa do limite de ${QUANTIDADE_MAXIMA}.`);
      }
      const preco = corpo.preco ?? existente.preco;
      conferirTotal(itens.map((i) => (i.id === existente.id ? { quantidade: nova, preco } : i)));
      const linhas = ok(
        await deps.supabase
          .from('negocio_itens')
          .update({ quantidade: nova, preco })
          .eq('id', existente.id)
          .eq('conta_id', membro.contaId)
          // Só grava se ninguém mudou a quantidade desde a leitura (sem perder incremento sob concorrência).
          .eq('quantidade', existente.quantidade)
          .select('*'),
      );
      if (!linhas[0]) {
        throw new ErroApi(409, 'item_repetido', 'O produto acabou de ser alterado. Tente de novo.');
      }
      res.json(linhas[0]);
      return;
    }

    const preco = corpo.preco ?? produto.preco;
    conferirTotal([...itens, { quantidade: qtd, preco }]);
    const ins = await deps.supabase
      .from('negocio_itens')
      .insert({ conta_id: membro.contaId, negocio_id: negocio.id, produto_id: produto.id, quantidade: qtd, preco })
      .select('*')
      .single();
    // Outro pedido incluiu o mesmo produto ao mesmo tempo.
    if (ins.error?.code === '23505') throw new ErroApi(409, 'item_repetido', 'O produto acabou de ser incluído. Tente de novo.');
    // Negócio excluído ou produto apagado entre a conferência e o insert.
    if (ins.error?.code === '23503') throw naoEncontrado('Negócio ou produto não encontrado.');
    res.status(201).json(ok(ins));
  });

  r.patch('/negocio-itens/:id', editar, async (req, res) => {
    const membro = membroDe(res);
    const item = await itemVisivel(membro, idDe(req));
    const corpo = validar(corpoEditarItem, req.body);
    const mudancas: Atualizacao<'negocio_itens'> = {};
    if (corpo.quantidade !== undefined) mudancas.quantidade = corpo.quantidade;
    if (corpo.preco !== undefined) mudancas.preco = corpo.preco;
    const itens = await itensDoNegocio(membro.contaId, item.negocio_id);
    conferirTotal(
      itens.map((i) =>
        i.id === item.id ? { quantidade: corpo.quantidade ?? i.quantidade, preco: corpo.preco ?? i.preco } : i,
      ),
    );
    const linhas = ok(
      await deps.supabase
        .from('negocio_itens')
        .update(mudancas)
        .eq('id', item.id)
        .eq('conta_id', membro.contaId)
        .select('*'),
    );
    if (!linhas[0]) throw naoEncontrado('Item não encontrado.');
    res.json(linhas[0]);
  });

  r.delete('/negocio-itens/:id', editar, async (req, res) => {
    const membro = membroDe(res);
    const item = await itemVisivel(membro, idDe(req));
    ok(await deps.supabase.from('negocio_itens').delete().eq('id', item.id).eq('conta_id', membro.contaId));
    res.status(204).end();
  });

  /** Volta o valor para a soma dos produtos (valor_manual = false). 409 `sem_itens` sem produtos. */
  r.post('/negocios/:id/usar-soma', editar, async (req, res) => {
    const membro = membroDe(res);
    const negocio = await negocioVisivel(deps, membro, idDe(req));
    const valor = ok(
      await deps.supabase.rpc('usar_soma_negocio', { p_conta_id: membro.contaId, p_negocio_id: negocio.id }),
    );
    res.json({ valor: Number(valor) });
  });

  // ---------------------------------------------------------------------------------------------------------------
  // Atividades
  // ---------------------------------------------------------------------------------------------------------------

  /** Responsável: membro da conta; sem `responsavelId`, quem cria. `null` deixa sem responsável. */
  r.post('/negocios/:id/atividades', editar, async (req, res) => {
    const membro = membroDe(res);
    const negocio = await negocioVisivel(deps, membro, idDe(req));
    const corpo = validar(corpoAtividade, req.body);
    const responsavelId = corpo.responsavelId === undefined ? membro.usuarioId : corpo.responsavelId;
    if (responsavelId && responsavelId !== membro.usuarioId) await conferirResponsavel(membro.contaId, responsavelId);
    const ins = await deps.supabase
      .from('negocio_atividades')
      .insert({
        conta_id: membro.contaId,
        negocio_id: negocio.id,
        titulo: corpo.titulo,
        vence_em: corpo.venceEm,
        responsavel_id: responsavelId,
        criado_por: membro.usuarioId,
      })
      .select('*')
      .single();
    // Negócio excluído (ou responsável saiu da conta) entre a conferência e o insert.
    if (ins.error?.code === '23503') throw naoEncontrado('Negócio não encontrado.');
    res.status(201).json(ok(ins));
  });

  /** `feita: true` grava feita_em/feita_por (se ainda não estava feita); `false` limpa os dois. */
  r.patch('/negocio-atividades/:id', editar, async (req, res) => {
    const membro = membroDe(res);
    const atividade = await atividadeVisivel(membro, idDe(req));
    const corpo = validar(corpoEditarAtividade, req.body);
    const mudancas: Atualizacao<'negocio_atividades'> = {};
    if (corpo.titulo !== undefined) mudancas.titulo = corpo.titulo;
    if (corpo.venceEm !== undefined) mudancas.vence_em = corpo.venceEm;
    if (corpo.responsavelId !== undefined) {
      if (corpo.responsavelId) await conferirResponsavel(membro.contaId, corpo.responsavelId);
      mudancas.responsavel_id = corpo.responsavelId;
    }
    if (corpo.feita === true && !atividade.feita_em) {
      mudancas.feita_em = new Date().toISOString();
      mudancas.feita_por = membro.usuarioId;
    }
    if (corpo.feita === false) {
      mudancas.feita_em = null;
      mudancas.feita_por = null;
    }
    if (Object.keys(mudancas).length === 0) {
      res.json(atividade);
      return;
    }
    const r1 = await deps.supabase
      .from('negocio_atividades')
      .update(mudancas)
      .eq('id', atividade.id)
      .eq('conta_id', membro.contaId)
      .select('*');
    if (r1.error?.code === '23503') {
      throw invalido('responsavel_invalido', 'O responsável precisa ser um usuário desta conta.');
    }
    const linhas = ok(r1);
    if (!linhas[0]) throw naoEncontrado('Atividade não encontrada.');
    res.json(linhas[0]);
  });

  r.delete('/negocio-atividades/:id', editar, async (req, res) => {
    const membro = membroDe(res);
    const atividade = await atividadeVisivel(membro, idDe(req));
    ok(await deps.supabase.from('negocio_atividades').delete().eq('id', atividade.id).eq('conta_id', membro.contaId));
    res.status(204).end();
  });

  // ---------------------------------------------------------------------------------------------------------------
  // Valores dos campos adicionais
  // ---------------------------------------------------------------------------------------------------------------

  /**
   * Grava (ou apaga, com null/'') o valor de um campo do funil ATUAL do negócio. Devolve
   * `{ negocio_id, campo_id, valor, ... }`; apagado volta com `valor: null`.
   */
  r.put('/negocios/:id/campos/:campoId', editar, async (req, res) => {
    const membro = membroDe(res);
    const negocio = await negocioVisivel(deps, membro, idDe(req));
    const campoId = idDe(req, 'campoId');
    const { valor: bruto } = validar(corpoValorCampo, req.body);
    const campo = talvez(
      await deps.supabase
        .from('funil_campos')
        .select('id, funil_id, tipo, opcoes')
        .eq('id', campoId)
        .eq('conta_id', membro.contaId)
        .maybeSingle(),
    );
    if (!campo) throw naoEncontrado('Campo não encontrado.');
    if (campo.funil_id !== negocio.funil_id) {
      throw invalido('campo_de_outro_funil', 'O campo não é do funil em que o negócio está.');
    }
    const valor = valorDoCampo(campo, bruto);
    if (valor === null) {
      ok(
        await deps.supabase
          .from('negocio_campo_valores')
          .delete()
          .eq('negocio_id', negocio.id)
          .eq('campo_id', campo.id)
          .eq('conta_id', membro.contaId),
      );
      res.json({ negocio_id: negocio.id, campo_id: campo.id, valor: null });
      return;
    }
    const r1 = await deps.supabase
      .from('negocio_campo_valores')
      .upsert(
        {
          negocio_id: negocio.id,
          campo_id: campo.id,
          conta_id: membro.contaId,
          valor,
          atualizado_por: membro.usuarioId,
        },
        { onConflict: 'negocio_id,campo_id' },
      )
      .select('*')
      .single();
    // Negócio ou campo excluído entre a conferência e a gravação.
    if (r1.error?.code === '23503') throw naoEncontrado('Negócio ou campo não encontrado.');
    res.json(ok(r1));
  });

  return r;
}
