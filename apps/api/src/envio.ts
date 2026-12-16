import { aplicarAssinatura } from './assinatura.js';
import type { Deps } from './deps.js';
import { ok, talvez, type Enum, type Linha } from './db/cliente.js';
import { conflito, invalido } from './erros.js';
import { descreverErro } from './log.js';
import { baixarMidiaStorage, mimeAceito } from './midia.js';
import { antecipar, emOrdem } from './paralelo.js';
import { montarProvedor, segredoDaConexao } from './whatsapp/conexao.js';
import { ErroProvedor, type Citacao, type ResultadoEnvio } from './whatsapp/provedor.js';

export interface NovaMensagem {
  conversaId: string;
  usuarioId: string;
  tipo: Enum<'mensagem_tipo'>;
  /** Texto ou legenda, sem a assinatura. */
  texto: string | null;
  midia?: { path: string; mime: string; nome: string | null };
  /** Nome da assinatura (já resolvido), ou null. */
  assinatura: string | null;
  /** Mensagem citada (já conferida por `conferirCitacao`). */
  respondeA?: string | null;
  /** Envio de uma agendada que venceu: não reabre conversa finalizada nem retoma a em espera. */
  agendada?: boolean;
}

/** Passo 1 do envio: registra a mensagem pendente (registrar_mensagem_enviada) e devolve o id. */
export async function registrarEnvio(deps: Deps, contaId: string, nova: NovaMensagem) {
  return deps.supabase.rpc('registrar_mensagem_enviada', {
    p_conta_id: contaId,
    p_conversa_id: nova.conversaId,
    p_usuario_id: nova.usuarioId,
    p_tipo: nova.tipo,
    p_texto: nova.texto as string,
    ...(nova.midia ? { p_midia_path: nova.midia.path, p_midia_mime: nova.midia.mime, p_midia_nome: nova.midia.nome as string } : {}),
    ...(nova.assinatura ? { p_assinatura: nova.assinatura } : {}),
    ...(nova.respondeA ? { p_responde_a_id: nova.respondeA } : {}),
    ...(nova.agendada ? { p_agendada: true } : {}),
  });
}

export const MENSAGEM_CONVERSA_ARQUIVADA = 'Conversa arquivada. Desarquive para enviar mensagens.';

/**
 * Conversa arquivada não envia nem agenda (409 conversa_arquivada). O banco confere de novo no registro do envio
 * (registrar_mensagem_enviada); aqui é só para não subir mídia à toa.
 */
export function conferirNaoArquivada(conversa: Pick<Linha<'conversas'>, 'situacao'>): void {
  if (conversa.situacao === 'arquivada') throw conflito('conversa_arquivada', MENSAGEM_CONVERSA_ARQUIVADA);
}

export const MENSAGEM_CITACAO_INVALIDA = 'A mensagem citada não pode ser respondida.';

/**
 * Confere a mensagem citada num envio: da mesma conta e conversa, e com externo_id (o WhatsApp cita
 * pelo id). Senão, 422 citacao_invalida.
 */
export async function conferirCitacao(deps: Deps, contaId: string, conversaId: string, respondeA: string): Promise<void> {
  const citada = talvez(
    await deps.supabase
      .from('mensagens')
      .select('id, externo_id')
      .eq('id', respondeA)
      .eq('conta_id', contaId)
      .eq('conversa_id', conversaId)
      .maybeSingle(),
  );
  if (!citada || !citada.externo_id) {
    throw invalido('citacao_invalida', MENSAGEM_CITACAO_INVALIDA);
  }
}

/**
 * Citação que vai ao provedor. Vem da original (responde_a_id); se ela não existe mais, o envio
 * segue sem citação (o WhatsApp precisa de quem a enviou, que só a original diz).
 */
async function citacaoDoEnvio(deps: Deps, msg: Linha<'mensagens'>): Promise<Citacao | null> {
  if (!msg.responde_a_id) return null;
  const original = talvez(
    await deps.supabase
      .from('mensagens')
      .select('externo_id, direcao, tipo, texto, assinatura')
      .eq('id', msg.responde_a_id)
      .eq('conta_id', msg.conta_id)
      .eq('conversa_id', msg.conversa_id)
      .maybeSingle(),
  );
  if (!original?.externo_id) return null;
  const texto = aplicarAssinatura(original.assinatura, original.texto) ?? msg.citacao_previa ?? '';
  return { externoId: original.externo_id, fromMe: original.direcao === 'saida', texto };
}

/** O que a rota já sabe da mensagem que vai despachar (conversa e número): deixa as consultas saírem juntas. */
export interface DicaDespacho {
  conversaId: string;
  conexaoId: string;
}

/**
 * Passo 2 em diante do envio: chama o provedor da conexão da conversa para uma mensagem
 * já registrada (status pendente) e grava `enviada` + externo_id, ou `falhou` + erro.
 * `conteudo` evita baixar do storage a mídia que acabou de subir.
 * `dica`: com a conversa e o número já conhecidos, mensagem, conversa e segredo da conexão saem numa ida só. A
 * linha da mensagem continua mandando: se a conversa ou o número não batem com a dica, são lidos de novo.
 */
export async function despacharMensagem(
  deps: Deps,
  mensagemId: string,
  contaId: string,
  conteudo?: Buffer,
  dica?: DicaDespacho,
): Promise<Linha<'mensagens'>> {
  const buscarConversa = (conversaId: string) =>
    deps.supabase
      .from('conversas')
      .select('id, lead:leads!inner(telefone), conexao:conexoes!inner(id, conta_id, evolution_url, instancia)')
      .eq('id', conversaId)
      .eq('conta_id', contaId)
      .single()
      .then((r) => ok(r));
  const buscarMensagem = deps.supabase
    .from('mensagens')
    .select('*')
    .eq('id', mensagemId)
    .eq('conta_id', contaId)
    .single()
    .then((r) => ok(r));
  // O segredo só é aguardado dentro do try (falha dele marca o envio como falhou, como antes).
  const segredoAntecipado = dica ? antecipar(segredoDaConexao(deps, { id: dica.conexaoId, conta_id: contaId })) : null;
  const [msg, conversaDica] = await emOrdem(buscarMensagem, dica ? buscarConversa(dica.conversaId) : Promise.resolve(null));
  // A linha da mensagem manda: dica que não bate (não deveria acontecer) só custa a consulta de antes.
  const conversa = conversaDica?.id === msg.conversa_id ? conversaDica : await buscarConversa(msg.conversa_id);

  let resultado: ResultadoEnvio;
  try {
    const segredo =
      segredoAntecipado && conversa.conexao.id === dica?.conexaoId
        ? segredoAntecipado
        : segredoDaConexao(deps, conversa.conexao);
    // O reenvio passa por aqui também: a citação vem da linha, então "Tentar de novo" a mantém.
    const [token, citacao] = await Promise.all([segredo, citacaoDoEnvio(deps, msg)]);
    const provedor = montarProvedor(deps, conversa.conexao, token);
    const numero = conversa.lead.telefone;
    if (msg.tipo === 'texto') {
      // O banco guarda o texto sem o prefixo; a assinatura vai só no que sai para o WhatsApp.
      resultado = await provedor.enviarTexto(numero, aplicarAssinatura(msg.assinatura, msg.texto ?? '') ?? '', citacao);
    } else {
      if (!msg.midia_path) throw new Error('Mensagem de mídia sem arquivo.');
      const base64 = (conteudo ?? (await baixarMidiaStorage(deps, msg.midia_path))).toString('base64');
      if (msg.tipo === 'audio') {
        resultado = await provedor.enviarAudio(numero, base64, citacao);
      } else if (msg.tipo === 'figurinha') {
        // Figurinha não leva assinatura nem legenda.
        resultado = await provedor.enviarFigurinha(numero, base64, citacao);
      } else if (msg.tipo === 'imagem' || msg.tipo === 'video' || msg.tipo === 'documento') {
        resultado = await provedor.enviarMidia(numero, {
          tipo: msg.tipo,
          base64,
          mime: mimeAceito(msg.midia_mime),
          nomeArquivo: msg.midia_nome ?? msg.midia_path.split('/').pop()!,
          legenda: aplicarAssinatura(msg.assinatura, msg.texto),
        }, citacao);
      } else {
        throw new Error(`Tipo de mensagem não pode ser enviado: ${msg.tipo}`);
      }
    }
  } catch (e) {
    if (e instanceof ErroProvedor && e.tipo === 'timeout') {
      // A Evolution pode ter enviado mesmo sem responder: fica pendente. O eco fromMe e o status
      // do webhook reconciliam; se nada chegar, o atendente pode reenviar depois de 2 minutos.
      deps.log.warn('envio sem resposta do provedor; mensagem fica pendente', { mensagemId, ...descreverErro(e) });
      return recarregar(deps, mensagemId, contaId);
    }
    deps.log.warn('envio falhou', { mensagemId, ...descreverErro(e) });
    const erro = e instanceof ErroProvedor ? e.message : 'Falha ao enviar a mensagem.';
    ok(await deps.supabase.rpc('falhar_envio', { p_conta_id: contaId, p_mensagem_id: mensagemId, p_erro: erro }));
    return recarregar(deps, mensagemId, contaId);
  }

  if (resultado.externoId) {
    // confirmar_envio grava externo_id e remove o eco 'celular' do webhook, se chegou antes.
    ok(
      await deps.supabase.rpc('confirmar_envio', {
        p_conta_id: contaId,
        p_mensagem_id: mensagemId,
        p_externo_id: resultado.externoId,
      }),
    );
  } else {
    deps.log.warn('provedor aceitou o envio sem devolver id', { mensagemId });
    ok(
      await deps.supabase
        .from('mensagens')
        .update({ status: 'enviada', erro: null })
        .eq('id', mensagemId)
        .eq('conta_id', contaId)
        .in('status', ['pendente', 'falhou']),
    );
  }
  return recarregar(deps, mensagemId, contaId);
}

async function recarregar(deps: Deps, mensagemId: string, contaId: string): Promise<Linha<'mensagens'>> {
  return ok(await deps.supabase.from('mensagens').select('*').eq('id', mensagemId).eq('conta_id', contaId).single());
}
