import { randomBytes, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import request from 'supertest';
import { inject } from 'vitest';
import { criarApp, montarDeps, type DepsApp } from '../src/app.js';
import { criarWorker, type OpcoesWorker } from '../src/automacoes/worker.js';
import type { Deps } from '../src/deps.js';
import { criarCripto } from '../src/cripto.js';
import { criarSupabaseAdmin, type Supabase } from '../src/db/cliente.js';
import { logSilencioso } from '../src/log.js';
import {
  ErroProvedor,
  type AlvoReacao,
  type Citacao,
  type DadosConexaoProvedor,
  type EstadoConexao,
  type MidiaEnvio,
  type ProvedorWhatsApp,
} from '../src/whatsapp/provedor.js';
import type { FetchEvolution } from '../src/whatsapp/evolution.js';
import type { ResolverDns } from '../src/whatsapp/url-segura.js';

/** DNS falso dos testes: hosts de exemplo públicos e um que resolve para rede interna. */
export const resolverTeste: ResolverDns = async (host) => {
  if (host === 'interna.example.test') return [{ address: '10.0.0.5', family: 4 }];
  if (host === 'localhost') return [{ address: '127.0.0.1', family: 4 }];
  if (host.endsWith('.example.test')) return [{ address: '93.184.216.34', family: 4 }];
  if (host.endsWith('.whatsapp.net') || host.endsWith('.fbcdn.net')) return [{ address: '157.240.1.1', family: 4 }];
  throw new Error('ENOTFOUND');
};

/** Fake do provedor: registra chamadas e permite simular falhas. */
export class ProvedorFake implements ProvedorWhatsApp {
  estadoAtual: EstadoConexao = 'conectado';
  falharEstado = false;
  falharEnvio = false;
  /** Tipo de ErroProvedor usado quando falharEnvio está ligado. */
  tipoFalha: ErroProvedor['tipo'] = 'http';
  webhookUrl: string | null = null;
  webhookToken: string | null = null;
  /** Roda dentro de enviarTexto, antes de devolver o id (simula o eco do webhook chegando antes da confirmação). */
  antesDeConfirmar: ((externoId: string, numero: string, texto: string) => Promise<void>) | null = null;
  /** Resposta de baixarMidia. */
  midiaBaixada = { base64: Buffer.from('audio-falso').toString('base64'), mime: 'audio/ogg; codecs=opus' as string | null };
  falharBaixarMidia = false;
  /** Resposta de buscarFotoPerfil (URL do CDN ou null = sem foto). */
  fotoPerfil: string | null = null;
  fotosBuscadas: string[] = [];
  dados: DadosConexaoProvedor[] = [];
  enviosTexto: { numero: string; texto: string; citacao?: Citacao }[] = [];
  enviosMidia: { numero: string; midia: MidiaEnvio; citacao?: Citacao }[] = [];
  enviosAudio: { numero: string; base64: string; citacao?: Citacao }[] = [];
  enviosFigurinha: { numero: string; base64: string; citacao?: Citacao }[] = [];
  reacoes: { alvo: AlvoReacao; emoji: string }[] = [];
  midiasBaixadas: string[] = [];
  private seq = 0;

  fabrica = (dados: DadosConexaoProvedor): ProvedorWhatsApp => {
    this.dados.push(dados);
    return this;
  };

  private proximoId() {
    if (this.falharEnvio) {
      if (this.tipoFalha === 'timeout') throw new ErroProvedor('timeout', 'A Evolution não respondeu a tempo.');
      throw new ErroProvedor('http', 'A Evolution respondeu 500.', 500);
    }
    return { externoId: `FAKE-${randomUUID()}-${++this.seq}` };
  }

  async estado() {
    if (this.falharEstado) throw new ErroProvedor('rede', 'Não foi possível falar com a Evolution.');
    return this.estadoAtual;
  }
  async qr() {
    return { qrBase64: 'data:image/png;base64,AAAA', codigo: 'codigo-qr', pairingCode: 'ABCD1234' };
  }
  async desconectar() {
    this.estadoAtual = 'desconectado';
  }
  async configurarWebhook(url: string, token: string) {
    this.webhookUrl = url;
    this.webhookToken = token;
  }
  async enviarTexto(numero: string, texto: string, citacao?: Citacao | null) {
    const r = this.proximoId();
    this.enviosTexto.push({ numero, texto, ...(citacao ? { citacao } : {}) });
    if (this.antesDeConfirmar && r.externoId) await this.antesDeConfirmar(r.externoId, numero, texto);
    return r;
  }
  async enviarMidia(numero: string, midia: MidiaEnvio, citacao?: Citacao | null) {
    const r = this.proximoId();
    this.enviosMidia.push({ numero, midia, ...(citacao ? { citacao } : {}) });
    return r;
  }
  async enviarAudio(numero: string, base64: string, citacao?: Citacao | null) {
    const r = this.proximoId();
    this.enviosAudio.push({ numero, base64, ...(citacao ? { citacao } : {}) });
    return r;
  }
  async enviarFigurinha(numero: string, base64: string, citacao?: Citacao | null) {
    const r = this.proximoId();
    this.enviosFigurinha.push({ numero, base64, ...(citacao ? { citacao } : {}) });
    return r;
  }
  async enviarReacao(alvo: AlvoReacao, emoji: string) {
    if (this.falharEnvio) throw new ErroProvedor('http', 'A Evolution respondeu 500.', 500);
    this.reacoes.push({ alvo, emoji });
  }
  async baixarMidia(id: string) {
    this.midiasBaixadas.push(id);
    if (this.falharBaixarMidia) throw new ErroProvedor('rede', 'Não foi possível falar com a Evolution.');
    return { ...this.midiaBaixada };
  }
  async buscarFotoPerfil(numero: string) {
    this.fotosBuscadas.push(numero);
    return this.fotoPerfil;
  }
}

/** JPEG de verdade (64×48), porque a foto passa pelo sharp antes de subir. */
export const JPEG_TESTE = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#3366cc' } })
  .jpeg()
  .toBuffer();

/** fetch falso do CDN da foto: registra as URLs e devolve a imagem configurada. */
export class CdnFotoFake {
  urls: string[] = [];
  contentType = 'image/jpeg';
  corpo: Buffer = JPEG_TESTE;
  status = 200;
  fetch: FetchEvolution = async (url) => {
    this.urls.push(url);
    return new Response(new Uint8Array(this.corpo), { status: this.status, headers: { 'content-type': this.contentType } });
  };
}

export interface Usuario {
  id: string;
  email: string;
  jwt: string;
}

/** Ambiente de um teste: app com fake, cliente admin e limpeza do que foi criado. */
export class Ambiente {
  readonly admin: Supabase;
  readonly fake = new ProvedorFake();
  readonly cdn = new CdnFotoFake();
  /** As mesmas dependências do app (para chamar o agendador e o worker direto nos testes). */
  readonly deps: Deps;
  readonly app;
  private pendentes: Promise<void>[] = [];
  private usuarios: string[] = [];
  private contas: string[] = [];
  private readonly url = inject('supabaseUrl');
  private readonly anonKey = inject('supabaseAnonKey');

  constructor(extra: Partial<DepsApp> = {}) {
    this.admin = criarSupabaseAdmin(this.url, inject('supabaseServiceKey'));
    this.deps = montarDeps({
      supabase: this.admin,
      provedor: this.fake.fabrica,
      cripto: criarCripto(randomBytes(32)),
      config: { apiUrl: 'http://api.example.test', webOrigin: 'http://web.example.test' },
      log: logSilencioso,
      agendar: (t) => {
        this.pendentes.push(t());
      },
      urlSegura: { resolver: resolverTeste },
      limites: false,
      fetchFoto: this.cdn.fetch,
      ...extra,
    });
    this.app = criarApp(this.deps);
  }

  /** Worker de automações sobre as mesmas dependências (sem laço: os testes chamam executarVolta). */
  worker(opcoes: OpcoesWorker = {}) {
    return criarWorker(this.deps, opcoes);
  }

  /** Espera o trabalho que o webhook deixou para depois da resposta. */
  async aguardarTarefas() {
    while (this.pendentes.length > 0) {
      const lote = this.pendentes.splice(0);
      await Promise.all(lote);
    }
  }

  async criarUsuario(prefixo = 'usuario'): Promise<Usuario> {
    const email = `${prefixo}-${randomUUID().slice(0, 8)}@example.test`;
    const senha = `senha-de-teste-${randomUUID()}`;
    const { data, error } = await this.admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
    if (error || !data.user) throw error ?? new Error('createUser falhou');
    this.usuarios.push(data.user.id);
    return { id: data.user.id, email, jwt: await this.login(email, senha) };
  }

  async login(email: string, senha: string): Promise<string> {
    const anon = createClient(this.url, this.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await anon.auth.signInWithPassword({ email, password: senha });
    if (error || !data.session) throw error ?? new Error('login falhou');
    return data.session.access_token;
  }

  /** Cliente do Supabase com o JWT do usuário (leitura com RLS, como o front). */
  clienteDe(u: Usuario) {
    return createClient(this.url, this.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${u.jwt}` } },
    });
  }

  registrarUsuario(id: string) {
    this.usuarios.push(id);
  }

  registrarConta(id: string) {
    this.contas.push(id);
  }

  /** Cria usuário + conta (admin) pelo RPC `criar_conta` (service role) e devolve o funil padrão. */
  async criarConta() {
    const admin = await this.criarUsuario('admin');
    const { data: contaId, error } = await this.admin.rpc('criar_conta', {
      p_usuario_id: admin.id,
      p_email: admin.email,
      p_nome_conta: 'Loja Teste',
      p_nome: 'Admin Teste',
    });
    if (error || !contaId) throw error ?? new Error('criar_conta não devolveu a conta');
    this.registrarConta(contaId);
    const { data: funil } = await this.admin
      .from('funis')
      .select('id, etapas(id, nome, posicao, tipo)')
      .eq('conta_id', contaId)
      .order('posicao', { referencedTable: 'etapas' })
      .single();
    return { admin, contaId, funil: funil! };
  }

  /** Cria a conexão pela API (com o fake) e devolve o caminho do webhook com o token. */
  async criarConexao(admin: Usuario, funilEntradaId: string, instancia = `loja-${randomUUID().slice(0, 8)}`) {
    const r = await this.api(admin).post('/api/conexoes').send({
      nome: 'WhatsApp Loja',
      evolutionUrl: 'https://evolution.example.test',
      instancia,
      token: 'token-de-teste-1234',
      funilEntradaId,
    });
    if (r.status !== 201) throw new Error(`criar conexão: ${r.status} ${JSON.stringify(r.body)}`);
    const url = new URL(this.fake.webhookUrl!);
    return {
      conexao: r.body as { id: string; token_final4: string },
      webhook: `${url.pathname}${url.search}`,
      caminho: url.pathname,
      token: this.fake.webhookToken!,
    };
  }

  /** Id do cargo pelo nome (cargos padrão: Administrador, Supervisor, Atendente). */
  async cargoId(contaId: string, nome: string): Promise<string> {
    const { data, error } = await this.admin.from('cargos').select('id').eq('conta_id', contaId).eq('nome', nome).single();
    if (error || !data) throw error ?? new Error(`cargo ${nome} não encontrado`);
    return data.id;
  }

  /** Cria um cargo pelo RPC `salvar_cargo` (sem a checagem de pré-requisito da API). */
  async criarCargo(contaId: string, nome: string, chaves: string[]): Promise<string> {
    const { data, error } = await this.admin.rpc('salvar_cargo', {
      p_conta_id: contaId,
      p_cargo_id: null as unknown as string,
      p_nome: nome,
      p_chaves: chaves,
    });
    if (error || !data) throw error ?? new Error('salvar_cargo não devolveu o cargo');
    return data;
  }

  /**
   * Cria um membro direto no banco (sem convite) e, opcionalmente, dá acesso às conexões.
   * `cargo`: nome de um cargo da conta (padrão Atendente) ou o id dele.
   */
  async criarMembro(contaId: string, cargo = 'Atendente', conexaoIds: string[] = []) {
    const cargoId = /^[0-9a-f-]{36}$/.test(cargo) ? cargo : await this.cargoId(contaId, cargo);
    const u = await this.criarUsuario('membro');
    const { error } = await this.admin
      .from('membros')
      .insert({ conta_id: contaId, usuario_id: u.id, cargo_id: cargoId, nome: 'Membro Teste', email: u.email });
    if (error) throw error;
    if (conexaoIds.length > 0) {
      await this.admin
        .from('usuario_conexoes')
        .insert(conexaoIds.map((c) => ({ conta_id: contaId, usuario_id: u.id, conexao_id: c })));
    }
    return u;
  }

  /** Negócio principal do lead: o aberto mais recente; senão o mais recente. */
  async negocioDoLead(leadId: string): Promise<{ id: string; etapa_id: string; funil_id: string }> {
    const { data, error } = await this.admin
      .from('negocios')
      .select('id, etapa_id, funil_id, criado_em, etapa:etapas!inner(tipo)')
      .eq('lead_id', leadId)
      .order('criado_em', { ascending: false });
    if (error || !data?.length) throw error ?? new Error('lead sem negócio');
    const n = data.find((d) => d.etapa.tipo === 'normal') ?? data[0]!;
    return { id: n.id, etapa_id: n.etapa_id, funil_id: n.funil_id };
  }

  /** Move o negócio principal do lead pela API (POST /api/negocios/:id/mover). */
  async moverNegocioDoLead(u: Usuario, leadId: string, etapaId: string) {
    const negocio = await this.negocioDoLead(leadId);
    return this.api(u).post(`/api/negocios/${negocio.id}/mover`).send({ etapaId });
  }

  async webhook(caminho: string, corpo: unknown, headers: Record<string, string> = {}) {
    const r = await request(this.app).post(caminho).set(headers).send(corpo as object);
    await this.aguardarTarefas();
    return r;
  }

  api(u: Usuario) {
    const app = this.app;
    const auth = { Authorization: `Bearer ${u.jwt}` };
    return {
      get: (p: string) => request(app).get(p).set(auth),
      post: (p: string) => request(app).post(p).set(auth),
      put: (p: string) => request(app).put(p).set(auth),
      patch: (p: string) => request(app).patch(p).set(auth),
      delete: (p: string) => request(app).delete(p).set(auth),
    };
  }

  async limpar() {
    await this.aguardarTarefas().catch(() => {});
    for (const contaId of this.contas) {
      const { data: arquivos } = await this.admin.from('mensagens').select('midia_path').eq('conta_id', contaId);
      const { data: agendadas } = await this.admin.from('mensagens_agendadas').select('midia_path').eq('conta_id', contaId);
      const caminhos = [...(arquivos ?? []), ...(agendadas ?? [])]
        .map((a) => a.midia_path)
        .filter((p): p is string => !!p);
      if (caminhos.length > 0) await this.admin.storage.from('midias').remove(caminhos);
      const { data: fotos } = await this.admin.from('leads').select('foto_path').eq('conta_id', contaId);
      const caminhosFotos = (fotos ?? []).map((f) => f.foto_path).filter((p): p is string => !!p);
      if (caminhosFotos.length > 0) await this.admin.storage.from('fotos-leads').remove(caminhosFotos);
      const { data: avatares } = await this.admin.storage.from('avatares').list(`${contaId}/avatares`);
      if (avatares?.length) await this.admin.storage.from('avatares').remove(avatares.map((a) => `${contaId}/avatares/${a.name}`));
      const { data: favoritas } = await this.admin.storage.from('midias').list(`${contaId}/figurinhas`);
      if (favoritas?.length) await this.admin.storage.from('midias').remove(favoritas.map((a) => `${contaId}/figurinhas/${a.name}`));
      const { data: doFluxo } = await this.admin.storage.from('midias').list(`${contaId}/automacoes`);
      if (doFluxo?.length) await this.admin.storage.from('midias').remove(doFluxo.map((a) => `${contaId}/automacoes/${a.name}`));
      const { data: doNegocio } = await this.admin.from('negocio_arquivos').select('path').eq('conta_id', contaId);
      if (doNegocio?.length) await this.admin.storage.from('negocios').remove(doNegocio.map((a) => a.path));
      await this.admin.from('contas').delete().eq('id', contaId);
    }
    for (const id of this.usuarios) await this.admin.auth.admin.deleteUser(id);
  }
}

export function mensagemTexto(numero: string, texto: string, extra: { id?: string; pushName?: string; fromMe?: boolean } = {}) {
  return {
    event: 'messages.upsert',
    data: {
      key: { remoteJid: `${numero}@s.whatsapp.net`, fromMe: extra.fromMe ?? false, id: extra.id ?? `MSG-${randomUUID()}` },
      pushName: extra.pushName ?? 'Cliente Teste',
      message: { conversation: texto },
      messageType: 'conversation',
      messageTimestamp: Math.floor(Date.now() / 1000),
    },
  };
}
