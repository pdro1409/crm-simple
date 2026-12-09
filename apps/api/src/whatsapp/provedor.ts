export type EstadoConexao = 'conectado' | 'aguardando_qr' | 'desconectado';

export interface QrConexao {
  qrBase64: string | null;
  codigo: string | null;
  pairingCode: string | null;
}

export interface MidiaEnvio {
  tipo: 'imagem' | 'video' | 'documento';
  /** base64 puro, sem prefixo data: */
  base64: string;
  mime: string;
  nomeArquivo: string;
  legenda?: string | null;
}

/** Mensagem que recebe a reação: a conversa (telefone), quem mandou e o id no WhatsApp. */
export interface AlvoReacao {
  numero: string;
  /** true quando a mensagem foi enviada pelo número da conexão (CRM ou celular). */
  fromMe: boolean;
  externoId: string;
}

/**
 * Mensagem citada numa resposta ("Responder" do WhatsApp). O WhatsApp cita pelo id da mensagem;
 * `texto` é o conteúdo mostrado no bloco citado de quem recebe.
 */
export interface Citacao {
  /** externo_id da mensagem citada. */
  externoId: string;
  /** true quando a citada foi enviada pelo número da conexão. */
  fromMe: boolean;
  texto: string;
}

export interface ResultadoEnvio {
  externoId: string | null;
}

export interface MidiaBaixada {
  base64: string;
  mime: string | null;
}

/** Fronteira com o WhatsApp. Hoje só a Evolution v2; a API oficial entra depois. */
export interface ProvedorWhatsApp {
  estado(): Promise<EstadoConexao>;
  qr(): Promise<QrConexao>;
  desconectar(): Promise<void>;
  /** Aponta o webhook da instância para `url`, mandando `token` no header x-webhook-token. */
  configurarWebhook(url: string, token: string): Promise<void>;
  enviarTexto(numero: string, texto: string, citacao?: Citacao | null): Promise<ResultadoEnvio>;
  enviarMidia(numero: string, midia: MidiaEnvio, citacao?: Citacao | null): Promise<ResultadoEnvio>;
  enviarAudio(numero: string, base64: string, citacao?: Citacao | null): Promise<ResultadoEnvio>;
  /** Figurinha: WebP (até 512×512 e 100 KB) em base64 puro. */
  enviarFigurinha(numero: string, base64: string, citacao?: Citacao | null): Promise<ResultadoEnvio>;
  /** Reage a uma mensagem; emoji vazio remove a reação. */
  enviarReacao(alvo: AlvoReacao, emoji: string): Promise<void>;
  baixarMidia(mensagemKeyId: string): Promise<MidiaBaixada>;
  /** URL da foto de perfil do contato; null sem foto ou com privacidade ligada. */
  buscarFotoPerfil(numero: string): Promise<string | null>;
}

export interface DadosConexaoProvedor {
  evolutionUrl: string;
  instancia: string;
  token: string;
}

export type FabricaProvedor = (dados: DadosConexaoProvedor) => ProvedorWhatsApp;

export class ErroProvedor extends Error {
  constructor(
    readonly tipo: 'rede' | 'timeout' | 'http' | 'resposta_invalida' | 'resposta_grande' | 'url_bloqueada',
    mensagem: string,
    readonly status?: number,
  ) {
    super(mensagem);
    this.name = 'ErroProvedor';
  }
}
