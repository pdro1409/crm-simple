import { fetch as fetchUndici } from 'undici';
import type { Deps } from './deps.js';
import { podeVerConversa, type MembroComAcesso } from './acesso.js';
import { ok, type Linha } from './db/cliente.js';
import { ErroApi, naoEncontrado } from './erros.js';
import { reduzirFotoLead } from './imagem.js';
import { mimeBase } from './midia.js';
import { provedorDaConexao } from './whatsapp/conexao.js';
import { lerBytesLimitado, type FetchEvolution } from './whatsapp/evolution.js';
import { ErroProvedor } from './whatsapp/provedor.js';
import { agentFixo, ErroUrlInsegura, resolverUrlSegura, type EnderecoResolvido } from './whatsapp/url-segura.js';

export const BUCKET_FOTOS = 'fotos-leads';
/** Teto do download no CDN (o bucket aceita até 2 MB; o que sobe é o WebP de 256 px, bem menor). */
export const LIMITE_FOTO = 2 * 1024 * 1024;
/** Foto buscada há mais que isso é buscada de novo na próxima mensagem do lead (no máximo 1 vez a cada 24 h). */
export const VALIDADE_FOTO_MS = 24 * 60 * 60 * 1000;
const TIMEOUT_FOTO_MS = 15_000;
const MIME_WEBP = 'image/webp';

/** Content-types aceitos no download. */
const MIMES_FOTO = new Set(['image/jpeg', 'image/png', 'image/webp']);
/** CDN de onde a Evolution devolve a foto de perfil (pps.whatsapp.net, mmg.whatsapp.net…). */
const SUFIXOS_PERMITIDOS = ['.whatsapp.net'];

type Conexao = Pick<Linha<'conexoes'>, 'id' | 'conta_id' | 'evolution_url' | 'instancia'>;
type Lead = Pick<Linha<'leads'>, 'id' | 'conta_id' | 'telefone'>;

/** `{conta_id}/leads/{lead_id}.webp`: cópia nossa, reduzida a 256 px (a URL do WhatsApp expira). */
export function caminhoFoto(contaId: string, leadId: string): string {
  return `${contaId}/leads/${leadId}.webp`;
}

/** Caminho usado antes de 2026-12-09 (`{conta_id}/{lead_id}.jpg`), apagado na próxima busca. */
export function caminhoFotoAntigo(contaId: string, leadId: string): string {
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
 * Busca a foto de perfil na Evolution, reduz para WebP 256 px e grava no bucket e no lead. Sem foto: `foto_path = null`,
 * mas `foto_atualizada_em` anda do mesmo jeito (não tenta de novo a cada mensagem). Devolve o caminho.
 */
export async function atualizarFotoLead(deps: Deps, conexao: Conexao, lead: Lead): Promise<string | null> {
  const provedor = await provedorDaConexao(deps, conexao);
  const urlFoto = await provedor.buscarFotoPerfil(lead.telefone);
  let caminho: string | null = null;
  if (urlFoto) {
    let reduzida: Buffer;
    try {
      const foto = await baixarFoto(deps, urlFoto);
      reduzida = await reduzirFotoLead(foto.dados).catch((e: unknown) => {
        // Imagem que o sharp não lê (ou grande demais): tentar de novo daria o mesmo resultado.
        if (e instanceof ErroApi) throw new ErroProvedor('resposta_invalida', 'A foto do lead não é uma imagem válida.');
        throw e;
      });
    } catch (e) {
      // Falha que se repetiria igual (host fora da lista, tipo, tamanho ou imagem inválida): marca a tentativa,
      // com foto_path inalterado, para não tentar a cada mensagem. Falha de rede, 5xx e timeout não marcam.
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
    caminho = caminhoFoto(lead.conta_id, lead.id);
    const { error } = await deps.supabase.storage
      .from(BUCKET_FOTOS)
      .upload(caminho, reduzida, { contentType: MIME_WEBP, upsert: true });
    if (error) throw new Error(`Falha no upload da foto: ${error.message}`);
  }
  ok(
    await deps.supabase
      .from('leads')
      .update({ foto_path: caminho, foto_atualizada_em: new Date().toISOString() })
      .eq('id', lead.id)
      .eq('conta_id', lead.conta_id),
  );
  // Só depois de `leads.foto_path` apontar para o arquivo certo: se o update falha, o lead continua com uma foto
  // que existe. Com foto nova, sai o caminho antigo ({conta}/{lead}.jpg); sem foto (o contato tirou ou ligou a
  // privacidade), saem os dois.
  const remover = caminho
    ? [caminhoFotoAntigo(lead.conta_id, lead.id)]
    : [caminhoFoto(lead.conta_id, lead.id), caminhoFotoAntigo(lead.conta_id, lead.id)];
  await deps.supabase.storage.from(BUCKET_FOTOS).remove(remover);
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
      .select(
        'responsavel_id, conexao_id, situacao, ultimo_responsavel_id, conexao:conexoes!inner(id, conta_id, evolution_url, instancia)',
      )
      .eq('lead_id', leadId)
      .eq('conta_id', contaId)
      .order('ultima_mensagem_em', { ascending: false, nullsFirst: false })
      .order('criado_em', { ascending: false }),
  );
  const visivel = conversas.find((c) => podeVerConversa(membro, c));
  if (!visivel) throw naoEncontrado('O lead não tem conversa com uma conexão.');
  return visivel.conexao;
}
