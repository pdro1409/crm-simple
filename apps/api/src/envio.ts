import { aplicarAssinatura } from './assinatura.js';
import type { Deps } from './deps.js';
import { ok, type Enum, type Linha } from './db/cliente.js';
import { descreverErro } from './log.js';
import { baixarMidiaStorage, mimeAceito } from './midia.js';
import { provedorDaConexao } from './whatsapp/conexao.js';
import { ErroProvedor, type ResultadoEnvio } from './whatsapp/provedor.js';

export interface NovaMensagem {
  conversaId: string;
  usuarioId: string;
  tipo: Enum<'mensagem_tipo'>;
  /** Texto ou legenda, sem a assinatura. */
  texto: string | null;
  midia?: { path: string; mime: string; nome: string | null };
  /** Nome da assinatura (já resolvido), ou null. */
  assinatura: string | null;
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
  });
}

/**
 * Passo 2 em diante do envio: chama o provedor da conexão da conversa para uma mensagem
 * já registrada (status pendente) e grava `enviada` + externo_id, ou `falhou` + erro.
 * `conteudo` evita baixar do storage a mídia que acabou de subir.
 */
export async function despacharMensagem(
  deps: Deps,
  mensagemId: string,
  contaId: string,
  conteudo?: Buffer,
): Promise<Linha<'mensagens'>> {
  const msg = ok(
    await deps.supabase.from('mensagens').select('*').eq('id', mensagemId).eq('conta_id', contaId).single(),
  );
  const conversa = ok(
    await deps.supabase
      .from('conversas')
      .select('id, lead:leads!inner(telefone), conexao:conexoes!inner(id, conta_id, evolution_url, instancia)')
      .eq('id', msg.conversa_id)
      .eq('conta_id', contaId)
      .single(),
  );

  let resultado: ResultadoEnvio;
  try {
    const provedor = await provedorDaConexao(deps, conversa.conexao);
    const numero = conversa.lead.telefone;
    if (msg.tipo === 'texto') {
      // O banco guarda o texto sem o prefixo; a assinatura vai só no que sai para o WhatsApp.
      resultado = await provedor.enviarTexto(numero, aplicarAssinatura(msg.assinatura, msg.texto ?? '') ?? '');
    } else {
      if (!msg.midia_path) throw new Error('Mensagem de mídia sem arquivo.');
      const base64 = (conteudo ?? (await baixarMidiaStorage(deps, msg.midia_path))).toString('base64');
      if (msg.tipo === 'audio') {
        resultado = await provedor.enviarAudio(numero, base64);
      } else if (msg.tipo === 'imagem' || msg.tipo === 'video' || msg.tipo === 'documento') {
        resultado = await provedor.enviarMidia(numero, {
          tipo: msg.tipo,
          base64,
          mime: mimeAceito(msg.midia_mime),
          nomeArquivo: msg.midia_nome ?? msg.midia_path.split('/').pop()!,
          legenda: aplicarAssinatura(msg.assinatura, msg.texto),
        });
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
