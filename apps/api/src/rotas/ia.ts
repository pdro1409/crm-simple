import { Router } from 'express';
import { z } from 'zod';
import { conversaVisivel } from '../acesso.js';
import { exigir, membroDe } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok } from '../db/cliente.js';
import { ErroApi, erroDoBanco } from '../erros.js';
import { ErroIa, type GeradorTexto } from '../ia/provedores.js';
import {
  LIMITE_TEXTO_MELHORAR,
  MENSAGENS_COPILOTO,
  MODOS_MELHORAR,
  lerSugestoes,
  limparTextoIa,
  preservouVariaveis,
  promptCopiloto,
  promptMelhorar,
} from '../ia/textos.js';
import { exigirUso } from '../ia/uso.js';
import { descreverErro } from '../log.js';
import { idDe, validar } from '../validacao.js';

/** Até aqui o selo "Novo" do botão Melhorar aparece (o front só precisa saber se passou). */
const USOS_SELO_NOVO = 3;

const corpoMelhorar = z.object({
  texto: z.string().trim().min(1, 'Escreva um texto.').max(LIMITE_TEXTO_MELHORAR),
  modo: z.enum(MODOS_MELHORAR),
});

const naoConfigurada = () => new ErroApi(503, 'ia_nao_configurada', 'IA não configurada.');
const falhou = () => new ErroApi(502, 'ia_falhou', 'A IA não respondeu agora. Tente de novo.');

/** Chama o modelo; falha do provedor vira 502 genérico (o log leva só o tipo e o status, nunca o conteúdo). */
async function gerar(deps: Deps, gerador: GeradorTexto, pedido: Parameters<GeradorTexto>[0], contexto: string) {
  try {
    return await gerador(pedido);
  } catch (e) {
    if (!(e instanceof ErroIa)) throw e;
    deps.log.warn('falha no provedor de IA', { contexto, ...descreverErro(e) });
    throw falhou();
  }
}

export function rotasIa(deps: Deps): Router {
  const r = Router();

  /** O que está configurado (nunca a chave) e quantas vezes o usuário já usou o Melhorar (até 3, para o selo). */
  r.get('/ia', async (_req, res) => {
    const membro = membroDe(res);
    const { count, error } = await deps.supabase
      .from('ia_usos')
      .select('id', { count: 'exact', head: true })
      .eq('conta_id', membro.contaId)
      .eq('usuario_id', membro.usuarioId)
      .eq('tipo', 'melhorar')
      .limit(USOS_SELO_NOVO);
    if (error) throw erroDoBanco(error);
    res.json({
      texto: deps.ia.texto !== null,
      transcricao: deps.ia.transcricao !== null,
      usosMelhorar: Math.min(count ?? 0, USOS_SELO_NOVO),
    });
  });

  r.post('/ia/melhorar', exigir('mensagens.enviar'), async (req, res) => {
    const membro = membroDe(res);
    const { texto, modo } = validar(corpoMelhorar, req.body);
    const gerador = deps.ia.texto;
    if (!gerador) throw naoConfigurada();
    await exigirUso(deps, membro.contaId, membro.usuarioId, 'melhorar');

    const bruto = await gerar(deps, gerador, { ...promptMelhorar(modo, texto), temperatura: modo === 'corrigir' ? 0.1 : 0.5 }, 'melhorar');
    const melhorado = limparTextoIa(bruto, LIMITE_TEXTO_MELHORAR, texto);
    if (!melhorado) throw falhou();
    if (!preservouVariaveis(texto, melhorado)) {
      throw new ErroApi(502, 'ia_resposta_invalida', 'A IA alterou as variáveis do texto. Tente de novo.');
    }
    res.json({ texto: melhorado });
  });

  r.post('/conversas/:id/sugestoes', exigir('mensagens.enviar'), async (req, res) => {
    const membro = membroDe(res);
    const conversa = await conversaVisivel(deps, membro, idDe(req));
    const gerador = deps.ia.texto;
    if (!gerador) throw naoConfigurada();

    const recentes = ok(
      await deps.supabase
        .from('mensagens')
        .select('direcao, tipo, texto, transcricao, apagada_em')
        .eq('conversa_id', conversa.id)
        .eq('conta_id', membro.contaId)
        .order('criado_em', { ascending: false })
        .limit(MENSAGENS_COPILOTO),
    );
    if (recentes.length === 0) throw new ErroApi(422, 'conversa_vazia', 'A conversa ainda não tem mensagens.');
    await exigirUso(deps, membro.contaId, membro.usuarioId, 'copiloto');

    const bruto = await gerar(
      deps,
      gerador,
      { ...promptCopiloto([...recentes].reverse()), json: true, temperatura: 0.8 },
      'copiloto',
    );
    const sugestoes = lerSugestoes(bruto);
    if (sugestoes.length === 0) throw falhou();
    res.json({ sugestoes });
  });

  return r;
}
