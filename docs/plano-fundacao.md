# Plano — Fundação do CRM de mensagens

Frente `fundacao`. CRM de atendimento por WhatsApp inspirado no DataCrazy.
Primeiras telas: **Conexão**, **Mensagens (inbox)** e **Funil**, mais **tags** no lead.

## Stack

- Monorepo pnpm: `apps/api` (Node 22+ / Express / TypeScript → Heroku) e `apps/web` (React + Vite + TypeScript + Tailwind + shadcn/ui → Vercel).
- Supabase: Postgres, Auth (e-mail e senha, convite), Realtime e Storage (buckets privados `midias`, `fotos-leads` e `avatares`).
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
- Responder uma conversa sem responsável torna quem respondeu o responsável (e o atendente principal do lead, se ele não tem um). Assumir: qualquer um que vê a conversa sem responsável. Transferir: admin, o responsável atual ou quem tem `transferir` na conexão; o destino precisa ter a linha da conexão ou ser admin.
- **Iniciar conversa** por outro número: `POST /api/leads/:id/conversas` exige o lead visível, `podeIniciar` (admin ou `iniciar_conversa`) e a conexão `conectado`. Chama `iniciar_conversa` (SQL, só service role; mesma ordem de travas; idempotente; cria com `responsavel_id` = quem iniciou). A primeira mensagem vai depois pela rota normal de envio. No chat, o seletor de número lista: a conversa do lead em cada número (se visível); números sem conversa onde o usuário pode iniciar e que estão conectados; os desconectados aparecem desabilitados com o motivo; números sem permissão não aparecem.

### Mensagens
- Recebe: texto, imagem, áudio, vídeo e documento (a mídia vai para o Storage em `midias/{conta_id}/{conversa_id}/{uuid}.{ext}`).
  - Figurinha, localização, contato e enquete viram `nao_suportada` com o texto "Figurinha", "Localização", "Contato" e "Enquete". Qualquer outro tipo vira `nao_suportada` com "Mensagem não suportada".
  - **Reação não conta como mensagem** (decisão de produto): `reactionMessage` vira reação em `mensagem_reacoes` (abaixo) e não passa por `registrar_mensagem_recebida` — não grava mensagem e não reabre o lead. `protocolMessage`, `senderKeyDistributionMessage`, `editedMessage` e `pollUpdateMessage` são ignoradas.
  - `@lid` sem número alternativo é ignorado com `warn` no log (`conexaoId` e motivo).
- **Webhook síncrono no que importa**: o token é conferido antes de ler o corpo (limite de 25 MB). `registrar_mensagem_recebida`, `atualizar_status_mensagem` e o status da conexão são gravados **antes** da resposta; em erro, a API responde 500 e a Evolution tenta de novo (tudo é idempotente). Só o download (`getBase64FromMediaMessage`, sempre, porque o webhook vem com `base64: false`), o upload da mídia e a resposta automática fora do horário ficam em segundo plano. Webhook repetido de mensagem ainda sem `midia_path` tenta a mídia de novo. Se a mensagem sumir antes de anexar a mídia, o arquivo enviado é removido. No SIGTERM, a API para de aceitar conexões e espera as mídias pendentes por até 25 s.
- **Mimes de mídia**: lista fechada, a mesma do `allowed_mime_types` do bucket: `image/jpeg`, `image/png`, `image/webp`, `image/gif`, `audio/ogg`, `audio/mpeg`, `audio/mp4`, `audio/aac`, `audio/webm`, `audio/amr`, `video/mp4`, `video/3gpp`, `video/quicktime`, `application/pdf`, `text/plain`, `text/csv`, `application/zip`, doc/docx, xls/xlsx, ppt/pptx e `application/octet-stream`. A extensão do arquivo vem **do mime**, nunca do nome enviado. Mime fora da lista vira `application/octet-stream` com `.bin` (`image/svg+xml` e `text/html` nunca passam). O nome original fica só em `midia_nome`. No upload do atendente, `imagem` exige jpeg, png, webp ou gif. No chat, documento abre como download (URL assinada com `download`).
- Envia: texto, imagem, vídeo (mp4, 3gp, mov), documento e **áudio gravado no navegador** (enviado como mensagem de voz).
- Status: `pendente` → `enviada` → `entregue` → `lida`, ou `falhou` (com reenvio). Mensagens recebidas ficam como `recebida`.
- Reenvio: só mensagem enviada pelo CRM, por automação ou pela resposta fora do horário (`origem` `crm`, `automacao` ou `fora_horario`, `direcao = 'saida'`) com `status = 'falhou'`, ou `pendente` criada há mais de 2 minutos. Nos outros casos, 409.
- `conversas.nao_lidas` aumenta a cada mensagem recebida e zera com `POST /api/conversas/:id/lida`.
- Sem status de conversa (aberta/resolvida) na v1. Iniciar conversa só para lead que já existe (por outro número), não para telefone novo.

### Assinatura do atendente
Migration `20261209082402_envio_avancado.sql`.
- `contas.assinatura_padrao` (padrão `false`, o cargo com acesso total muda em `PATCH /api/conta`) e `membros.nome_assinatura` (opcional, até 60 caracteres, sem `*` nem quebra de linha; vazio = `membros.nome`). Os dois são legíveis pela RLS (o membro lê a própria conta e os membros dela) e vêm juntos em `GET /api/eu/perfil`.
- **Regra da conta** (2026-12-09): `assinatura_padrao` ligada, todo texto e legenda digitados pelo atendente (envio, resposta, reenvio, agendada) saem assinados; desligada, nenhum. Não há escolha por mensagem: a API ignora `assinar` vindo do cliente (o zod descarta o campo em `/mensagens`, `/midia` e na criação da agendada; no `PATCH` da agendada é aceito e ignorado). A agendada usa a regra da hora do envio (`mensagens_agendadas.assinar` fica só como registro da regra na criação). Automação, fora do horário, áudio e figurinha nunca assinam.
- Assinado, o WhatsApp recebe `*{nome}:*\n{texto}`. Em imagem, vídeo e documento o prefixo vai na legenda (legenda vazia fica só `*{nome}:*`). Áudio nunca assina.
- `mensagens.texto` guarda o texto **sem** o prefixo; o nome vai em `mensagens.assinatura` (o chat mostra na bolha). A assinatura é aplicada no despacho (`envio.ts`), então o reenvio repete o mesmo prefixo.
- Eco `fromMe` (que chega com o prefixo): quando o envio ficou pendente sem `externo_id`, `registrar_mensagem_recebida` concilia pelo texto: pendente sem assinatura casa com o texto puro; pendente assinada só casa com `texto_assinado(assinatura, texto)` (o CRM sempre envia o prefixo, então eco sem prefixo ou com outro nome é mensagem do celular). Nos outros casos o eco casa pelo `externo_id`, como antes.

### Reações
- Tabela `mensagem_reacoes` (`conta_id`, `mensagem_id`, `conversa_id`, `autor` `lead`|`usuario`, `usuario_id`, `emoji`, `criado_em`, `atualizado_em`). **Uma reação por lado por mensagem**: `unique (mensagem_id, autor)`. Motivo: o WhatsApp guarda uma reação por número, e todos os usuários do CRM reagem pelo mesmo número; a reação do CRM é a última, com quem reagiu em `usuario_id`. `usuario_id` nulo com `autor = 'usuario'` = reação feita no celular.
- Recebida (`messages.upsert` com `reactionMessage`): `registrar_reacao(conexao, telefone, alvo_externo_id, from_me, emoji)` (só service role) acha a mensagem pelo `externo_id` na conversa do telefone nesta conexão e faz upsert, ou delete se o emoji vier vazio. Não cria mensagem nem mexe em `nao_lidas`, prévia, `ultima_mensagem_*`, funil ou movimentos. Mensagem não encontrada: ignora (log `info`). O eco da reação enviada pelo CRM mantém o `usuario_id` quando o emoji é o mesmo.
- Enviada: `POST /api/mensagens/:id/reacao { emoji }` → Evolution `POST /message/sendReaction/{instancia}` com `{ key: { remoteJid: "{telefone}@s.whatsapp.net", fromMe: direcao = 'saida', id: externo_id }, reaction }` e upsert local. O formato fica isolado em `enviarReacao` do provedor, com teste do corpo.
- RLS de `select` igual a `mensagens` (visibilidade da conversa). Entra no Realtime.

### Responder com citação
- Colunas em `mensagens`: `responde_a_id` (FK composta `(responde_a_id, conta_id)` → `mensagens (id, conta_id)`, `on delete set null (responde_a_id)`; índice parcial), `citacao_externo_id` (id da citada no WhatsApp) e `citacao_previa` (trecho de até 140, para quando a original não está no CRM). Para a FK composta, `mensagens` ganhou `unique (id, conta_id)`.
- Envio: `POST /mensagens` e `/midia` aceitam `respondeA` (uuid). A citada tem de ser da mesma conta e conversa e ter `externo_id` (o WhatsApp cita pelo id); senão 422 `citacao_invalida`. `registrar_mensagem_enviada(…, p_responde_a_id)` confere de novo e grava `citacao_externo_id` e `citacao_previa` (`previa_citacao`). Vale para texto, mídia com legenda e áudio; o agendamento não cita.
- Provedor: a Evolution v2 recebe `quoted: { key: { id, remoteJid: "{numero}@s.whatsapp.net", fromMe }, message: { conversation } }` no corpo de `sendText`, `sendMedia` e `sendWhatsAppAudio` (`fromMe` = a citada é `saida`; `conversation` = texto da citada como o lead recebeu, com o prefixo da assinatura). Com `message` presente a Evolution não precisa achar a original no próprio banco. A citação sai da linha no despacho, então o reenvio a mantém; se a original foi apagada, o envio segue sem citação.
- Recebida: o parser lê `contextInfo.stanzaId` e `quotedMessage` (dentro do conteúdo da mensagem ou no topo de `data`); a prévia vira texto, "📷 Foto", "🎤 Áudio (0:12)", "📄 nome.pdf"… `registrar_mensagem_recebida(…, p_citacao_externo_id, p_citacao_previa)` liga `responde_a_id` só a mensagem da mesma conversa (`unique (conversa_id, externo_id)`); de outra conversa ou conta fica só a prévia.
- As duas funções continuam sem overload: os parâmetros novos têm default `null` no fim e a assinatura anterior é removida com `drop function`; chamadas posicionais antigas (`automacao_iniciar_envio`, 9 argumentos) seguem valendo.

### Mensagens agendadas
- Tabela `mensagens_agendadas`: `tipo` (`texto`, `imagem`, `video`, `documento`, `audio`), `texto` (legenda na mídia), `midia_*`, `assinar`, `agendada_para`, `status` (`pendente` → `enviando` → `enviada` | `falhou`; `pendente` → `cancelada`), `mensagem_id` (a mensagem criada no envio), `erro`, `tentado_em`. RLS de `select`: `mensagens.ver` e a visibilidade da conversa (igual a `mensagem_reacoes`); entra no Realtime.
- Criar: quem vê a conversa. `agendadaPara` no futuro (tolerância de 1 min) e até 1 ano à frente. A mídia sobe na hora para `midias/{conta_id}/{conversa_id}/{uuid}.{ext}` (mesmas regras de mime do envio). `assinar` ausente = padrão da conta, resolvido na criação; o **nome** da assinatura é o de quem agendou no momento do envio.
- Tudo exige `mensagens.enviar` (também na hora de disparar: autor que perdeu a permissão ou a conversa faz a agendada falhar). Cancelar e "enviar agora": autor ou cargo com acesso total. Editar (texto, assinatura, horário): **só o autor**; outro membro, acesso total inclusive, recebe 403 `agendada_de_outro` (o conteúdo e o horário são de quem agendou e saem com o nome dele). Tudo só enquanto `pendente` (409 depois). Cancelar remove a mídia do bucket.
- **Agendador** no processo web (sem worker, pelo teto de custo do Heroku): loop em `server.ts` a cada `AGENDADAS_INTERVALO_MS` (padrão 30 s; `0` desliga). Cada ciclo:
  1. `recuperar_agendadas_presas`: `enviando` há mais de 10 min (processo caiu) vira `falhou`, sem nova tentativa;
  2. `reservar_agendadas(p_limite, p_agora, p_conta_id)` (20 por ciclo; `p_conta_id` opcional, só nos testes — o agendador chama sem filtro): `pendente` vencida → `enviando` com `for update skip locked` (dois processos nunca pegam a mesma linha);
  3. para cada uma, o mesmo caminho do envio normal (`registrar_mensagem_enviada` → `despacharMensagem`) com `usuario_id` de quem agendou e a assinatura dele. Grava `mensagem_id` e `enviada`. Timeout do provedor deixa a mensagem `pendente` (reconciliação normal) e a agendada `enviada`.
  - Falha (número `desconectado` no banco, erro da Evolution): agendada `falhou` com `erro`, a mensagem fica `falhou` na conversa (com o "Tentar de novo" de sempre) e **não há nova tentativa automática**. Quem agendou sem acesso à conversa (ou conversa removida): `falhou` sem criar mensagem.
- SIGTERM: o loop para junto com o shutdown; o ciclo em andamento termina a agendada atual e devolve as outras reservadas para `pendente`.
- Os testes chamam `executarCicloAgendadas(deps, { agora, contaId })` com relógio controlável (as funções SQL recebem `p_agora`) e o filtro da própria conta (`p_conta_id`), para não pegar agendadas de outras contas nem as da API de dev.

### Resposta automática fora do horário
Migrations `20261209113945_fora_horario_enum.sql` (origem `fora_horario` em `mensagem_origem`, numa transação própria porque o valor novo não pode ser usado onde nasce) e `20261209113946_fora_horario.sql`.
- Configuração por conta em `respostas_fora_horario` (`ativo`, `mensagem` até 1000, `atualizado_por`, `atualizado_em`); sem linha = desligada com o texto padrão "Olá, {nome}! Nosso horário de atendimento já encerrou. Voltamos {proxima_abertura} e respondemos assim que possível.". Tabela própria e não colunas em `contas`: `contas` é lida por todo membro, esta só por quem vê ou edita automações (RLS: conta + `automacoes.ver` ou `automacoes.editar`), e a migration não precisa travar `contas` em `access exclusive`. Fica fora do Realtime (um editor por vez; a resposta chega ao chat pelo Realtime de `mensagens`).
- Horário: o de `horarios_comerciais` (por empresa, America/Sao_Paulo). Feriados e datas especiais ficam de fora.
- **Quando responde**: mensagem nova do lead (origem `lead`; não eco, não reação, não webhook repetido) com a empresa fechada, a opção ligada e ao menos uma faixa cadastrada (sem faixas, nunca: a conta sem faixas conta como sempre aberta). Uma vez por conversa em cada **período fechado**, que vai do último fechamento (`ultimo_fechamento`: fim da última faixa antes de agora, até 8 dias para trás; fim 24:00 = 00:00 do dia seguinte) até `proxima_abertura`. Não responde se, no período, alguém respondeu a conversa pelo CRM (`crm`) ou pelo celular (`celular`); automação e a própria resposta não contam. Mensagem do lead com `criado_em` anterior ao fechamento (webhook atrasado, histórico) também não dispara.
- **Uma resposta por noite, mesmo se o horário muda**: além da chave `(conta_id, conversa_id, periodo_inicio)`, não responde se já existe envio da conversa com `criado_em` no período atual (`criado_em >= início do período`). Exemplo: resposta às 22h com o fim da faixa em 18h; o admin muda o fim para 17h, o período passa a começar às 17h e o lead escreve de novo: não há segunda resposta. A checagem está em `periodo_resposta_fora_horario` (pré-checagem) e é refeita em `registrar_resposta_fora_horario` depois da trava, antes do insert. `criado_em` do controle é o `p_agora` da chamada (`now()` em produção).
- **Atomicidade**: `respostas_fora_horario_envios` com chave primária `(conta_id, conversa_id, periodo_inicio)`. A API chama `contexto_resposta_fora_horario` (pré-checagem sem escrita: período, próxima abertura, texto e nome do lead), monta o texto e chama `registrar_resposta_fora_horario(…, p_periodo_inicio, p_texto)`, que trava como `registrar_mensagem_enviada` (advisory do telefone → lead → conversa), refaz toda a checagem depois da trava e grava o controle com `on conflict do nothing`. Mensagens simultâneas do lead: a segunda espera a trava, vê o controle e não responde. Período diferente do da pré-checagem: não grava.
- **Efeito**: mensagem `saida`, origem `fora_horario`, `enviado_por` nulo, `pendente` → despacho normal (`despacharMensagem`). Prévia e ordem da lista como a mensagem de automação (prévia em `conversa_previas`, `ultima_mensagem_em` da conversa e do lead); não zera `nao_lidas`, não define responsável, não move o lead e não dispara automação (o trigger de evento só olha origem `lead`). `registrar_mensagem_enviada` não muda.
- `confirmar_envio`, `falhar_envio`, `atualizar_status_mensagem` e a conciliação do eco em `registrar_mensagem_recebida` passam a aceitar `fora_horario` (mesmas assinaturas). Falha da Evolution: `falhou`, com "Reenviar" no chat (`/reenviar` aceita `crm`, `automacao` e `fora_horario`); sem nova tentativa automática, nem na próxima mensagem do lead no mesmo período. O reenvio de uma resposta fora do horário só vale enquanto dura o período fechado em que ela foi registrada (empresa fechada e `ultimo_fechamento` igual ao `periodo_inicio` do controle); fora disso, 409 `resposta_fora_horario_expirada` ("O atendimento já abriu. Responda pelo chat."), que o chat mostra em toast.
- **Onde roda**: no webhook, depois de `registrar_mensagem_recebida`, em `deps.agendar` (depois da resposta HTTP, no mesmo processo; o SIGTERM espera as tarefas pendentes). Erro vira `log.error` e não faz a Evolution repetir o webhook.
- Texto: `{nome}` = primeiro nome do lead ("tudo bem" sem nome); `{proxima_abertura}` em pt-BR no fuso de Brasília: "hoje às 14h", "amanhã às 8h30", "segunda às 8h" (até 6 dias), "em 22/12 às 8h" (7 dias ou mais), "à 0h30", "à 1h", "ao meio-dia", "à meia-noite"; sem abertura, "em breve" (`apps/api/src/fora-horario.ts`). Variável desconhecida fica como está.
- No chat, a bolha leva o rótulo "⏰ Fora do horário" no lugar do nome do atendente.

### Foto do lead
- **2026-12-09** (migration `20261209145930_perfil_conversas_storage.sql`): cópia em `{conta_id}/leads/{lead_id}.webp`, reduzida com sharp para 256×256 WebP (8 MP no máximo, mesma vaga de conversão da figurinha); o `.jpg` antigo sai do bucket na próxima busca e continua legível até lá (a policy aceita os dois formatos, sempre por `pode_ver_lead`). Busca no máximo 1 vez a cada **24 h** por lead. Download só de `https` em `*.whatsapp.net` (o `.fbcdn.net` saiu). Imagem ilegível é falha permanente. O que segue abaixo vale com essas trocas.
- Colunas `leads.foto_path` (null = sem foto) e `leads.foto_atualizada_em` (última busca, com ou sem foto; null = nunca buscou). Migration `20261208150000_foto_lead.sql`. Entram no Realtime com `leads`.
- Bucket privado `fotos-leads` (2 MB; jpeg, png, webp), caminho `{conta_id}/{lead_id}.jpg` (extensão fixa; o mime real vai no objeto). Leitura: `authenticated` da conta com `pode_ver_lead(lead_id do nome do arquivo)`. O front usa `createSignedUrl('fotos-leads', foto_path)`.
- Busca: `POST /chat/fetchProfilePictureUrl/{instancia}` com `{ number }`; `profilePictureUrl` nulo ou ausente = sem foto (ou privacidade). Sem foto: `foto_path = null`, o arquivo antigo sai do bucket e `foto_atualizada_em = now()`, para não tentar a cada mensagem.
- Download: só `https`, porta padrão, host terminando em `.whatsapp.net` ou `.fbcdn.net`; mesma defesa de SSRF da URL da Evolution (DNS validado, IP fixo, sem redirect), teto de 2 MB e content-type jpeg/png/webp. Upload com `upsert`.
- Quando: no webhook, em segundo plano, para mensagem do lead (não `fromMe`, não repetida) se o lead acabou de ser criado ou `foto_atualizada_em` é nula ou tem mais de 7 dias. Uma busca por lead de cada vez no processo (webhook e botão compartilham). Falha vira `warn` (sem URL nem token). Falha **permanente** (host fora da lista ou IP bloqueado, content-type inválido, tamanho excedido) grava `foto_atualizada_em = now()` com `foto_path` inalterado, para não tentar a cada mensagem. Falha passageira (rede, DNS, 5xx, timeout) não grava e tenta de novo na próxima mensagem.
- Botão "atualizar foto": `POST /api/leads/:id/foto/atualizar`, pela conexão da conversa mais recente do lead.

### Perfil do atendente (foto, nome, e-mail)
Migrations `20261209145929_perfil_conversas.sql` e `20261209145930_perfil_conversas_storage.sql`.
- **Nome**: `PATCH /api/eu/perfil { nome }` grava `membros.nome` (1 a 120 caracteres).
- **Foto**: `POST /api/eu/foto` (multipart `arquivo` PNG, JPG ou WebP até 5 MB e `recorte` JSON `{ x, y, largura, altura }` em pixels da imagem já orientada). O servidor confere o recorte (arredonda, tolera 1 px), corta com sharp (`autoOrient` → `extract` → 256×256 `cover` → WebP), sobe em `avatares/{conta_id}/avatares/{usuario_id}-{sha256[0:12]}.webp` (a versão no nome troca a URL; a foto anterior sai do bucket) e grava `membros.foto_path` (check de formato e de conta/usuário no banco). `DELETE /api/eu/foto` remove. Bucket `avatares` privado (512 KB, só `image/webp`); leitura por qualquer membro da conta (`storage.foldername` = `{minha_conta()}/avatares`), escrita só pela API. Sem foto, o front mostra as iniciais (`AvatarMembro`).
- **E-mail**: troca pelo Auth do próprio usuário no front (`supabase.auth.updateUser({ email }, { emailRedirectTo })`): é o único caminho em que o GoTrue manda a confirmação e mantém o login com o e-mail antigo até o clique (o `updateUserById` do Admin troca na hora, sem confirmação). Com "Secure email change" (`double_confirm_changes`, ligado no `config.jsonc`), o link vai aos dois endereços. Reenviar = chamar `updateUser` de novo com o mesmo e-mail (o Auth aplica o próprio limite). Cancelar: `DELETE /api/eu/email-pendente` → RPC `cancelar_troca_email(usuario)` (security definer, só `service_role`) limpa `email_change*` e os tokens em `auth.one_time_tokens`. Confirmada a troca, o trigger `membros_email_sincronizado` (after update of email em `auth.users`) copia o e-mail em minúsculas para `membros.email`. O front só mexe no próprio usuário do Auth; tabelas continuam só pela API.

### Lista e chat mais visuais
- `conversa_previas.tipo` (tipo da mensagem mais recente, por trigger `conversa_previas_tipo` a cada mudança de `previa`; backfill na migration): a lista mostra o ícone do tipo e tira o emoji inicial da prévia.
- Lista: foto do lead, mini-avatar do responsável (`membros.foto_path`), chip da etapa (`leads.etapa_id`, cor pela posição no funil) e até 2 tags. Cabeçalho do chat: foto maior, chip da etapa e responsável com foto.
- Bolhas em blocos do mesmo autor (dia, lado, autor), foto de 28 px e nome na meta da última enviada do bloco; separador "N mensagens não lidas" fixado ao abrir (com o `nao_lidas` de antes da leitura) e rolagem até ele. Funções puras em `apps/web/src/features/mensagens/agrupamento.ts`.

### Responsável automático, atendente principal, nota interna e filtros
Migration `20261209154708_responsavel_notas_filtros.sql`.
- **Responsável da conversa**: sem mudança de regra. `registrar_mensagem_enviada` (versão de `20261209082402_envio_avancado.sql`, a única) só atribui com `origem = 'crm'` e só quando está vazio (`coalesce`): texto, mídia, figurinha, citação e agendada (no envio, como quem agendou) passam por ela. Automação, resposta fora do horário (`registrar_resposta_fora_horario`) e eco do celular (`registrar_mensagem_recebida` com `fromMe`) nunca atribuem. Depois, só troca por transferência, assumir ou nó de automação.
- **Atendente principal do lead** (`leads.responsavel_id`, FK composta para `membros` com `on delete set null`: ex-membro vira "sem atendente principal"). O trigger `conversas_lead_responsavel` (depois de insert ou update de `conversas.responsavel_id`) copia o responsável para o lead quando o lead não tem um: vale para envio, assumir, transferência, rodízio e `definir_responsavel`. Assumir e transferir passam a usar `atribuir_responsavel_conversa` (SQL, só service role), que trava advisory → lead → conversa como os outros caminhos: com o update direto, a trava do lead pelo trigger vinha depois da conversa e podia dar deadlock com o webhook. Depois disso só muda pela ficha: `PATCH /api/leads/:id/responsavel` (`leads.editar`, membro da mesma conta ou `null`). Backfill: `preencher_responsavel_dos_leads()` (responsável da conversa mais recente que tem um). Aparece na ficha (seletor com foto), no card do funil (avatar do rodapé) e na dica do mini-avatar da lista quando difere do responsável da conversa. Leads já estão no Realtime.
- **Nota interna**: tabela própria `notas_internas` (não é um tipo em `mensagens`). Motivo: tudo que lê `mensagens` (prévia e tipo por trigger, `nao_lidas`, `ultima_mensagem_em`, gatilhos de automação, fora do horário, eco/reconciliação do webhook, reenviar, som) continuaria a enxergar a nota e precisaria de exceção em cada ponto. Separada, a nota não mexe em nada disso e nunca chega à Evolution. Texto até 4000, `mencoes uuid[]`. Escrita só por `POST /api/conversas/:id/notas` (`registrar_nota_interna`, service role). Leitura (RLS): mesma regra de `mensagens` (conversa visível e `mensagens.ver`). No Realtime.
- **Menções**: `nota_mencoes` (uma linha por mencionado, `lida_em`). Só entra quem vê a conversa (`membro_ve_conversa`, mesma regra de `pode_ver_conversa` para um usuário qualquer, mais `mensagens.ver`); os outros são ignorados e voltam em `mencoesIgnoradas` (o front avisa). O autor não recebe alerta de si mesmo. Cada um lê só as próprias menções (RLS) → sino e "@" na lista, por usuário; `nao_lidas` da conversa não muda. `POST /api/conversas/:id/lida` também marca como lidas as menções do usuário naquela conversa. `GET /api/conversas/:id/mencionaveis` lista quem pode ser mencionado.
- **Filtros da lista**: `conversa_previas.aguardando_resposta` (pelo mesmo trigger do `tipo`, função `conversa_aguardando_resposta`; sem índice: a lista chega à prévia pela PK e o índice tiraria o update HOT da prévia) para "Aguardando resposta" (`true`) e "Respondidas" (`false`). `true` = existe mensagem do lead depois da última mensagem de pessoa; `false` = houve mensagem de pessoa e o lead não escreveu depois; `null` = nenhum dos dois (sem mensagens, ou só saídas automáticas sem mensagem do lead), fora dos dois filtros. Os outros filtros usam colunas que já existiam (`responsavel_id`, `leads.etapa_id`, `nao_lidas`, `ultima_mensagem_em`, `conexao_id`, `lead_tags`). Estado na URL.
- **Decisão (2026-12-09): só resposta de pessoa tira a conversa de "Aguardando resposta".** Conta como resposta só a mensagem de pessoa: `origem` `crm` ou `celular`. Automação (`automacao`) e fora do horário (`fora_horario`) não contam. Exemplo: o lead escreve, sai a resposta fora do horário e a conversa continua em "Aguardando resposta". Substitui a regra anterior ("a última mensagem é do lead", com qualquer saída contando como resposta). Pedido da pessoa.
- **Decisão (2026-12-09): quem tem `mensagens.ver` sem `mensagens.enviar` escreve nota interna.** A caixa abre direto no modo nota, sem a opção "Mensagem", com o placeholder da nota e o aviso "Seu cargo não envia mensagens ao cliente; você pode escrever notas internas." acima dela, no lugar da faixa "Seu cargo não permite responder.". Continua sem responder, reagir, reenviar, agendar nem favoritar figurinha. A API já aceitava (`POST /api/conversas/:id/notas` exige só `mensagens.ver` e a conversa visível). Pedido da pessoa.

### Dados do lead (ficha)
Migration `20261209082403_dados_lead.sql`.
- **Campos em `leads`**: `email` (minúsculas, até 254), `aniversario_dia`/`aniversario_mes` (juntos) e `aniversario_ano` (opcional, 1900+, não futuro), `documento_mascarado` (só a máscara; o número fica em `lead_documentos`, abaixo), `empresa`, e o endereço em colunas: `cep` (8 dígitos), `logradouro`, `numero`, `complemento`, `bairro`, `cidade`, `uf` (uma das 27). Checks no banco: tamanhos, UF, data existente (31/04 não; 29/02 com ano só em ano bissexto) e ano só com dia e mês. Cidade e UF do lead são as do endereço.
  - Endereço em colunas e não em jsonb: cada campo tem check próprio, entra tipado nos tipos gerados e cidade/UF ficam filtráveis.
  - `documento_mascarado` mostra só os 2 últimos dígitos (CPF `***.***.***-55`; CNPJ `**.***.***/****-81`), gravado pelas funções junto com `lead_documentos`. Aniversariantes sem coluna gerada: índice de expressão `(conta_id, (aniversario_mes * 100 + aniversario_dia)) where aniversario_dia is not null` e o campo calculado do PostgREST `aniversario_md(leads)` (função SQL imutável com a mesma expressão, inlinada pelo planejador; `execute` para `authenticated`), por onde o web filtra.
- **Documento em tabela própria**: `lead_documentos` (`lead_id` PK, `conta_id`, `documento` só dígitos, 11 ou 14; dígito verificador conferido na API), FK composta `(lead_id, conta_id)` → `leads` com cascade, `unique (conta_id, documento)`. Sem grant para `authenticated`/`anon`, RLS ligada sem policy, fora do Realtime: só a service role lê.
- **Documento único por conta**: repetido dá 409 `documento_duplicado` (a API confere antes e trata a corrida do 23505). O `leadId` do lead que já tem o número só vai na resposta se o membro vê esse lead (`leadVisivel`).
- **Documento fora do alcance do front**: `leads` não tem mais o número, então `select *` em `leads` é normal e filtro por `documento` pelo PostgREST dá 42703 (coluna não existe); `lead_documentos` dá 42501.
  - O número inteiro só sai por `POST /api/leads/:id/documento/revelar` (`revelar_documento`, que grava o evento), com `Cache-Control: no-store`.
  - Busca por CPF/CNPJ: `POST /api/leads/busca-documento { documento }` (corpo, não URL, para o número não ir a log) → `{ leadId }` só se o membro vê o lead; senão `null`. Quando acha, grava o evento `documento_buscado` ("Maria buscou pelo CPF"), sem o número. O front guarda o resultado por termo durante a sessão (o refetch das listas pelo Realtime não chama a API de novo, então o evento sai uma vez por termo digitado; salvar um documento na ficha limpa esse cache). No filtro `or` vão o id (`id.eq.<leadId>`, quando achado) e `telefone.like.*<dígitos>*`, para um celular de 11 dígitos que bate com o dígito verificador de CPF continuar sendo achado (não expõe nada novo: qualquer texto de 11 dígitos já ia como telefone). Texto reconhecido como documento não vira filtro de nome e não vai para `?q=` na URL de Leads.
  - Rate limit `documentoPorMinuto` (30/min por usuário) em revelar, busca e `PATCH /api/leads/:id` com `documento` no corpo.
- **Telefones extras**: `lead_telefones` (`conta_id`, `lead_id`, `numero` só dígitos 8–15, `rotulo` livre até 30), `unique (lead_id, numero)`, até 10 por lead. Número com DDD sem 55 (10 ou 11 dígitos) ganha o 55.
- **Anotações**: `lead_anotacoes` (`conta_id`, `lead_id`, `autor_id` → `membros (conta_id, usuario_id)` com `on delete set null`, `texto` 1–5000, `criado_em`, `editado_em`). Escrever, editar e apagar exigem `leads.editar`; só o autor edita; o autor ou um cargo com acesso total apaga (o acesso total não edita a de outro). A regra está na API e de novo nas funções SQL (`cargo_do_membro`; 42501 → 403).
- **Histórico**: `lead_movimentos` ganhou `tipo` (`lead_evento_tipo`: `movimento`, `dado_alterado`, `documento_revelado`, `documento_buscado`, `telefone_adicionado`/`_alterado`/`_removido`, `anotacao_adicionada`/`_editada`/`_apagada`) e `campo` (`nome`, `email`, `aniversario`, `cpf`, `cnpj`, `empresa`, `endereco`). `motivo` e `para_etapa_nome` passaram a ser obrigatórios só para `movimento` (check `lead_movimentos_tipo_coerente`). **O valor nunca vai para o histórico**, só o campo e quem fez ("Maria alterou o e-mail", "Maria revelou o CPF"). O trigger de automação só age com `para_etapa_id`, nulo nos eventos.
- **Escrita** só por funções `security definer` (service role), atômicas com o evento: `atualizar_dados_lead(conta, lead, usuario, dados jsonb)` (chaves ausentes não mudam, `null` apaga; um evento por campo que mudou de fato; endereço conta como um campo), `revelar_documento`, `adicionar_/alterar_/remover_telefone_lead`, `adicionar_/editar_/apagar_anotacao`.
- **Permissão**: editar a ficha, telefones, anotações e revelar o documento exigem `leads.editar` e ver o lead (`leadVisivel`); buscar por documento exige `mensagens.ver`, `funil.ver` ou `leads.ver`. RLS de `select` de `lead_telefones` e `lead_anotacoes` igual à de `lead_tags` (padrão de leads de cargos). As duas tabelas entram no Realtime.
- **Aniversário**: data de referência em `America/Sao_Paulo`. 29/02 conta em 28/02 nos anos não bissextos (no 🎂 e no filtro). 🎂 ao lado do nome na lista de conversas, no cabeçalho do chat, na ficha e na tabela de Leads. Filtro "Aniversariantes" em Leads: hoje, esta semana (domingo a sábado) e este mês, por `aniversario_md`.
- **Busca**: Mensagens, Funil e Leads acham também por e-mail (`email.ilike`, só quando o texto não tem espaço; o ponto vira o curinga `_`, porque o `or` do PostgREST não aceita ponto no valor) e por CPF/CNPJ quando o texto tem 11 ou 14 dígitos com dígito verificador válido (via API, acima; o verificador evita confundir celular com CPF).
- **CEP**: o navegador consulta o ViaCEP (`https://viacep.com.br/ws/<8 dígitos>/json/`, timeout de 5 s) ao completar 8 dígitos. Não há CSP `connect-src` no `vercel.json` nem no `index.html`, então nada a liberar.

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

### Tipos de mensagem (figurinha, localização, contato, enquete, visualização única, chamada, apagada, editada)
Migrations `20261209130715_tipos_mensagem_enum.sql` (valores novos de `mensagem_tipo`, em transação própria), `20261209130716_tipos_mensagem.sql`, `20261209130717_tipos_mensagem_storage.sql` e `20261209134413_tipos_mensagem_validar.sql`. Travas: o índice `mensagens_figurinhas_idx` é criado numa transação própria antes do `access exclusive` (só `share`: a leitura segue), e os checks de `mensagens` entram `not valid` e são validados na última migration, já sem o `access exclusive` (`share update exclusive`), para a varredura não bloquear a leitura de `mensagens`.
- Colunas em `mensagens`: `dados jsonb` (conteúdo estruturado do tipo: coordenadas, contatos, enquete, `{video}` da chamada, `{animada, hash}` da figurinha, `{midia}` da visualização única; objeto de até 16 KB), `apagada_em`, `editada_em` e `texto_anterior` (até 10 000).
- **Figurinha** (`stickerMessage`): baixada por `getBase64FromMediaMessage` e gravada em `midias` como `image/webp`; `dados.hash` = sha256 do arquivo (recentes sem repetir e favorita). **Localização** (`locationMessage`, `liveLocationMessage`): `dados {latitude, longitude, nome, endereco, ao_vivo, legenda}`; a ao vivo repetida (mesmo id) só atualiza `dados`. **Contato** (`contactMessage`, `contactsArrayMessage`, até 10): vCard lido na API (`FN`/`N`, `TEL` com `waid`, até 5 telefones). Sem `waid`, o número só é aceito com DDI (começa com `+`, ou 12/13 dígitos começando com 55); senão `numero: null` e a tela mostra só o texto do vCard, sem "Abrir conversa". **Enquete** (`pollCreationMessage` V1/V2/V3, até 12 opções): só leitura. **Visualização única** (`viewOnceMessage*` ou `viewOnce: true`): só o aviso, sem baixar.
- Esses cinco são mensagens normais em `registrar_mensagem_recebida` (novo `p_dados jsonb` no fim, sem overload; a função recusa `chamada`): não lida, som, entrada e reentrada no funil, evento de automação.
- **Chamada perdida**: `registrar_chamada_perdida(conexão, telefone, id, vídeo, quando, origem)` (`origem` `evento` = evento `call`, `registro` = stub 40/41; vai em `dados.origem`). Conta não lida, toca o som (INSERT de entrada) e atualiza a prévia, mas **não mexe no funil nem dispara automação** (o trigger de evento ignora `tipo = 'chamada'`) nem a resposta fora do horário. **Telefone que ainda não é lead: ignorada** (com log `info`): o lead nasce no funil e a regra de entrada fica só em `registrar_mensagem_recebida`. Lead sem conversa naquele número: a conversa é criada. Repetida: mesmo id, ou, só entre origens diferentes (o mesmo toque chega pelo `call` e pelo stub com ids diferentes), chamada do mesmo tipo em ±2 min. Duas chamadas da mesma origem com ids diferentes são duas chamadas.
- **Apagada** (REVOKE): `apagar_mensagem_recebida` grava `apagada_em` e mantém texto e mídia (a equipe vê "Ver original"). **Editada**: `editar_mensagem_recebida` guarda o texto anterior em `texto_anterior` (até 10 000) e grava `editada_em` (texto, imagem, vídeo, documento; apagada não se edita). Edição pelo celular de uma mensagem de saída assinada chega com `*{assinatura}:*\n` na frente: o prefixo sai antes de gravar. Se a original não está no CRM, as duas ignoram e a API registra log.
- **Só o autor apaga ou edita** (conferido no SQL, `mensagem_do_whatsapp`): evento do lead (`fromMe=false`, telefone do lead) só altera mensagem `entrada` da conversa dele com a conexão; evento `fromMe=true` só altera mensagem `saida`. Autor desconhecido (`fromMe` nulo, ou lead sem telefone): o banco recusa (`autor_desconhecido`) e a API nem chama, só registra em log. O autor vem sempre da key de fora (envelope), preenchida pelo servidor do WhatsApp. A prévia muda se a mensagem é a última. Não contam não lida nem disparam nada.
- Prévias: "🏷️ Figurinha", "📍 Localização", "👤 Contato: Nome", "📊 Enquete: pergunta", "📷 Visualização única", "📞 Chamada perdida", "🚫 Mensagem apagada".
- **Webhook**: a conexão passa a assinar `CALL`, `MESSAGES_EDITED` e `MESSAGES_DELETE`. O `PATCH /api/conexoes/:id` só fala com a Evolution quando muda a URL, a instância ou o token (como antes): editar só o nome ou o funil grava direto, mesmo com a Evolution fora do ar. As conexões existentes passam a receber os eventos novos só pelo comando `reaplicar-webhooks` (abaixo), que reaplica o webhook com o token da Evolution guardado em `conexao_segredos` (decifrado só na API) e um token de webhook novo. O hash só é gravado depois que a Evolution aceita, e só se o hash guardado ainda for o lido antes (`update ... where webhook_token_hash = <lido>`): se outra reconfiguração gravou no meio, nada é sobrescrito e a conexão sai como `concorrente` na lista de falhas. Isso não serializa as chamadas à Evolution: ela pode ter ficado com o webhook de uma e o banco com o hash da outra, então `concorrente` significa que os eventos podem estar recusados (401) até rodar de novo. O `PATCH` com token usa a mesma trava: se outra atualização gravou o hash no meio, nada é sobrescrito, fica um `log.warn` e a resposta é 409 `conexao_em_atualizacao` ("Outra atualização desta conexão está em andamento. Tente de novo."). Se a gravação do hash falha depois de a Evolution aceitar, vira `log.error` dizendo isso (os eventos ficam recusados com 401 até rodar de novo). Falha na Evolution separa "recusou" (422 `webhook_nao_configurado`) de "inacessível" (422 `evolution_inacessivel`).
- **Depois do deploy desta frente, rodar uma vez** `pnpm --filter api reaplicar-webhooks` (no Heroku, `node apps/api/dist/scripts/reaplicar-webhooks.js`), com as variáveis de ambiente da API: reaplica o webhook em todas as conexões de todas as contas, para as já existentes começarem a receber os eventos novos. É idempotente (rodar de novo só troca o token do webhook); conexão que falha fica listada na saída com o motivo (`evolution_recusou`, `evolution_inacessivel`, `hash_nao_gravado`, `concorrente`) e o comando sai com código 1, e basta rodar de novo depois de conferir a Evolution.
- **Formato assumido da Evolution v2** (lido no código-fonte, sem instância real):
  - `call`: `data {id, from, isGroup, isVideo, status, date}`; perdida = `status` `timeout` ou `reject` (`terminate`, `accept`, `offer`, `ringing` são ignorados). `from` com `@lid` usa `callerPn`/`fromPn` se vier; senão ignora com log. Também aceito, por garantia, o stub `messageStubType` 40/41 (`CALL_MISSED_VOICE`/`VIDEO`) num `messages.upsert`, que a v2 hoje descarta.
  - `messages.delete`: `data` = a chave (`{id, remoteJid, fromMe}`), às vezes com `status: 'DELETED'`. `messages.edited`: o `protocolMessage` cru (`{key, type, editedMessage, timestampMs}`; `type` 0 = REVOKE, 14 = MESSAGE_EDIT). A chave do `protocolMessage` é escrita por quem enviou a edição, na perspectiva dele, e não identifica o autor (um lead pode pôr o próprio número com `fromMe: true` e se passar pelo celular da empresa): sem envelope, o evento é ignorado com log. Com envelope (`{key, message: {protocolMessage}}`), usa `remoteJid` e `fromMe` de fora. O mesmo `protocolMessage` num `messages.upsert` (com envelope) é o caminho que aplica a edição e o apagamento.
  - `sendSticker`: `{number, sticker (base64 cru), quoted?}`; a Evolution reconverte com sharp.
- **Envio de figurinha**: `POST /api/conversas/:id/figurinha`, tipo `figurinha`, sem assinatura, com citação (`respondeA`). Arquivo novo (PNG, JPG ou WebP até 5 MB; GIF não) é convertido com `sharp` para WebP 512×512 (`contain`, fundo transparente) abaixo de 100 KB. Limites: até 8 megapixels (`limitInputPixels`; acima, 422 `imagem_grande`, conferido já no cabeçalho), redimensionamento uma vez para pixels crus e só o encode WebP repetido por qualidade, `sharp.concurrency(1)`, `sharp.cache(false)` e no máximo 2 conversões ao mesmo tempo por processo (as demais esperam). `midiaPath` de uma recente ou favorita é copiado do bucket (só caminho da própria conta: favorita da conta ou figurinha de conversa que o membro vê; senão 404).
- **Favoritas** (`figurinhas_favoritas`, compartilhadas pela empresa): arquivo em `midias/{conta}/figurinhas/{sha256}.webp`, `unique (conta_id, midia_path)`. RLS de leitura por conta e `mensagens.ver` (também no storage); escrita só pela API (`mensagens.enviar`). Entra no Realtime. Recentes: as 30 últimas figurinhas distintas (por `dados.hash`) que o usuário vê, recebidas ou enviadas.
- `sharp` 0.34 usa os binários prontos `@img/sharp-linux-x64` no Heroku (heroku-24, Node 22); sem buildpack.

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
| GET | `/api/eu/perfil` | membro | `{ usuarioId, contaId, cargo: { id, nome, acessoTotal }, nome, nomeAssinatura, assinatura, assinaturaPadrao, fotoPath }` (`assinatura` = nome efetivo) |
| PATCH | `/api/eu/perfil` | membro | `{ nome?, nomeAssinatura? }` (ao menos um; `nome` 1 a 120; `nomeAssinatura` vazio/null = usa o nome, 422 com `*` ou quebra de linha, até 60) → mesmo formato do GET |
| POST | `/api/eu/foto` | membro | multipart `arquivo` (PNG, JPG, WebP; 413 acima de 5 MB; 422 `formato_invalido`) e `recorte` (JSON; 422 `recorte_invalido`) → perfil |
| DELETE | `/api/eu/foto` | membro | remove a foto → perfil |
| DELETE | `/api/eu/email-pendente` | membro | cancela a troca de e-mail pendente no Auth → 204 |
| PATCH | `/api/conta` | acesso total (conferido no servidor; 403 para os outros) | `{ assinaturaPadrao: boolean }` → `{ id, nome, assinaturaPadrao }` |
| POST | `/api/conversas/:id/mensagens` | quem vê | `{ texto, respondeA? }` (`assinar` do cliente é ignorado: vale a regra da conta). 422 `citacao_invalida` se a citada não é da conversa ou não tem `externo_id` |
| POST | `/api/conversas/:id/midia` | quem vê | multipart `arquivo`, `tipo` (`imagem` \| `video` \| `documento` \| `audio`), `legenda?`, `respondeA?` (`assinar` ignorado). 422 `citacao_invalida` como acima |
| POST | `/api/conversas/:id/figurinha` | `mensagens.enviar` e vê a conversa | multipart `arquivo` (PNG/JPG/WebP até 5 MB) ou JSON `{ midiaPath }` (recente ou favorita da conta), `respondeA?` → a mensagem, como `/midia` (201). 413 acima de 5 MB, 422 `formato_invalido` / `imagem_grande` / `figurinha_grande`, 404 caminho de outra conta |
| POST | `/api/figurinhas/favoritas` | `mensagens.enviar` e vê a conversa da mensagem | `{ mensagemId }` (figurinha) → a linha da favorita (201; repetida não duplica; 422 `mensagem_sem_figurinha`) |
| DELETE | `/api/figurinhas/favoritas` | `mensagens.enviar` | `{ midiaPath }` → 204 (404 se não existe). Apaga a linha e o arquivo |
| POST | `/api/mensagens/:id/reacao` | `mensagens.enviar` e vê a conversa | `{ emoji }` (`''` remove) → `{ reacao }` (linha de `mensagem_reacoes` ou `null`). 404 sem ver, 409 `mensagem_sem_id` sem `externo_id`, 422 se não é emoji, 502 se a Evolution falhar |
| POST | `/api/conversas/:id/agendadas` | `mensagens.enviar` e vê a conversa | JSON `{ texto, agendadaPara }` ou multipart `arquivo`, `tipo` (`imagem` \| `video` \| `documento` \| `audio`), `legenda?`, `agendadaPara`, `assinar?` → 201 com a linha. 422 `horario_no_passado`, `horario_distante`, `arquivo_ausente`, `formato_invalido` |
| PATCH | `/api/agendadas/:id` | `mensagens.enviar`, só o autor | `{ texto?, agendadaPara? }` → a linha (`assinar` aceito e ignorado). 403 `agendada_de_outro` (inclusive acesso total), 404 sem ver, 409 `agendada_nao_pendente` |
| DELETE | `/api/agendadas/:id` | `mensagens.enviar`, autor ou acesso total | cancela (`status = 'cancelada'`) e remove a mídia → a linha. 403/404/409 como acima |
| POST | `/api/agendadas/:id/enviar-agora` | `mensagens.enviar`, autor ou acesso total | envia já, como quem agendou → `{ agendada, mensagem }`. 403/404/409 como acima |
| POST | `/api/mensagens/:id/reenviar` | quem vê | `origem` `crm`, `automacao` ou `fora_horario` e `falhou`, ou `pendente` há mais de 2 min; senão 409. `fora_horario` fora do período fechado em que foi registrada: 409 `resposta_fora_horario_expirada` |
| GET | `/api/resposta-fora-horario` | `automacoes.ver` ou `automacoes.editar` | `{ ativo, mensagem, atualizadoEm }` (`atualizadoEm: null` = nunca salva: desligada, texto padrão) |
| PUT | `/api/resposta-fora-horario` | `automacoes.editar` | `{ ativo: boolean, mensagem }` (1–1000 depois do trim; 422 fora disso) → mesmo formato do GET |
| POST | `/api/conversas/:id/lida` | quem vê | zera `nao_lidas` e marca como lidas as menções do usuário na conversa |
| POST | `/api/conversas/:id/notas` | `mensagens.ver` e vê a conversa | `{ texto (1–4000), mencoes?: uuid[] (até 50) }` → 201 `{ nota, mencoesIgnoradas }` (quem não vê a conversa é ignorado). Não vai ao WhatsApp |
| GET | `/api/conversas/:id/mencionaveis` | `mensagens.ver` e vê a conversa | `{ usuarioIds }`: membros que veem a conversa |
| POST | `/api/conversas/:id/assumir` | quem vê | só se não tem responsável |
| POST | `/api/conversas/:id/transferir` | admin, responsável ou `transferir` na conexão (403 sem) | `{ usuarioId }` (o destino precisa ter acesso à conexão, ou ser admin) |
| PATCH | `/api/leads/:id` | `leads.editar` e vê o lead | campos parciais `{ nome?, email?, aniversario?: { dia, mes, ano? } \| null, documento?, empresa?, cep?, logradouro?, numero?, complemento?, bairro?, cidade?, uf? }` (`""` ou `null` apaga) → o lead sem `documento`. 422 com campo inválido (CPF/CNPJ sem dígito verificador, data inexistente, UF), 409 `documento_duplicado` (com `leadId` só se o membro vê o lead que já tem o número). Com `documento` no corpo, entra no limite de 30/min |
| PATCH | `/api/leads/:id/responsavel` | `leads.editar` e vê o lead | `{ usuarioId: uuid \| null }` → o lead. 422 `usuario_invalido` se não é membro da conta |
| POST | `/api/leads/:id/documento/revelar` | `leads.editar` e vê o lead | → `{ documento }` (só dígitos) e evento "revelou o CPF". 404 sem documento |
| POST | `/api/leads/busca-documento` | `mensagens.ver`, `funil.ver` ou `leads.ver` | `{ documento }` (11 ou 14 dígitos) → `{ leadId }` (`null` se não existe ou não é visível). Achou: evento "buscou pelo CPF" |
| POST | `/api/leads/:id/telefones` | `leads.editar` e vê o lead | `{ numero, rotulo? }` → 201 com a linha. 409 se o número já está na ficha |
| PATCH | `/api/leads/:id/telefones/:telefoneId` | `leads.editar` e vê o lead | `{ numero?, rotulo? }` → a linha |
| DELETE | `/api/leads/:id/telefones/:telefoneId` | `leads.editar` e vê o lead | 204 |
| POST | `/api/leads/:id/anotacoes` | `leads.editar` e vê o lead | `{ texto }` (1–5000) → 201 com a linha |
| PATCH | `/api/leads/:id/anotacoes/:anotacaoId` | `leads.editar`, só o autor | `{ texto }` → a linha. 403 para outro membro, acesso total inclusive |
| DELETE | `/api/leads/:id/anotacoes/:anotacaoId` | `leads.editar`, autor ou acesso total | 204. 403 para os outros |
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
| `POST /api/conversas/:id/midia`, `/figurinha`, `/api/automacoes/midia` e `/api/eu/foto` | 60/min (somados) | usuário |
| `POST`/`DELETE /api/figurinhas/favoritas` | 30/min | usuário |
| `POST /api/leads/:id/foto/atualizar` | 10/min | usuário |
| `POST /api/leads/:id/conversas` | 30/min | usuário |
| `POST /api/mensagens/:id/reacao` | 60/min | usuário |
| `POST /api/conversas/:id/agendadas` e `POST /api/agendadas/:id/enviar-agora` | 30/min (somados) | usuário |
| `POST /api/leads/:id/documento/revelar` e `PATCH /api/leads/:id` com documento | 30/min (somados) | usuário |
| `POST /api/leads/busca-documento` | 30/min (contador próprio) | usuário |
| `POST /api/conversas/:id/notas` | 30/min | usuário |

Passou do limite: 429 `muitas_requisicoes`. O contador é por processo; com mais de um dyno, o limite efetivo multiplica.

## Variáveis de ambiente

- **API (Heroku)**: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CRYPTO_KEY` (32 bytes em base64), `API_URL` (URL pública da API, usada no webhook), `WEB_ORIGIN`, `PORT`. Opcional: `AGENDADAS_INTERVALO_MS` (intervalo do agendador, padrão `30000`; `0` desliga). Só em dev e teste: `PERMITIR_URL_PRIVADA=1` (desliga a checagem de IP da URL da Evolution; nunca em produção).
- **Web (Vercel)**: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_URL`.

## Riscos a validar com uma instância real

- Os payloads de webhook da Evolution v2 não estão na documentação pública. O adaptador aceita as variações conhecidas (`conversation`/`extendedTextMessage`, `remoteJid` com `@lid` + `remoteJidAlt`/`senderPn`). A mídia é sempre buscada por `getBase64FromMediaMessage`.
- Conferir se a versão do cliente respeita `webhook.headers` (senão, vale o token na query).
- Citação: conferir na instância real que `quoted` com `message.conversation` aparece como resposta também em `sendMedia` e `sendWhatsAppAudio`, e se citar mídia com `conversation` mostra o texto em vez da miniatura.
- Tipos de mensagem: conferir na instância real o evento `call` (status de chamada perdida e recusada, `@lid`), o `messages.delete` e o `messages.edited` (formato e se chegam para mensagens do lead), a figurinha animada e o `sendSticker` com base64 cru.
- Áudio do navegador (webm/mp4) → mensagem de voz: enviado por `sendWhatsAppAudio`, que na v2 converte com ffmpeg. Se a versão do cliente não converter, a conversão entra na API (`ffmpeg` com buildpack no Heroku).

## Limitações conhecidas

- Realtime: eventos DELETE não passam pela RLS e chegam a qualquer assinante só com a chave primária. Não vaza conteúdo, e o front ignora ids que não conhece. Vale também para `lead_telefones` e `lead_anotacoes` (a ficha remove o item só se o `id` está na lista aberta), `mensagem_reacoes` (reação removida chega só com o `id` da reação: o front precisa mapear `id` → mensagem) e `mensagens_agendadas` (que na prática não sofre DELETE: cancelar é UPDATE).
- Agendador no processo web: com o dyno dormindo ou reiniciando, o envio atrasa até o próximo ciclo. Com mais de um dyno, todos rodam o loop sem enviar em dobro (`skip locked`); `AGENDADAS_INTERVALO_MS=0` desliga num deles se quiser.
- O payload de `reactionMessage` e o `sendReaction` seguem a Evolution v2 (`reactionMessage.key.id` e `.text`; `{ key, reaction }`). Validar com uma instância real.
- O rate limit fica em memória, por processo. Com mais de um dyno, cada um conta separado. Se precisar escalar, mover para Redis.
- Envio com timeout do provedor fica `pendente`. Quando chega o eco `fromMe`, ele se junta à pendente do mesmo tipo e texto dos últimos 10 minutos. O reenvio de uma pendente só é aceito 2 minutos depois da última tentativa (`mensagens.tentado_em`), o que também impede dois reenvios simultâneos.
- Atendente lê `evolution_url` e `instancia` das conexões (o token nunca). Isso foi aceito na v1.
- Iniciar conversa pelo CRM (número que o lead não usou) aumenta o risco de bloqueio do número no WhatsApp. O chat mostra o aviso; não há limite além do rate limit de 30/min por usuário.
- `PUT /api/conexoes/:id/usuarios` apaga e regrava as linhas em duas chamadas (sem transação), como antes.

## Fora da v1

API oficial da Meta, criação de instância pelo CRM, status de conversa, iniciar conversa com telefone que ainda não é lead, respostas rápidas, citar mensagem, tags automáticas, tempo mínimo de reentrada, várias contas por usuário, criação manual de lead.
