import { Router } from 'express';
import { z } from 'zod';
import { exigir, membroDe } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok, talvez, type Atualizacao } from '../db/cliente.js';
import { conflito, naoEncontrado } from '../erros.js';
import { idDe, texto, validar } from '../validacao.js';

/** Maior valor de numeric(14,2): preço, subtotal e total do negócio. */
export const VALOR_MAXIMO = 999_999_999_999.99;

/** BRL, até 2 casas, 0 a 999.999.999.999,99 (mesma conta de casas de `esquemaValor`, em negocios.ts). */
export const esquemaPreco = z
  .number()
  .min(0)
  .max(VALOR_MAXIMO)
  .refine((v) => Math.round(v * 100) / 100 === v, 'até 2 casas decimais');

const corpoCriar = z.object({ nome: texto(120), preco: esquemaPreco }).strict();
const corpoEditar = z
  .object({ nome: texto(120).optional(), preco: esquemaPreco.optional(), arquivado: z.boolean().optional() })
  .strict()
  .refine((c) => c.nome !== undefined || c.preco !== undefined || c.arquivado !== undefined, 'Nenhum campo para alterar.');

/** Nome repetido entre os produtos ativos da conta (índice produtos_conta_nome_unico). */
const NOME_REPETIDO = { '23505': 'Já existe um produto ativo com esse nome.' };
const emUso = () => conflito('produto_em_uso', 'O produto está em negócios. Arquive-o em vez de excluir.');

export function rotasProdutos(deps: Deps): Router {
  const r = Router();
  r.use('/produtos', exigir('produtos.gerenciar'));

  async function produtoDaConta(contaId: string, id: string) {
    const p = talvez(await deps.supabase.from('produtos').select('*').eq('id', id).eq('conta_id', contaId).maybeSingle());
    if (!p) throw naoEncontrado('Produto não encontrado.');
    return p;
  }

  r.post('/produtos', async (req, res) => {
    const membro = membroDe(res);
    const corpo = validar(corpoCriar, req.body);
    const r1 = await deps.supabase
      .from('produtos')
      .insert({ conta_id: membro.contaId, nome: corpo.nome, preco: corpo.preco })
      .select('*')
      .single();
    if (r1.error?.code === '23505') throw conflito('nome_repetido', NOME_REPETIDO['23505']);
    res.status(201).json(ok(r1));
  });

  /** Mudar o preço não mexe nos itens já lançados (cada item guarda o preço copiado). */
  r.patch('/produtos/:id', async (req, res) => {
    const membro = membroDe(res);
    const produto = await produtoDaConta(membro.contaId, idDe(req));
    const corpo = validar(corpoEditar, req.body);
    const mudancas: Atualizacao<'produtos'> = {};
    if (corpo.nome !== undefined) mudancas.nome = corpo.nome;
    if (corpo.preco !== undefined) mudancas.preco = corpo.preco;
    // Arquivar de novo mantém a data original.
    if (corpo.arquivado === true && !produto.arquivado_em) mudancas.arquivado_em = new Date().toISOString();
    if (corpo.arquivado === false) mudancas.arquivado_em = null;
    if (Object.keys(mudancas).length === 0) {
      res.json(produto);
      return;
    }
    // Desarquivar também pode bater no nome de outro produto ativo.
    const r1 = await deps.supabase
      .from('produtos')
      .update(mudancas)
      .eq('id', produto.id)
      .eq('conta_id', membro.contaId)
      .select('*');
    if (r1.error?.code === '23505') throw conflito('nome_repetido', NOME_REPETIDO['23505']);
    const linhas = ok(r1);
    if (!linhas[0]) throw naoEncontrado('Produto não encontrado.');
    res.json(linhas[0]);
  });

  /** Produto com itens não se apaga (o front oferece arquivar). */
  r.delete('/produtos/:id', async (req, res) => {
    const membro = membroDe(res);
    const produto = await produtoDaConta(membro.contaId, idDe(req));
    const itens = ok(
      await deps.supabase
        .from('negocio_itens')
        .select('id')
        .eq('conta_id', membro.contaId)
        .eq('produto_id', produto.id)
        .limit(1),
    );
    if (itens.length > 0) throw emUso();
    // Item incluído entre a conferência e o delete: a FK (restrict) recusa.
    const r1 = await deps.supabase.from('produtos').delete().eq('id', produto.id).eq('conta_id', membro.contaId);
    if (r1.error?.code === '23503') throw emUso();
    ok(r1);
    res.status(204).end();
  });

  return r;
}
