import { fetch as fetchUndici } from 'undici';
import type { Deps } from './deps.js';
import { podeVerConversa, type MembroComAcesso } from './acesso.js';
import { ok, type Linha } from './db/cliente.js';
import { naoEncontrado } from './erros.js';
import { mimeBase } from './midia.js';
import { provedorDaConexao } from './whatsapp/conexao.js';
import { lerBytesLimitado, type FetchEvolution } from './whatsapp/evolution.js';
import { ErroProvedor } from './whatsapp/provedor.js';
import { agentFixo, ErroUrlInsegura, resolverUrlSegura, type EnderecoResolvido } from './whatsapp/url-segura.js';

export const BUCKET_FOTOS = 'fotos-leads';
/** Mesmo limite do bucket (migration 20261208150000_foto_lead). */
export const LIMITE_FOTO = 2 * 1024 * 1024;
/** Foto mais velha que isso é buscada de novo na próxima mensagem do lead. */
export const VALIDADE_FOTO_MS = 7 * 24 * 60 * 60 * 1000;
const TIMEOUT_FOTO_MS = 15_000;

/** Mesma lista do `allowed_mime_types` do bucket. */
const MIMES_FOTO = new Set(['image/jpeg', 'image/png', 'image/webp']);
/** CDNs de onde a Evolution devolve a foto de perfil. */
const SUFIXOS_PERMITIDOS = ['.whatsapp.net', '.fbcdn.net'];

type Conexao = Pick<Linha<'conexoes'>, 'id' | 'conta_id' | 'evolution_url' | 'instancia'>;
type Lead = Pick<Linha<'leads'>, 'id' | 'conta_id' | 'telefone'>;

/** `{conta_id}/{lead_id}.jpg`. A extensão é fixa; o mime real vai no content-type do objeto. */
export function caminhoFoto(contaId: string, leadId: string): string {
  return `${contaId}/${leadId}.jpg`;
}

/** Só https, porta padrão, sem credenciais e host terminando num CDN permitido. Devolve a URL ou null. */
export function urlFotoPermitida(bruta: string): URL | null {
  let url: URL;
  try {
    url = new URL(bruta);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash) return null;
  const host = url.hostname.toLowerCase();
  return SUFIXOS_PERMITIDOS.some((s) => host.endsWith(s) && host.length > s.length) ? url : null;
}

/** Mime da foto pelo content-type; null se não for jpeg, png ou webp. */
export function mimeFoto(contentType: string | null | undefined): string | null {
  const b = mimeBase(contentType);
  return b && MIMES_FOTO.has(b) ? b : null;
}

/** Baixa a imagem da URL do CDN com a mesma defesa da URL da Evolution: SSRF, IP fixo, sem redirect, teto de tamanho. */
export async function baixarFoto(deps: Deps, bruta: string): Promise<{ dados: Buffer; mime: string }> {
  const url = urlFotoPermitida(bruta);
  if (!url) throw new ErroProvedor('url_bloqueada', 'A URL da foto não é de um host permitido.');
  let endereco: EnderecoResolvido;
  try {
    ({ endereco } = await resolverUrlSegura(url.href, deps.urlSegura, { permitirQuery: true }));
  } catch (e) {
    if (e instanceof ErroUrlInsegura) {
      if (e.dnsFalhou) throw new ErroProvedor('rede', 'Não foi possível resolver o host da foto.');
      throw new ErroProvedor('url_bloqueada', 'A URL da foto não é permitida.');
    }
    throw e;
  }
  const fetchImpl: FetchEvolution = deps.fetchFoto ?? (fetchUndici as unknown as FetchEvolution);
  const dispatcher = agentFixo(endereco);
  try {
    let resp: Awaited<ReturnType<FetchEvolution>>;
    try {
      resp = await fetchImpl(url.href, {
        method: 'GET',
        headers: { accept: 'image/jpeg, image/png, image/webp' },
        signal: AbortSignal.timeout(TIMEOUT_FOTO_MS),
        redirect: 'manual',
        dispatcher,
      });
    } catch {
      throw new ErroProvedor('rede', 'Não foi possível baixar a foto.');
    }
    const descartar = () => resp.body?.cancel().catch(() => {});
    if (!resp.ok) {
      await descartar();
      throw new ErroProvedor('http', `O CDN da foto respondeu ${resp.status}.`, resp.status);
    }
    const mime = mimeFoto(resp.headers.get('content-type'));
    if (!mime) {
      await descartar();
      throw new ErroProvedor('resposta_invalida', 'A foto não é jpeg, png nem webp.');
    }
    const tamanho = Number(resp.headers.get('content-length') ?? NaN);
    if (Number.isFinite(tamanho) && tamanho > LIMITE_FOTO) {
      await descartar();
      throw new ErroProvedor('resposta_grande', 'A foto passa do tamanho permitido.');
    }
    let dados: Buffer;
    try {
      dados = await lerBytesLimitado(resp.body, LIMITE_FOTO);
    } catch (e) {
      if (e instanceof ErroProvedor) throw new ErroProvedor('resposta_grande', 'A foto passa do tamanho permitido.');
      throw new ErroProvedor('rede', 'Não foi possível baixar a foto.');
    }
    if (dados.byteLength === 0) throw new ErroProvedor('resposta_invalida', 'A foto veio vazia.');
    return { dados, mime };
  } finally {
    void dispatcher.close().catch(() => {});
  }
}

/**
 * Busca a foto de perfil na Evolution e grava no bucket e no lead. Sem foto: `foto_path = null`,
 * mas `foto_atualizada_em` anda do mesmo jeito (não tenta de novo a cada mensagem). Devolve o caminho.
 */
export async function atualizarFotoLead(deps: Deps, conexao: Conexao, lead: Lead): Promise<string | null> {
  const provedor = await provedorDaConexao(deps, conexao);
  const urlFoto = await provedor.buscarFotoPerfil(lead.telefone);
  let caminho: string | null = null;
  if (urlFoto) {
    let foto: { dados: Buffer; mime: string };
    try {
      foto = await baixarFoto(deps, urlFoto);
    } catch (e) {
      // Falha que se repetiria igual (host fora da lista, tipo ou tamanho errado): marca a tentativa, com
      // foto_path inalterado, para não tentar a cada mensagem. Falha de rede, 5xx e timeout não marcam.
      if (falhaPermanente(e)) {
        ok(
          await deps.supabase
            .from('leads')
            .update({ foto_atualizada_em: new Date().toISOString() })
            .eq('id', lead.id)
            .eq('conta_id', lead.conta_id),
        );
      }
      throw e;
    }
    const { dados, mime } = foto;
    caminho = caminhoFoto(lead.conta_id, lead.id);
    const { error } = await deps.supabase.storage
      .from(BUCKET_FOTOS)
      .upload(caminho, dados, { contentType: mime, upsert: true });
    if (error) throw new Error(`Falha no upload da foto: ${error.message}`);
  } else {
    // O contato tirou a foto (ou ligou a privacidade): a antiga não fica no bucket.
    await deps.supabase.storage.from(BUCKET_FOTOS).remove([caminhoFoto(lead.conta_id, lead.id)]);
  }
  ok(
    await deps.supabase
      .from('leads')
      .update({ foto_path: caminho, foto_atualizada_em: new Date().toISOString() })
      .eq('id', lead.id)
      .eq('conta_id', lead.conta_id),
  );
  return caminho;
}

/** Falhas do download que não mudam tentando de novo logo depois. */
export function falhaPermanente(e: unknown): boolean {
  return (
    e instanceof ErroProvedor && (e.tipo === 'url_bloqueada' || e.tipo === 'resposta_invalida' || e.tipo === 'resposta_grande')
  );
}

/** Buscas em andamento neste processo, por lead: webhook e botão manual compartilham a mesma. */
const emAndamento = new Map<string, Promise<string | null>>();

export function fotoEmAndamento(leadId: string): boolean {
  return emAndamento.has(leadId);
}

/** atualizarFotoLead deduplicada por lead. */
export function atualizarFotoLeadUnica(deps: Deps, conexao: Conexao, lead: Lead): Promise<string | null> {
  const atual = emAndamento.get(lead.id);
  if (atual) return atual;
  const p = atualizarFotoLead(deps, conexao, lead).finally(() => emAndamento.delete(lead.id));
  emAndamento.set(lead.id, p);
  return p;
}

/** true se o lead nunca teve a foto buscada ou se a última busca passou da validade. */
export function fotoVencida(fotoAtualizadaEm: string | null, agora = Date.now()): boolean {
  if (!fotoAtualizadaEm) return true;
  return agora - new Date(fotoAtualizadaEm).getTime() > VALIDADE_FOTO_MS;
}

/**
 * Conexão da conversa mais recente do lead entre as que o membro vê (para o botão de atualizar).
 * Uma conversa de outra conexão que ele não enxerga não decide por onde a foto é buscada.
 */
export async function conexaoMaisRecenteDoLead(
  deps: Deps,
  membro: MembroComAcesso,
  contaId: string,
  leadId: string,
): Promise<Conexao> {
  const conversas = ok(
    await deps.supabase
      .from('conversas')
      .select('responsavel_id, conexao_id, conexao:conexoes!inner(id, conta_id, evolution_url, instancia)')
      .eq('lead_id', leadId)
      .eq('conta_id', contaId)
      .order('ultima_mensagem_em', { ascending: false, nullsFirst: false })
      .order('criado_em', { ascending: false }),
  );
  const visivel = conversas.find((c) => podeVerConversa(membro, c));
  if (!visivel) throw naoEncontrado('O lead não tem conversa com uma conexão.');
  return visivel.conexao;
}
