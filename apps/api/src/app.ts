import cors from 'cors';
import express, { type ErrorRequestHandler, type Request, type RequestHandler, type Response } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import multer from 'multer';
import { autenticar, exigirMembro } from './auth.js';
import { LIMITES_PADRAO, type Deps, type Limites } from './deps.js';
import { ErroApi } from './erros.js';
import { IA_DESLIGADA } from './ia/provedores.js';
import { LIMITES_IA_PADRAO, type LimitesIa } from './ia/uso.js';
import { descreverErro, logConsole } from './log.js';
import { rotasAgendadas } from './rotas/agendadas.js';
import { rotasAtendimentos } from './rotas/atendimentos.js';
import { rotasAutomacoes } from './rotas/automacoes.js';
import { rotasCardNegocio } from './rotas/card-negocio.js';
import { rotasImportacaoAutomacoes } from './rotas/automacoes-importacao.js';
import { rotasCargos } from './rotas/cargos.js';
import { rotasConexoes } from './rotas/conexoes.js';
import { rotasContas } from './rotas/contas.js';
import { rotasConversas } from './rotas/conversas.js';
import { rotasFichaLead } from './rotas/ficha-lead.js';
import { rotasFigurinhas } from './rotas/figurinhas.js';
import { rotasForaHorario } from './rotas/fora-horario.js';
import { rotasFunilCampos } from './rotas/funil-campos.js';
import { rotasFunis } from './rotas/funis.js';
import { rotasIa } from './rotas/ia.js';
import { rotasLeads } from './rotas/leads.js';
import { rotasNegocios } from './rotas/negocios.js';
import { rotasProdutos } from './rotas/produtos.js';
import { rotasTags } from './rotas/tags.js';
import { rotasWebhook } from './rotas/webhook.js';
import { ErroProvedor } from './whatsapp/provedor.js';

type Opcionais = 'log' | 'agendar' | 'urlSegura' | 'limites' | 'ia' | 'limitesIa';
export type DepsApp = Omit<Deps, Opcionais> &
  Partial<Pick<Deps, 'log' | 'agendar' | 'urlSegura' | 'ia'>> & {
    /** Sobrescreve os limites de IA (testes). */
    limitesIa?: Partial<LimitesIa>;
    /** Sobrescreve limites (testes); `false` desliga todos. */
    limites?: Partial<Limites> | false;
  };

const MINUTO = 60_000;
const HORA = 60 * MINUTO;

const ipDe = (req: Request) => ipKeyGenerator(req.ip ?? '');
const chaveUsuario = (req: Request, res: Response) => res.locals.usuario?.id ?? ipDe(req);
const chaveConta = (req: Request, res: Response) =>
  res.locals.membro?.contaId ? `conta:${res.locals.membro.contaId}` : chaveUsuario(req, res);

/** Monta um limitador; `null` vira um middleware que não faz nada. */
function limitador(
  limite: number | null,
  janelaMs: number,
  chave: (req: Request, res: Response) => string,
  extra: Partial<Parameters<typeof rateLimit>[0]> = {},
): RequestHandler {
  if (limite === null) return (_req, _res, next) => next();
  return rateLimit({
    windowMs: janelaMs,
    limit: limite,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: chave,
    handler: (_req, _res, next) =>
      next(new ErroApi(429, 'muitas_requisicoes', 'Muitas requisições. Aguarde um pouco e tente de novo.')),
    ...extra,
  });
}

/** Completa as dependências opcionais (log, agendador, checagem de URL, limites). */
export function montarDeps(entrada: DepsApp): Deps {
  const log = entrada.log ?? logConsole;
  const limites: Limites =
    entrada.limites === false
      ? (Object.fromEntries(Object.keys(LIMITES_PADRAO).map((k) => [k, null])) as unknown as Limites)
      : { ...LIMITES_PADRAO, ...entrada.limites };
  return {
    ...entrada,
    log,
    agendar:
      entrada.agendar ??
      ((tarefa) => {
        void tarefa().catch((e) => log.error('tarefa em segundo plano falhou', descreverErro(e)));
      }),
    urlSegura: entrada.urlSegura ?? { permitirPrivada: false },
    limites,
    ia: entrada.ia ?? IA_DESLIGADA,
    limitesIa: { ...LIMITES_IA_PADRAO, ...entrada.limitesIa },
  };
}

export function criarApp(entrada: DepsApp) {
  const deps = montarDeps(entrada);
  const limites = deps.limites;

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet());

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.use('/webhooks', limitador(limites.webhookPorMinuto, MINUTO, ipDe), rotasWebhook(deps));

  const api = express.Router();
  api.use(cors({ origin: deps.config.webOrigin, credentials: false, maxAge: 600 }));
  // Antes da autenticação: só conta as respostas 401, por IP (freia token inválido sem punir NAT).
  api.use(
    limitador(limites.falhasAuthPorMinuto, MINUTO, ipDe, {
      skipSuccessfulRequests: true,
      requestWasSuccessful: (_req, res) => res.statusCode !== 401,
    }),
  );
  api.use(express.json({ limit: '1mb' }));
  api.use(autenticar(deps));
  api.use(limitador(limites.apiPorMinuto, MINUTO, chaveUsuario));
  api.use('/convites', limitador(limites.convitesPorHora, HORA, chaveConta));
  const limiteConexoes = limitador(limites.conexoesPorHora, HORA, chaveConta);
  api.post('/conexoes', limiteConexoes);
  api.patch('/conexoes/:id', limiteConexoes);
  const limiteMidia = limitador(limites.midiaPorMinuto, MINUTO, chaveUsuario);
  api.post('/conversas/:id/midia', limiteMidia);
  api.post('/conversas/:id/figurinha', limiteMidia);
  api.use('/figurinhas/favoritas', limitador(limites.favoritasPorMinuto, MINUTO, chaveUsuario));
  api.post('/automacoes/midia', limiteMidia);
  api.post('/eu/foto', limiteMidia);
  api.post('/negocios/:id/arquivos', limiteMidia);
  api.post('/negocios/:id/arquivos/da-mensagem', limiteMidia);
  api.post('/leads/:id/foto/atualizar', limitador(limites.fotoPorMinuto, MINUTO, chaveUsuario));
  // Dashboard: consulta pesada (até 366 dias de mensagens e negócios); limite próprio por usuário.
  api.get('/dashboard', limitador(limites.dashboardPorMinuto, MINUTO, chaveUsuario));
  // Importar automações: ler e gravar um arquivo de até 900 KB é caro; limite próprio por conta.
  const limiteImportacao = limitador(limites.importacaoPorMinuto, MINUTO, chaveConta);
  api.post('/automacoes/importar', limiteImportacao);
  api.post('/automacoes/importar/analisar', limiteImportacao);
  // Revelar o documento e buscar por documento: limites próprios, para não virar varredura de CPFs. A busca
  // tem contador separado: buscar (o web guarda o resultado por termo na sessão) não gasta o do revelar.
  const limiteDocumento = limitador(limites.documentoPorMinuto, MINUTO, chaveUsuario);
  api.post('/leads/:id/documento/revelar', limiteDocumento);
  api.post('/leads/busca-documento', limitador(limites.buscaDocumentoPorMinuto, MINUTO, chaveUsuario));
  // Gravar o documento também conta (mesmo contador): senão o 409 documento_duplicado viraria um oráculo de CPFs.
  api.patch('/leads/:id', (req, res, next) => {
    const corpo: unknown = req.body;
    if (corpo && typeof corpo === 'object' && 'documento' in corpo) {
      limiteDocumento(req, res, next);
      return;
    }
    next();
  });
  api.post('/leads/:id/conversas', limitador(limites.iniciarConversaPorMinuto, MINUTO, chaveUsuario));
  api.post('/mensagens/:id/reacao', limitador(limites.reacaoPorMinuto, MINUTO, chaveUsuario));
  api.post('/conversas/:id/notas', limitador(limites.notasPorMinuto, MINUTO, chaveUsuario));
  const limiteAgendadas = limitador(limites.agendadasPorMinuto, MINUTO, chaveUsuario);
  api.post('/conversas/:id/agendadas', limiteAgendadas);
  api.post('/agendadas/:id/enviar-agora', limiteAgendadas);
  // Disparo manual: cada um vira um evento e, depois, mensagens; limite próprio por usuário e por conta.
  api.post(
    '/leads/:id/automacoes/:automacaoId/disparar',
    limitador(limites.disparosPorMinutoUsuario, MINUTO, chaveUsuario),
    limitador(limites.disparosPorMinutoConta, MINUTO, chaveConta),
  );
  api.use(rotasContas(deps));
  api.use(exigirMembro);
  api.use(rotasCargos(deps));
  api.use(rotasConexoes(deps));
  api.use(rotasConversas(deps));
  api.use(rotasAtendimentos(deps));
  api.use(rotasFigurinhas(deps));
  api.use(rotasAgendadas(deps));
  api.use(rotasFichaLead(deps));
  api.use(rotasLeads(deps));
  api.use(rotasNegocios(deps));
  api.use(rotasCardNegocio(deps));
  api.use(rotasProdutos(deps));
  api.use(rotasFunilCampos(deps));
  api.use(rotasTags(deps));
  api.use(rotasFunis(deps));
  api.use(rotasImportacaoAutomacoes(deps));
  api.use(rotasAutomacoes(deps));
  api.use(rotasForaHorario(deps));
  api.use(rotasIa(deps));
  app.use('/api', api);

  app.use((_req, _res, next) => next(new ErroApi(404, 'rota_inexistente', 'Rota não encontrada.')));
  app.use(tratarErro(deps));
  return app;
}

function tratarErro(deps: Deps): ErrorRequestHandler {
  return (err, req, res, _next) => {
    let e: ErroApi;
    if (err instanceof ErroApi) {
      e = err;
    } else if (err instanceof ErroProvedor) {
      e =
        err.tipo === 'url_bloqueada'
          ? new ErroApi(422, 'url_nao_permitida', err.message)
          : new ErroApi(502, 'evolution_erro', err.message);
    } else if (err instanceof multer.MulterError) {
      e =
        err.code === 'LIMIT_FILE_SIZE'
          ? new ErroApi(413, 'arquivo_grande', 'O arquivo passa do limite de 50 MB.')
          : new ErroApi(422, 'upload_invalido', 'Upload inválido.');
    } else if (err?.type === 'entity.too.large') {
      e = new ErroApi(413, 'corpo_grande', 'Corpo da requisição grande demais.');
    } else if (err?.type === 'request.aborted') {
      e = new ErroApi(400, 'requisicao_abortada', 'Requisição interrompida.');
    } else if (err?.type === 'entity.parse.failed') {
      e = new ErroApi(400, 'json_invalido', 'JSON inválido.');
    } else {
      e = new ErroApi(500, 'erro_interno', 'Erro interno.');
    }
    if (e.status >= 500) {
      // Só o caminho, sem query string (o webhook pode levar o token na query). descreverErro inclui
      // code e message do Postgres quando a causa vem do banco; nunca token, apikey ou base64.
      deps.log.error('erro na requisição', { metodo: req.method, rota: req.path, ...descreverErro(err) });
    }
    if (res.headersSent) return;
    res.status(e.status).json({ erro: { codigo: e.codigo, mensagem: e.message }, ...e.extra });
  };
}
