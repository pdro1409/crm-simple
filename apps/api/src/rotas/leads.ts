import { Router } from 'express';
import { z } from 'zod';
import { carregarAcesso, leadVisivel, podeIniciar, podeVerConversa } from '../acesso.js';
import { exigir, membroDe, type Membro } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok, talvez } from '../db/cliente.js';
import { conflito, ErroApi, naoEncontrado, proibido } from '../erros.js';
import { atualizarFotoLeadUnica, BUCKET_FOTOS, conexaoMaisRecenteDoLead } from '../foto-lead.js';
import { descreverErro } from '../log.js';
import { BUCKET } from '../midia.js';
import { esquemaUuid, idDe, texto, validar } from '../validacao.js';
import { conexaoDaConta } from '../whatsapp/conexao.js';
import { CORES, criarOuAcharTag } from './tags.js';

const corpoNome = z.object({ nome: z.string().trim().max(120).nullable() });
const corpoMover = z.object({ etapaId: esquemaUuid });
const corpoIniciar = z.object({ conexaoId: esquemaUuid });
const corpoTag = z.union([
  z.object({ tagId: esquemaUuid }),
  z.object({ nome: texto(40), cor: z.enum(CORES) }),
]);

export function rotasLeads(deps: Deps): Router {
  const r = Router();

  r.patch('/leads/:id', exigir('leads.editar'), async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const { nome } = validar(corpoNome, req.body);
    const atualizado = ok(
      await deps.supabase
        .from('leads')
        .update({ nome: nome || null })
        .eq('id', lead.id)
        .eq('conta_id', membro.contaId)
        .select('*')
        .single(),
    );
    res.json(atualizado);
  });

  r.post('/leads/:id/mover', exigir('funil.mover'), async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const { etapaId } = validar(corpoMover, req.body);
    const etapa = talvez(
      await deps.supabase.from('etapas').select('id').eq('id', etapaId).eq('conta_id', membro.contaId).maybeSingle(),
    );
    if (!etapa) throw naoEncontrado('Etapa não encontrada.');
    ok(
      await deps.supabase.rpc('mover_lead', {
        p_conta_id: membro.contaId,
        p_lead_id: lead.id,
        p_etapa_id: etapa.id,
        p_motivo: 'manual',
        p_usuario_id: membro.usuarioId,
      }),
    );
    const atualizado = ok(
      await deps.supabase.from('leads').select('*').eq('id', lead.id).eq('conta_id', membro.contaId).single(),
    );
    res.json(atualizado);
  });

  /**
   * Inicia (ou devolve) a conversa do lead por uma conexão. Exige lead visível, `podeIniciar` na conexão e a
   * conexão conectada. A primeira mensagem vai depois por POST /api/conversas/:id/mensagens.
   */
  r.post('/leads/:id/conversas', exigir('conversas.iniciar'), async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const { conexaoId } = validar(corpoIniciar, req.body);
    const conexao = await conexaoDaConta(deps, membro.contaId, conexaoId);
    const acesso = await carregarAcesso(deps, membro);
    if (!podeIniciar(acesso, conexao.id)) throw proibido('Você não tem permissão para iniciar conversas por este número.');
    if (conexao.status !== 'conectado') throw conflito('conexao_desconectada', 'O número está desconectado.');

    const existente = talvez(
      await deps.supabase
        .from('conversas')
        .select('id, responsavel_id, conexao_id')
        .eq('lead_id', lead.id)
        .eq('conexao_id', conexao.id)
        .eq('conta_id', membro.contaId)
        .maybeSingle(),
    );
    if (existente) {
      if (!podeVerConversa(acesso, existente)) {
        throw conflito('conversa_de_outro', 'Este lead já conversa por este número com outra pessoa.');
      }
      res.json({ conversaId: existente.id, criada: false });
      return;
    }
    const conversaId = ok(
      await deps.supabase.rpc('iniciar_conversa', {
        p_conta_id: membro.contaId,
        p_lead_id: lead.id,
        p_conexao_id: conexao.id,
        p_usuario_id: membro.usuarioId,
      }),
    );
    // Corrida: outra requisição criou a conversa entre a consulta e o RPC. Quem criou é o responsável.
    const criada = ok(
      await deps.supabase
        .from('conversas')
        .select('responsavel_id, conexao_id')
        .eq('id', conversaId)
        .eq('conta_id', membro.contaId)
        .single(),
    );
    if (!podeVerConversa(acesso, criada)) {
      throw conflito('conversa_de_outro', 'Este lead já conversa por este número com outra pessoa.');
    }
    res.status(201).json({ conversaId, criada: true });
  });

  /** Busca a foto de perfil de novo, pela conexão da conversa mais recente do lead entre as que o membro vê. */
  r.post('/leads/:id/foto/atualizar', async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const acesso = await carregarAcesso(deps, membro);
    const conexao = await conexaoMaisRecenteDoLead(deps, acesso, membro.contaId, lead.id);
    const fotoPath = await atualizarFotoLeadUnica(deps, conexao, lead);
    res.json({ fotoPath });
  });

  r.post('/leads/:id/tags', exigir('leads.editar'), async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const corpo = validar(corpoTag, req.body);
    let tag;
    if ('tagId' in corpo) {
      tag = talvez(
        await deps.supabase.from('tags').select('*').eq('id', corpo.tagId).eq('conta_id', membro.contaId).maybeSingle(),
      );
      if (!tag) throw naoEncontrado('Tag não encontrada.');
    } else {
      tag = await criarOuAcharTag(deps, membro.contaId, corpo.nome, corpo.cor);
    }
    ok(
      await deps.supabase
        .from('lead_tags')
        .upsert(
          { conta_id: membro.contaId, lead_id: lead.id, tag_id: tag.id },
          { onConflict: 'lead_id,tag_id', ignoreDuplicates: true },
        ),
    );
    res.status(201).json(tag);
  });

  r.delete('/leads/:id/tags/:tagId', exigir('leads.editar'), async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    ok(
      await deps.supabase
        .from('lead_tags')
        .delete()
        .eq('lead_id', lead.id)
        .eq('tag_id', idDe(req, 'tagId'))
        .eq('conta_id', membro.contaId),
    );
    res.status(204).end();
  });

  /**
   * Apaga de vez o lead (conversas, mensagens, tags, movimentos e execuções saem em cascata no banco) e depois
   * as mídias das conversas e a foto no Storage. Falha na limpeza do Storage não desfaz nada: só vai para o log.
   */
  /** Se o membro pode excluir o lead: precisa enxergar todas as conversas dele (acesso total sempre pode). */
  r.get('/leads/:id/exclusao', exigir('leads.excluir'), async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const { podeExcluir, motivo, conversas } = await avaliarExclusao(deps, membro, lead.id);
    res.json({ podeExcluir, motivo, conversas });
  });

  r.delete('/leads/:id', exigir('leads.excluir'), async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const avaliacao = await avaliarExclusao(deps, membro, lead.id);
    if (!avaliacao.podeExcluir) throw new ErroApi(403, 'lead_com_conversas_ocultas', MSG_CONVERSAS_OCULTAS);
    // As conversas avaliadas acima: se o lead ganhou outra no meio, o banco aborta (lead_conversas_mudaram → 409).
    const argsExcluir = { p_conta_id: membro.contaId, p_lead_id: lead.id, p_conversa_ids: avaliacao.conversaIds };
    // Deadlock (40P01) com o consumidor de automações quando um evento do lead chega na janela: o Postgres desfaz
    // a transação inteira, então repetir é seguro.
    let r = await deps.supabase.rpc('excluir_lead', argsExcluir);
    for (let tentativa = 1; r.error?.code === DEADLOCK && tentativa < TENTATIVAS_EXCLUIR; tentativa++) {
      deps.log.warn('deadlock ao excluir lead; tentando de novo', { leadId: lead.id, tentativa });
      r = await deps.supabase.rpc('excluir_lead', argsExcluir);
    }
    const [apagado] = ok(r);
    await limparStorageDoLead(deps, membro.contaId, apagado?.conversa_ids ?? [], apagado?.foto_path ?? null).catch((e) =>
      deps.log.warn('falha ao limpar o Storage do lead excluído', { leadId: lead.id, ...descreverErro(e) }),
    );
    res.status(204).end();
  });

  return r;
}

const MSG_CONVERSAS_OCULTAS = 'Este lead tem conversas que você não vê.';

export interface AvaliacaoExclusao {
  podeExcluir: boolean;
  motivo: string | null;
  /** Total de conversas do lead (as que serão apagadas). null quando não pode: não revela quantas estão ocultas. */
  conversas: number | null;
}

/** Excluir apaga todas as conversas do lead: só quem enxerga todas (ou tem acesso total) pode. */
async function avaliarExclusao(
  deps: Deps,
  membro: Membro,
  leadId: string,
): Promise<AvaliacaoExclusao & { conversaIds: string[] }> {
  const conversas = ok(
    await deps.supabase
      .from('conversas')
      .select('id, responsavel_id, conexao_id')
      .eq('lead_id', leadId)
      .eq('conta_id', membro.contaId),
  );
  let podeExcluir = membro.acessoTotal;
  if (!podeExcluir) {
    const acesso = await carregarAcesso(deps, membro);
    podeExcluir = conversas.every((c) => podeVerConversa(acesso, c));
  }
  return {
    podeExcluir,
    motivo: podeExcluir ? null : MSG_CONVERSAS_OCULTAS,
    conversas: podeExcluir ? conversas.length : null,
    conversaIds: conversas.map((c) => c.id),
  };
}

const PAGINA_STORAGE = 1000;
const DEADLOCK = '40P01';
const TENTATIVAS_EXCLUIR = 3;

/** Remove `midias/{conta}/{conversa}/*` de cada conversa e a foto do lead. Tenta tudo antes de falhar. */
export async function limparStorageDoLead(
  deps: Deps,
  contaId: string,
  conversaIds: readonly string[],
  fotoPath: string | null,
): Promise<void> {
  const falhas: unknown[] = [];
  for (const conversaId of conversaIds) {
    const pasta = `${contaId}/${conversaId}`;
    try {
      // Remove e lista de novo do começo até a pasta esvaziar (a remoção desloca o offset). Teto de voltas
      // para não girar para sempre se o Storage aceitar a remoção sem apagar.
      for (let volta = 0; volta < 100; volta++) {
        const { data, error } = await deps.supabase.storage.from(BUCKET).list(pasta, { limit: PAGINA_STORAGE });
        if (error) throw error;
        const arquivos = data.filter((a) => a.id !== null).map((a) => `${pasta}/${a.name}`);
        if (arquivos.length === 0) break;
        const rem = await deps.supabase.storage.from(BUCKET).remove(arquivos);
        if (rem.error) throw rem.error;
        if (arquivos.length < PAGINA_STORAGE) break;
      }
    } catch (e) {
      falhas.push(e);
    }
  }
  if (fotoPath) {
    const rem = await deps.supabase.storage.from(BUCKET_FOTOS).remove([fotoPath]);
    if (rem.error) falhas.push(rem.error);
  }
  if (falhas.length > 0) throw falhas[0];
}
