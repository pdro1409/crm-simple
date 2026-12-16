import { Router } from 'express';
import { z } from 'zod';
import { conversaVisivel } from '../acesso.js';
import { processarAgendada } from '../agendadas.js';
import { perfilAssinatura } from '../assinatura.js';
import { exigir, membroDe, type Membro } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok, talvez, type Atualizacao, type Linha } from '../db/cliente.js';
import { conflito, ErroApi, invalido, naoEncontrado, proibido } from '../erros.js';
import { conferirNaoArquivada } from '../envio.js';
import { descreverErro } from '../log.js';
import { caminhoMidia, removerMidia, subirMidia } from '../midia.js';
import { idDe, validar } from '../validacao.js';
import { conferirMime, nomeOriginal, upload } from './conversas.js';

/** Tolerância para "no futuro": relógio do navegador um pouco atrasado não vira erro. */
export const TOLERANCIA_PASSADO_MS = 60_000;
/** Até quando dá para agendar. */
export const HORIZONTE_MAXIMO_MS = 365 * 24 * 60 * 60_000;

const instante = z.iso.datetime({ offset: true });

// `assinar` saiu do contrato: a assinatura segue a regra da conta na hora do envio. Cliente antigo que ainda mande
// o campo não quebra (o zod descarta chaves desconhecidas; na edição ele é aceito e ignorado).
const corpoTexto = z.object({
  tipo: z.literal('texto').optional(),
  texto: z.string().trim().min(1).max(4096),
  agendadaPara: instante,
});

const corpoMidia = z.object({
  tipo: z.enum(['imagem', 'video', 'documento', 'audio']),
  legenda: z.string().trim().max(1024).optional(),
  agendadaPara: instante,
});

const corpoEdicao = z
  .object({
    texto: z.string().trim().max(4096).nullable().optional(),
    agendadaPara: instante.optional(),
    /** Ignorado (cliente antigo). */
    assinar: z.boolean().optional(),
  })
  .refine((c) => c.texto !== undefined || c.agendadaPara !== undefined || c.assinar !== undefined, {
    message: 'Informe texto ou agendadaPara.',
  });

const naoPendente = () => conflito('agendada_nao_pendente', 'Só dá para mudar um agendamento que ainda não foi enviado.');

/** `agendadaPara` precisa estar no futuro (tolerância de 1 min) e até 1 ano à frente. */
export function conferirHorario(iso: string, agora = Date.now()): string {
  const quando = new Date(iso).getTime();
  if (quando < agora - TOLERANCIA_PASSADO_MS) {
    throw invalido('horario_no_passado', 'Escolha um horário no futuro.');
  }
  if (quando > agora + HORIZONTE_MAXIMO_MS) {
    throw invalido('horario_distante', 'Dá para agendar até 1 ano à frente.');
  }
  return new Date(quando).toISOString();
}

export function rotasAgendadas(deps: Deps): Router {
  const r = Router();

  /** JSON para texto; multipart (campo `arquivo`) para mídia, como o envio normal. */
  r.post('/conversas/:id/agendadas', exigir('mensagens.enviar'), upload.single('arquivo'), async (req, res) => {
    const membro = membroDe(res);
    const conversa = await conversaVisivel(deps, membro, idDe(req));
    conferirNaoArquivada(conversa);
    const arquivo = req.file;
    const tipoPedido = (req.body as { tipo?: unknown } | undefined)?.tipo;

    if (!arquivo) {
      if (tipoPedido !== undefined && tipoPedido !== 'texto') {
        throw invalido('arquivo_ausente', 'Envie o arquivo no campo "arquivo".');
      }
      const corpo = validar(corpoTexto, req.body);
      const agendadaPara = conferirHorario(corpo.agendadaPara);
      const assinar = await assinaturaDaConta(deps, membro);
      const linha = ok(
        await deps.supabase
          .from('mensagens_agendadas')
          .insert({
            conta_id: membro.contaId,
            conversa_id: conversa.id,
            usuario_id: membro.usuarioId,
            tipo: 'texto',
            texto: corpo.texto,
            assinar,
            agendada_para: agendadaPara,
          })
          .select('*')
          .single(),
      );
      res.status(201).json(linha);
      return;
    }

    if (arquivo.size === 0) throw invalido('arquivo_ausente', 'Envie o arquivo no campo "arquivo".');
    const corpo = validar(corpoMidia, req.body);
    const mime = conferirMime(corpo.tipo, arquivo.mimetype);
    const agendadaPara = conferirHorario(corpo.agendadaPara);
    const assinar = corpo.tipo === 'audio' ? false : await assinaturaDaConta(deps, membro);

    const caminho = caminhoMidia(membro.contaId, conversa.id, mime);
    await subirMidia(deps, caminho, arquivo.buffer, mime);
    const ins = await deps.supabase
      .from('mensagens_agendadas')
      .insert({
        conta_id: membro.contaId,
        conversa_id: conversa.id,
        usuario_id: membro.usuarioId,
        tipo: corpo.tipo,
        texto: corpo.tipo === 'audio' ? null : corpo.legenda || null,
        midia_path: caminho,
        midia_mime: mime,
        midia_nome: nomeOriginal(arquivo.originalname),
        assinar,
        agendada_para: agendadaPara,
      })
      .select('*')
      .single();
    if (ins.error) {
      await removerMidia(deps, caminho).catch((e) => deps.log.warn('falha ao remover mídia órfã', descreverErro(e)));
    }
    res.status(201).json(ok(ins));
  });

  r.patch('/agendadas/:id', exigir('mensagens.enviar'), async (req, res) => {
    const membro = membroDe(res);
    const atual = await agendadaEditavel(deps, membro, idDe(req), 'autor');
    const corpo = validar(corpoEdicao, req.body);

    const mudancas: Atualizacao<'mensagens_agendadas'> = {};
    if (corpo.texto !== undefined) {
      const texto = corpo.texto || null;
      if (atual.tipo === 'texto' && !texto) throw invalido('texto_obrigatorio', 'A mensagem precisa de texto.');
      if (atual.tipo === 'audio' && texto) throw invalido('audio_sem_texto', 'Áudio não tem texto.');
      if (atual.tipo !== 'texto' && texto && texto.length > 1024) {
        throw invalido('legenda_grande', 'A legenda passa de 1024 caracteres.');
      }
      mudancas.texto = texto;
    }
    if (corpo.agendadaPara !== undefined) mudancas.agendada_para = conferirHorario(corpo.agendadaPara);
    // Só `assinar` (cliente antigo): nada a mudar.
    if (Object.keys(mudancas).length === 0) {
      res.json(atual);
      return;
    }

    const linhas = ok(
      await deps.supabase
        .from('mensagens_agendadas')
        .update(mudancas)
        .eq('id', atual.id)
        .eq('conta_id', membro.contaId)
        .eq('status', 'pendente')
        .select('*'),
    );
    if (!linhas[0]) throw naoPendente();
    res.json(linhas[0]);
  });

  /** Cancela (status 'cancelada') e remove a mídia do bucket. */
  r.delete('/agendadas/:id', exigir('mensagens.enviar'), async (req, res) => {
    const membro = membroDe(res);
    const atual = await agendadaEditavel(deps, membro, idDe(req));
    const linhas = ok(
      await deps.supabase
        .from('mensagens_agendadas')
        .update({ status: 'cancelada' })
        .eq('id', atual.id)
        .eq('conta_id', membro.contaId)
        .eq('status', 'pendente')
        .select('*'),
    );
    const cancelada = linhas[0];
    if (!cancelada) throw naoPendente();
    if (cancelada.midia_path) {
      await removerMidia(deps, cancelada.midia_path).catch((e) =>
        deps.log.warn('falha ao remover a mídia da agendada cancelada', { agendadaId: cancelada.id, ...descreverErro(e) }),
      );
    }
    res.json(cancelada);
  });

  /** Envia agora uma agendada pendente, pelo mesmo caminho do agendador (remetente = quem agendou). */
  r.post('/agendadas/:id/enviar-agora', exigir('mensagens.enviar'), async (req, res) => {
    const membro = membroDe(res);
    const atual = await agendadaEditavel(deps, membro, idDe(req));
    const reservada = ok(
      await deps.supabase
        .from('mensagens_agendadas')
        .update({ status: 'enviando', tentado_em: new Date().toISOString(), erro: null })
        .eq('id', atual.id)
        .eq('conta_id', membro.contaId)
        .eq('status', 'pendente')
        .select('*'),
    )[0];
    if (!reservada) throw naoPendente();
    res.json(await processarAgendada(deps, reservada));
  });

  return r;
}

/**
 * Agendada da conta, numa conversa que o membro vê (404 se não), ainda pendente (409) e que ele pode mudar
 * (403). Todas as rotas exigem `mensagens.enviar`. `autorOuAdmin` (admin = cargo com acesso total) para cancelar e enviar agora; `autor` para editar texto, assinatura e horário
 * (o conteúdo sai com o nome de quem agendou, então nem o admin edita a de outro).
 */
async function agendadaEditavel(
  deps: Deps,
  membro: Membro,
  id: string,
  quem: 'autor' | 'autorOuAdmin' = 'autorOuAdmin',
): Promise<Linha<'mensagens_agendadas'>> {
  const a = talvez(
    await deps.supabase.from('mensagens_agendadas').select('*').eq('id', id).eq('conta_id', membro.contaId).maybeSingle(),
  );
  if (!a) throw naoEncontrado('Agendamento não encontrado.');
  try {
    await conversaVisivel(deps, membro, a.conversa_id);
  } catch (e) {
    if (e instanceof ErroApi && e.status === 404) throw naoEncontrado('Agendamento não encontrado.');
    throw e;
  }
  if (a.usuario_id !== membro.usuarioId) {
    if (quem === 'autor') throw new ErroApi(403, 'agendada_de_outro', 'Só quem agendou pode editar este agendamento.');
    if (!membro.acessoTotal) throw proibido('Só quem agendou ou um administrador pode mudar este agendamento.');
  }
  if (a.status !== 'pendente') throw naoPendente();
  return a;
}

/**
 * Regra da conta no momento do agendamento, gravada em `assinar` só como registro: no envio vale a regra da conta
 * daquele momento (`processarAgendada`).
 */
async function assinaturaDaConta(deps: Deps, membro: Membro): Promise<boolean> {
  return (await perfilAssinatura(deps, membro.contaId, membro.usuarioId)).assinaturaPadrao;
}
