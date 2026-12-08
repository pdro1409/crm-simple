# Plano — Fundação do CRM de mensagens

Frente `fundacao`. CRM de atendimento por WhatsApp inspirado no DataCrazy.
Primeiras telas: **Conexão**, **Mensagens (inbox)** e **Funil**, mais **tags** no lead.

## Stack

- Monorepo pnpm: `apps/api` (Node 22+ / Express / TypeScript → Heroku) e `apps/web` (React + Vite + TypeScript + Tailwind + shadcn/ui → Vercel).
- Supabase: Postgres, Auth (e-mail e senha, convite), Realtime e Storage (buckets privados `midias` e `fotos-leads`).
- WhatsApp: **Evolution API v2 do próprio cliente**. O CRM não hospeda a Evolution.

## Decisões

### Acesso a dados (modelo híbrido)
- O front **só lê** direto do Supabase (`select` com RLS) e assina o Realtime.
- **Toda escrita** passa pelo Express, que valida o JWT do Supabase, checa papel e visibilidade e grava com a service role.
- `authenticated` não tem `insert`/`update`/`delete` em nenhuma tabela.
- CORS da API liberado só para a origem do web (`WEB_ORIGIN`).

### Multiempresa
- Todas as tabelas têm `conta_id`. Na v1, um usuário pertence a **uma** conta (`membros.usuario_id` único).
- **Sem cadastro público** (`auth.enable_signup = false`, local e remoto). Empresa nova é criada pelo comando interno `pnpm --filter api criar-conta --empresa … --nome … --email … [--senha …]` (no Heroku, `node apps/api/dist/scripts/criar-conta.js …`). Ele cria o usuário no Auth (convite por e-mail; ou `createUser` confirmado com `--senha`, só para teste), chama o RPC `criar_conta` (conta, membro `admin` e funil padrão "Atendimento" com as etapas Novo, Em atendimento, Ganho (`ganho`) e Perdido (`perdido`)) e recusa e-mail que já é membro de alguma conta. E-mail já existente no Auth sem conta: usa esse usuário. Passo a passo em `docs/deploy.md`.
- Convite: o admin convida por e-mail (`auth.admin.inviteUserByEmail`) com o papel `admin` ou `atendente`. O atendente novo recebe acesso a todas as conexões existentes, com o perfil Atendente (e uma conexão nova dá esse perfil a todos os membros).
  - Se o e-mail já tem cadastro ou já é de outra conta, a resposta é a mesma (409, "Não foi possível convidar este e-mail."), para não revelar quem usa o sistema. Já ser membro da própria conta tem mensagem própria.
  - Status do membro (`GET /api/membros`): `ativo` se o usuário já entrou alguma vez (`last_sign_in_at` no Auth), senão `pendente`. O admin pode reenviar o convite de um membro pendente da própria conta.

### Conexão (Evolution do cliente)
- O cliente informa: nome, **URL da Evolution**, **nome da instância**, **token da instância** e o funil de entrada.
- O token é guardado cifrado (AES-256-GCM, chave `CRYPTO_KEY` só no Heroku) em `conexao_segredos`, tabela sem policy para `authenticated`. O front só vê os 4 últimos caracteres (`token_final4`).
- Ao salvar, o Express confere a URL (SSRF, abaixo), recusa a instância já ligada a outra conexão (mesma URL sem diferenciar maiúsculas + mesma instância, em qualquer conta: 409 "Esta instância já está ligada a outra conexão.", também pelo índice único `conexoes_instancia_unica`), testa `connectionState` e **sobrescreve o webhook** da instância para `POST {API_URL}/webhooks/evolution/:conexaoId?token=<segredo>`, com `headers: { 'x-webhook-token': <segredo> }` e `base64: false`. O hash SHA-256 do segredo fica em `conexao_segredos.webhook_token_hash`.
- Token do webhook: a API aceita pelo header `x-webhook-token` **ou** pela query `?token=` (reserva, porque algumas versões da Evolution ignoram `headers`). **Risco aceito:** o token na query aparece no log do router do Heroku (que registra o caminho com a query). O log da própria API nunca registra a query.
- **SSRF**: a URL da Evolution só pode ser `http`/`https`, sem usuário/senha, query ou fragmento. O host é resolvido (`dns.promises.lookup`, `all: true`) e a chamada é recusada se **qualquer** IP for loopback, RFC1918, link-local (169.254/16, fe80::/10), CGNAT (100.64/10), 0/8, ULA (fc00::/7), multicast, reservado ou IPv4-mapped privado. O `fetch` usa um `undici.Agent` com `connect.lookup` fixo no IP validado (contra DNS rebinding) e `redirect: 'manual'` (3xx é erro). Vale em toda chamada (POST/PATCH de conexão, envio, download de mídia, QR, sincronizar, desconectar). `PERMITIR_URL_PRIVADA=1` desliga só a checagem de IP, para dev e teste; nunca em produção.
- Respostas da Evolution têm teto: 1 MB nas chamadas de controle e 30 MB no `getBase64FromMediaMessage`. Passou, a leitura é abortada com erro.
- A tela mostra o status (`conectado` / `aguardando_qr` / `desconectado`) em tempo real, o QR (quando está desconectada) e as ações reconectar, desconectar e excluir.
- O provedor fica atrás de uma interface (`ProvedorWhatsApp`), para a API oficial poder entrar depois.

### Lead, conversa e funil
- Lead = telefone normalizado (só dígitos, celular BR sempre com o nono dígito) **por conta**: `unique (conta_id, telefone)`.
- Conversa = lead + conexão: `unique (lead_id, conexao_id)`.
- Grupos (`@g.us`), status e broadcast são ignorados.
- Mensagem `fromMe` (enviada pelo celular): é gravada com `origem = 'celular'`, mas **não cria lead nem move**. Se o lead não existe, é descartada.
- Vários funis por conta, uma posição por lead (`leads.etapa_id` + `leads.funil_id`).
- **Etapa de entrada** = a etapa de menor `posicao` do funil de entrada da conexão.
- Etapa final = `tipo in ('ganho','perdido')`.
- **Regra central**, na função SQL `registrar_mensagem_recebida` (atômica e idempotente por `externo_id`):
  - lead novo → é criado na etapa de entrada da conexão (`lead_movimentos.motivo = 'entrada'`);
  - lead numa etapa final manda mensagem → volta para a etapa de entrada da conexão (`motivo = 'reentrada_automatica'`);
  - lead numa etapa `normal` → não se move.
- Movimento manual: `mover_lead`, com `motivo = 'manual'`.
- Toda função SQL de escrita recebe `p_conta_id` e confere que o objeto é da conta (defesa contra IDOR na API).
- Funções que escrevem em lead, conversa ou mensagem travam na mesma ordem (advisory lock por conta+telefone → lead → conversa), para não haver deadlock entre webhook e envio.
- Envio: `registrar_mensagem_enviada` → provedor → `confirmar_envio` (grava `externo_id` e funde o eco `fromMe` que tenha chegado antes) ou `falhar_envio`.
  - Timeout do provedor **não** marca `falhou`: a mensagem fica `pendente` (a Evolution pode ter enviado). A reconciliação vem pelo eco e pelo status do webhook; se nada chegar, o atendente pode reenviar depois de 2 minutos.
- `leads` guarda só `ultima_mensagem_em`. A prévia fica em `conversas`, para o atendente não ler trecho de conversa que não pode ver.

### Visibilidade (RLS) e permissões por número
- **Admin** vê tudo da conta e tem todas as permissões em todos os números.
- Permissões por usuário e por conexão, em `usuario_conexoes` (migration `20261208160000_permissoes_conexao.sql`). O admin configura em Conexões › "Usuários com acesso":

| Permissão | Coluna | Libera |
|---|---|---|
| Ver conversas | existência da linha | ver e responder as conversas do número que são dele ou estão sem responsável |
| Ver todas as conversas | `ver_todas` | ver também as conversas do número atribuídas a outros |
| Iniciar conversa | `iniciar_conversa` | mandar a primeira mensagem por esse número para um lead que ainda não tem conversa nele |
| Transferir | `transferir` | passar conversas desse número para outra pessoa |

  - Na tela, a escolha é por **perfil**: Atendente (só ver), Supervisor (ver todas + transferir + iniciar) ou Personalizado (caixas). O perfil é derivado das flags (tudo desligado = Atendente, tudo ligado = Supervisor).
- **Atendente** vê uma conversa se é o responsável, **ou** se tem a linha da conexão e (a conversa está sem responsável **ou** a linha tem `ver_todas`).
- Lead visível = admin, ou ao menos uma conversa do lead visível.
- Funções: `pode_ver_conversa(conversa_id)` e `pode_ver_lead(lead_id)`. Valem para `conversas`, `mensagens`, `leads`, `lead_movimentos`, `lead_tags` e os storages `midias` e `fotos-leads`. A API espelha a regra em `src/acesso.ts` (`podeVerConversa`, `podeIniciar`, `podeTransferir`).
- Responder uma conversa sem responsável torna quem respondeu o responsável. Assumir: qualquer um que vê a conversa sem responsável. Transferir: admin, o responsável atual ou quem tem `transferir` na conexão; o destino precisa ter a linha da conexão ou ser admin.
- **Iniciar conversa** por outro número: `POST /api/leads/:id/conversas` exige o lead visível, `podeIniciar` (admin ou `iniciar_conversa`) e a conexão `conectado`. Chama `iniciar_conversa` (SQL, só service role; mesma ordem de travas; idempotente; cria com `responsavel_id` = quem iniciou). A primeira mensagem vai depois pela rota normal de envio. No chat, o seletor de número lista: a conversa do lead em cada número (se visível); números sem conversa onde o usuário pode iniciar e que estão conectados; os desconectados aparecem desabilitados com o motivo; números sem permissão não aparecem.

### Mensagens
- Recebe: texto, imagem, áudio, vídeo e documento (a mídia vai para o Storage em `midias/{conta_id}/{conversa_id}/{uuid}.{ext}`).
  - Figurinha, localização, contato e enquete viram `nao_suportada` com o texto "Figurinha", "Localização", "Contato" e "Enquete". Qualquer outro tipo vira `nao_suportada` com "Mensagem não suportada".
  - **Reação não conta como mensagem** (decisão de produto): `reactionMessage`, assim como `protocolMessage`, `senderKeyDistributionMessage`, `editedMessage` e `pollUpdateMessage`, é ignorada — não grava e não reabre o lead.
  - `@lid` sem número alternativo é ignorado com `warn` no log (`conexaoId` e motivo).
- **Webhook síncrono no que importa**: o token é conferido antes de ler o corpo (limite de 25 MB). `registrar_mensagem_recebida`, `atualizar_status_mensagem` e o status da conexão são gravados **antes** da resposta; em erro, a API responde 500 e a Evolution tenta de novo (tudo é idempotente). Só o download (`getBase64FromMediaMessage`, sempre, porque o webhook vem com `base64: false`) e o upload da mídia ficam em segundo plano. Webhook repetido de mensagem ainda sem `midia_path` tenta a mídia de novo. Se a mensagem sumir antes de anexar a mídia, o arquivo enviado é removido. No SIGTERM, a API para de aceitar conexões e espera as mídias pendentes por até 25 s.
- **Mimes de mídia**: lista fechada, a mesma do `allowed_mime_types` do bucket: `image/jpeg`, `image/png`, `image/webp`, `image/gif`, `audio/ogg`, `audio/mpeg`, `audio/mp4`, `audio/aac`, `audio/webm`, `audio/amr`, `video/mp4`, `video/3gpp`, `video/quicktime`, `application/pdf`, `text/plain`, `text/csv`, `application/zip`, doc/docx, xls/xlsx, ppt/pptx e `application/octet-stream`. A extensão do arquivo vem **do mime**, nunca do nome enviado. Mime fora da lista vira `application/octet-stream` com `.bin` (`image/svg+xml` e `text/html` nunca passam). O nome original fica só em `midia_nome`. No upload do atendente, `imagem` exige jpeg, png, webp ou gif. No chat, documento abre como download (URL assinada com `download`).
- Envia: texto, imagem, documento e **áudio gravado no navegador** (enviado como mensagem de voz).
- Status: `pendente` → `enviada` → `entregue` → `lida`, ou `falhou` (com reenvio). Mensagens recebidas ficam como `recebida`.
- Reenvio: só mensagem do CRM (`origem = 'crm'`, `direcao = 'saida'`) com `status = 'falhou'`, ou `pendente` criada há mais de 2 minutos. Nos outros casos, 409.
- `conversas.nao_lidas` aumenta a cada mensagem recebida e zera com `POST /api/conversas/:id/lida`.
- Sem status de conversa (aberta/resolvida) na v1. Iniciar conversa só para lead que já existe (por outro número), não para telefone novo.

### Foto do lead
- Colunas `leads.foto_path` (null = sem foto) e `leads.foto_atualizada_em` (última busca, com ou sem foto; null = nunca buscou). Migration `20261208150000_foto_lead.sql`. Entram no Realtime com `leads`.
- Bucket privado `fotos-leads` (2 MB; jpeg, png, webp), caminho `{conta_id}/{lead_id}.jpg` (extensão fixa; o mime real vai no objeto). Leitura: `authenticated` da conta com `pode_ver_lead(lead_id do nome do arquivo)`. O front usa `createSignedUrl('fotos-leads', foto_path)`.
- Busca: `POST /chat/fetchProfilePictureUrl/{instancia}` com `{ number }`; `profilePictureUrl` nulo ou ausente = sem foto (ou privacidade). Sem foto: `foto_path = null`, o arquivo antigo sai do bucket e `foto_atualizada_em = now()`, para não tentar a cada mensagem.
- Download: só `https`, porta padrão, host terminando em `.whatsapp.net` ou `.fbcdn.net`; mesma defesa de SSRF da URL da Evolution (DNS validado, IP fixo, sem redirect), teto de 2 MB e content-type jpeg/png/webp. Upload com `upsert`.
- Quando: no webhook, em segundo plano, para mensagem do lead (não `fromMe`, não repetida) se o lead acabou de ser criado ou `foto_atualizada_em` é nula ou tem mais de 7 dias. Uma busca por lead de cada vez no processo (webhook e botão compartilham). Falha vira `warn` (sem URL nem token). Falha **permanente** (host fora da lista ou IP bloqueado, content-type inválido, tamanho excedido) grava `foto_atualizada_em = now()` com `foto_path` inalterado, para não tentar a cada mensagem. Falha passageira (rede, DNS, 5xx, timeout) não grava e tenta de novo na próxima mensagem.
- Botão "atualizar foto": `POST /api/leads/:id/foto/atualizar`, pela conexão da conversa mais recente do lead.

### Tags
- Pertencem ao lead. Catálogo por conta (`tags`: nome único sem diferenciar maiúsculas, `cor` de uma paleta fixa) e `lead_tags`.
- Qualquer membro cria e aplica uma tag. Renomear, mudar a cor e excluir é só do admin.
- Há filtro por tag no inbox e no funil. Aplicar ou remover tag não gera histórico.

### Funil (tela)
- Kanban por funil, com arrastar e soltar (`dnd-kit`). As colunas carregam 50 leads e têm "carregar mais", em ordem de `ultima_mensagem_em desc`.
- Admin: cria, renomeia e exclui funis e etapas, reordena etapas e marca o `tipo`.
  - Excluir uma etapa com leads exige `moverPara`.
  - Excluir um funil que é entrada de alguma conexão é bloqueado.
  - A primeira etapa precisa ser `normal`. Um trigger diferido em `etapas` garante isso em qualquer escrita.
  - Excluir um funil com leads é bloqueado (409), e é preciso mover os leads antes.
- Sem criação manual de lead.

## Contrato da API (Express)

Todas as rotas `/api/*` exigem `Authorization: Bearer <jwt do Supabase>`. Erros: `{ "erro": { "codigo": "...", "mensagem": "..." } }`.

| Método | Rota | Quem | Corpo / efeito |
|---|---|---|---|
| GET | `/health` | público | `{ ok: true }` |
| GET | `/api/eu` | membro | `{ usuarioId, contaId, papel, nome }` |
| GET | `/api/eu/permissoes` | membro | `[{ conexaoId, verTodas, iniciarConversa, transferir }]` do usuário (admin: todas as conexões, tudo `true`) |
| GET | `/api/membros` | admin | `[{ usuarioId, nome, email, papel, status: 'pendente' \| 'ativo', criadoEm }]` da conta |
| POST | `/api/convites` | admin | `{ email, nome, papel }` |
| POST | `/api/convites/:usuarioId/reenviar` | admin | reenvia o convite de um membro pendente da conta (404 se não é da conta, 409 `convite_ja_aceito` se já entrou, 502 `convite_falhou` genérico) |
| POST | `/api/conexoes` | admin | `{ nome, evolutionUrl, instancia, token, funilEntradaId }` → testa e configura o webhook |
| PATCH | `/api/conexoes/:id` | admin | `{ nome?, funilEntradaId?, evolutionUrl?, instancia?, token? }` (reconfigura o webhook se mudar URL, instância ou token) |
| DELETE | `/api/conexoes/:id` | admin | remove a conexão (bloqueado se tiver conversas: 409) |
| GET | `/api/conexoes/:id/qr` | admin | `{ qrBase64, codigo, pairingCode }` ou `{ conectado: true }` |
| POST | `/api/conexoes/:id/desconectar` | admin | logout da instância |
| POST | `/api/conexoes/:id/sincronizar` | admin | consulta o estado e atualiza `status` |
| PUT | `/api/conexoes/:id/usuarios` | admin | `{ usuarios: [{ usuarioId, verTodas, iniciarConversa, transferir }] }` substitui as linhas da conexão. O formato antigo `{ usuarioIds: [] }` continua aceito (perfil Atendente). |
| POST | `/webhooks/evolution/:conexaoId` (token no header `x-webhook-token` ou em `?token=`) | Evolution | eventos `messages.upsert`, `messages.update`, `connection.update`; 200 depois de gravar, 500 se falhar |
| POST | `/api/conversas/:id/mensagens` | quem vê | `{ texto }` |
| POST | `/api/conversas/:id/midia` | quem vê | multipart `arquivo`, `tipo` (`imagem` \| `documento` \| `audio`), `legenda?` |
| POST | `/api/mensagens/:id/reenviar` | quem vê | `origem = 'crm'` e `falhou`, ou `pendente` há mais de 2 min; senão 409 |
| POST | `/api/conversas/:id/lida` | quem vê | zera `nao_lidas` |
| POST | `/api/conversas/:id/assumir` | quem vê | só se não tem responsável |
| POST | `/api/conversas/:id/transferir` | admin, responsável ou `transferir` na conexão (403 sem) | `{ usuarioId }` (o destino precisa ter acesso à conexão, ou ser admin) |
| PATCH | `/api/leads/:id` | quem vê | `{ nome }` |
| POST | `/api/leads/:id/mover` | quem vê | `{ etapaId }` |
| POST | `/api/leads/:id/tags` | quem vê | `{ tagId }` ou `{ nome, cor }` (cria a tag e aplica) |
| DELETE | `/api/leads/:id/tags/:tagId` | quem vê | |
| POST | `/api/leads/:id/conversas` | quem vê o lead e pode iniciar na conexão | `{ conexaoId }` → `{ conversaId, criada }` (201 criada, 200 já existia). 403 sem permissão, 404 conexão de outra conta, 409 `conexao_desconectada` ("O número está desconectado.") ou `conversa_de_outro` (já existe e é de outra pessoa) |
| POST | `/api/leads/:id/foto/atualizar` | quem vê | busca a foto de novo → `{ fotoPath }` (`string` ou `null`) |
| POST | `/api/tags` | membro | `{ nome, cor }` |
| PATCH | `/api/tags/:id` | admin | `{ nome?, cor? }` |
| DELETE | `/api/tags/:id` | admin | |
| POST | `/api/funis` | admin | `{ nome }` → cria o funil com as etapas padrão |
| PATCH | `/api/funis/:id` | admin | `{ nome }` |
| DELETE | `/api/funis/:id` | admin | 409 se for o funil de entrada de alguma conexão |
| POST | `/api/funis/:id/etapas` | admin | `{ nome, tipo }` (vai para o fim) |
| PUT | `/api/funis/:id/etapas/ordem` | admin | `{ etapaIds: [] }` |
| PATCH | `/api/etapas/:id` | admin | `{ nome?, tipo? }` |
| DELETE | `/api/etapas/:id?moverPara=<etapaId>` | admin | |

### Limites de requisição (`express-rate-limit`, memória do dyno, `trust proxy 1`)

| Escopo | Limite | Chave |
|---|---|---|
| `/webhooks/*` | 600/min | IP |
| `/api/*` | 300/min | usuário (`usuarioId`; sem login, IP) |
| `/api/*` com resposta 401 | 300/min | IP (antes da autenticação) |
| `POST /api/convites` e `POST /api/convites/:usuarioId/reenviar` | 20/hora (somados) | conta |
| `POST`/`PATCH /api/conexoes` | 20/hora | conta |
| `POST /api/conversas/:id/midia` | 60/min | usuário |
| `POST /api/leads/:id/foto/atualizar` | 10/min | usuário |
| `POST /api/leads/:id/conversas` | 30/min | usuário |

Passou do limite: 429 `muitas_requisicoes`. O contador é por processo; com mais de um dyno, o limite efetivo multiplica.

## Variáveis de ambiente

- **API (Heroku)**: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CRYPTO_KEY` (32 bytes em base64), `API_URL` (URL pública da API, usada no webhook), `WEB_ORIGIN`, `PORT`. Só em dev e teste: `PERMITIR_URL_PRIVADA=1` (desliga a checagem de IP da URL da Evolution; nunca em produção).
- **Web (Vercel)**: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL`.

## Riscos a validar com uma instância real

- Os payloads de webhook da Evolution v2 não estão na documentação pública. O adaptador aceita as variações conhecidas (`conversation`/`extendedTextMessage`, `remoteJid` com `@lid` + `remoteJidAlt`/`senderPn`). A mídia é sempre buscada por `getBase64FromMediaMessage`.
- Conferir se a versão do cliente respeita `webhook.headers` (senão, vale o token na query).
- Áudio do navegador (webm/mp4) → mensagem de voz: enviado por `sendWhatsAppAudio`, que na v2 converte com ffmpeg. Se a versão do cliente não converter, a conversão entra na API (`ffmpeg` com buildpack no Heroku).

## Limitações conhecidas

- Realtime: eventos DELETE não passam pela RLS e chegam a qualquer assinante só com a chave primária. Não vaza conteúdo, e o front ignora ids que não conhece.
- O rate limit fica em memória, por processo. Com mais de um dyno, cada um conta separado. Se precisar escalar, mover para Redis.
- Envio com timeout do provedor fica `pendente`. Quando chega o eco `fromMe`, ele se junta à pendente do mesmo tipo e texto dos últimos 10 minutos. O reenvio de uma pendente só é aceito 2 minutos depois da última tentativa (`mensagens.tentado_em`), o que também impede dois reenvios simultâneos.
- Atendente lê `evolution_url` e `instancia` das conexões (o token nunca). Isso foi aceito na v1.
- Iniciar conversa pelo CRM (número que o lead não usou) aumenta o risco de bloqueio do número no WhatsApp. O chat mostra o aviso; não há limite além do rate limit de 30/min por usuário.
- `PUT /api/conexoes/:id/usuarios` apaga e regrava as linhas em duas chamadas (sem transação), como antes.

## Fora da v1

API oficial da Meta, criação de instância pelo CRM, status de conversa, iniciar conversa com telefone que ainda não é lead, respostas rápidas, notas internas, citar e reagir, tags automáticas, tempo mínimo de reentrada, várias contas por usuário, criação manual de lead.
