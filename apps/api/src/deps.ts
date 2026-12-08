import type { Cripto } from './cripto.js';
import type { Supabase } from './db/cliente.js';
import type { Logger } from './log.js';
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
  /** POST /api/convites, por conta. */
  convitesPorHora: number | null;
  /** POST e PATCH /api/conexoes, por conta. */
  conexoesPorHora: number | null;
  /** POST /api/conversas/:id/midia, por usuário. */
  midiaPorMinuto: number | null;
}

export const LIMITES_PADRAO: Limites = {
  webhookPorMinuto: 600,
  apiPorMinuto: 300,
  falhasAuthPorMinuto: 300,
  convitesPorHora: 20,
  conexoesPorHora: 20,
  midiaPorMinuto: 60,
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
}
