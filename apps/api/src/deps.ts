import type { Cripto } from './cripto.js';
import type { Supabase } from './db/cliente.js';
import type { ServicosIa } from './ia/provedores.js';
import type { LimitesIa } from './ia/uso.js';
import type { Logger } from './log.js';
import type { FetchEvolution } from './whatsapp/evolution.js';
import type { FabricaProvedor } from './whatsapp/provedor.js';
import type { OpcoesUrlSegura } from './whatsapp/url-segura.js';

/** Limites de requisição. `null` desliga aquele limite. */
export interface Limites {
  /** Webhook, por IP. */
  webhookPorMinuto: number | null;
  /** /api/*, por usuário autenticado. */
  apiPorMinuto: number | null;
  /** /api/* que falham na autenticação (401), por IP. */
  falhasAuthPorMinuto: number | null;
  /** /api/convites (convite e reenvio), por conta. */
  convitesPorHora: number | null;
  /** POST e PATCH /api/conexoes, por conta. */
  conexoesPorHora: number | null;
  /** Uploads por usuário: /api/conversas/:id/midia, /figurinha, /api/automacoes/midia e /api/eu/foto (somados). */
  midiaPorMinuto: number | null;
  /** POST e DELETE /api/figurinhas/favoritas, por usuário. (O envio de figurinha conta em midiaPorMinuto.) */
  favoritasPorMinuto: number | null;
  /** POST /api/leads/:id/foto/atualizar, por usuário. */
  fotoPorMinuto: number | null;
  /** POST /api/leads/:id/conversas, por usuário. */
  iniciarConversaPorMinuto: number | null;
  /** POST /api/mensagens/:id/reacao, por usuário. */
  reacaoPorMinuto: number | null;
  /** POST /api/conversas/:id/agendadas e POST /api/agendadas/:id/enviar-agora, por usuário. */
  agendadasPorMinuto: number | null;
  /** POST /api/leads/:id/automacoes/:automacaoId/disparar, por usuário. */
  disparosPorMinutoUsuario: number | null;
  /** POST /api/leads/:id/automacoes/:automacaoId/disparar, por conta. */
  disparosPorMinutoConta: number | null;
  /** POST /api/leads/:id/documento/revelar e PATCH /api/leads/:id com documento, por usuário. */
  documentoPorMinuto: number | null;
  /** POST /api/leads/busca-documento, por usuário (contador próprio: a busca não gasta o do revelar). */
  buscaDocumentoPorMinuto: number | null;
  /** POST /api/conversas/:id/notas (nota interna), por usuário. */
  notasPorMinuto: number | null;
  /** GET /api/dashboard, por usuário (consulta pesada). */
  dashboardPorMinuto: number | null;
  /** POST /api/automacoes/importar e /importar/analisar, por conta (leitura e gravação de arquivo grande). */
  importacaoPorMinuto: number | null;
}

export const LIMITES_PADRAO: Limites = {
  webhookPorMinuto: 600,
  apiPorMinuto: 300,
  falhasAuthPorMinuto: 300,
  convitesPorHora: 20,
  conexoesPorHora: 20,
  midiaPorMinuto: 60,
  favoritasPorMinuto: 30,
  fotoPorMinuto: 10,
  iniciarConversaPorMinuto: 30,
  reacaoPorMinuto: 60,
  agendadasPorMinuto: 30,
  disparosPorMinutoUsuario: 30,
  disparosPorMinutoConta: 120,
  documentoPorMinuto: 30,
  buscaDocumentoPorMinuto: 30,
  notasPorMinuto: 30,
  dashboardPorMinuto: 10,
  importacaoPorMinuto: 10,
};

export interface Deps {
  supabase: Supabase;
  provedor: FabricaProvedor;
  cripto: Cripto;
  config: { apiUrl: string; webOrigin: string };
  log: Logger;
  /** Roda trabalho depois da resposta HTTP (mídia do webhook). Testes injetam uma versão que dá para aguardar. */
  agendar: (tarefa: () => Promise<void>) => void;
  /** Checagem de SSRF da URL da Evolution (resolver de DNS e PERMITIR_URL_PRIVADA). */
  urlSegura: OpcoesUrlSegura;
  limites: Limites;
  /** fetch do download da foto de perfil no CDN do WhatsApp. Padrão: undici. Testes injetam um falso. */
  fetchFoto?: FetchEvolution;
  /** Gemini (texto) e Groq (transcrição). Sem chave, o serviço é null. Testes injetam simulações. */
  ia: ServicosIa;
  /** Limites de uso de IA (contados no banco). */
  limitesIa: LimitesIa;
}
