# Deploy de teste

Três partes: banco no **Supabase**, API no **Heroku** e web na **Vercel**. Siga a ordem abaixo, porque cada etapa precisa de uma URL gerada pela anterior.

## 1. Supabase (projeto remoto)

1. Aplique a migration `supabase/migrations/20261208120000_fundacao.sql`. Ela cria as tabelas, a RLS, as funções, a publicação do Realtime e o bucket `midias`.
2. Em **Project Settings → API**, anote a `URL`, a chave `anon` e a chave `service_role`.
3. Em **Authentication → URL Configuration**:
   - **Site URL**: a URL da Vercel (passo 3), por exemplo `https://crm-simple.vercel.app`.
   - **Redirect URLs**: `https://crm-simple.vercel.app/**`. O convite manda para `/definir-senha`.
4. Desligar o cadastro público no Supabase remoto: **Authentication → Sign In / Providers** → desmarcar **"Allow new users to sign up"**. Empresa nova é criada pelo comando interno (seção 4) e os demais usuários entram por convite; as rotas admin do Auth (convite e `createUser`) continuam funcionando com o cadastro desligado.
5. O SMTP padrão do Supabase tem limite baixo de e-mails por hora. Para convites em volume, configure um SMTP próprio.

## 2. API no Heroku

```bash
heroku create <nome-da-api>
heroku config:set \
  SUPABASE_URL=https://<projeto>.supabase.co \
  SUPABASE_SERVICE_ROLE_KEY=<service_role> \
  CRYPTO_KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))") \
  API_URL=https://<nome-da-api>.herokuapp.com \
  WEB_ORIGIN=https://<url-da-vercel> \
  AUTOMACOES_WORKER=1 \
  -a <nome-da-api>
git push heroku main
```

- O build usa o `packageManager` (pnpm) e o script `heroku-postbuild`, que compila só a API. O `Procfile` sobe `node apps/api/dist/server.js`.
- **Não** defina `PERMITIR_URL_PRIVADA` em produção, porque isso abre SSRF.
- `AUTOMACOES_WORKER=1` liga o worker de automações dentro do processo web (uma volta a cada 5 s). Sem ela, nenhuma automação roda. Ligue em **um** processo só: hoje, o dyno `web`. Quando o worker virar um dyno próprio (`worker: node apps/api/dist/worker.js` no `Procfile`), tire a variável do `web`. Ela depende das migrations `20261208161253_automacoes_enums.sql` e `20261208161254_automacoes.sql`, que a integração do Supabase aplica no push para a `main` (seção abaixo): confira no painel que as duas foram aplicadas antes de ligar a variável.
- Guarde a `CRYPTO_KEY`: se ela mudar, os tokens de conexão já salvos não decifram mais e as conexões precisam ser recadastradas.
- `WEB_ORIGIN` aceita uma origem só. Previews da Vercel (`*-git-*.vercel.app`) não passam no CORS. Para testar, use o domínio de produção da Vercel.
- Confira com `curl https://<nome-da-api>.herokuapp.com/health`, que deve responder `{"ok":true}`.

## 3. Web na Vercel

Importe o repositório com estas configurações:

- **Root Directory**: `apps/web`.
- **Framework**: Vite. O build (`tsc --noEmit && vite build`) e a saída (`dist`) são detectados sozinhos.
- **Variáveis de ambiente**:
  - `VITE_SUPABASE_URL=https://<projeto>.supabase.co`
  - `VITE_SUPABASE_ANON_KEY=<anon>`
  - `VITE_API_URL=https://<nome-da-api>.herokuapp.com`

O `apps/web/vercel.json` já faz o rewrite de SPA. Depois do primeiro deploy, volte ao Heroku e acerte `WEB_ORIGIN`, e ao Supabase e acerte a Site URL, com a URL final.

## 4. Criar a primeira conta

Não há cadastro público. Empresa nova (conta, primeiro admin e funil padrão "Atendimento") é criada pelo comando interno `criar-conta`, com a service role. Os demais usuários entram por convite, pela tela Usuários.

O comando recusa e-mail que já é membro de alguma conta. Se o e-mail já existe no Auth sem conta, usa esse usuário (não muda senha nem reenvia convite). A saída mostra empresa, `contaId`, admin e `usuarioId`, sem chaves.

**Com convite por e-mail** (uso normal). O admin recebe o convite e define a senha em `WEB_ORIGIN/definir-senha`:

```bash
# Local (lê apps/api/.env)
pnpm --filter api criar-conta --empresa "Loja X" --nome "Maria Silva" --email maria@lojax.com.br

# Heroku (usa as variáveis do app: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY e WEB_ORIGIN)
heroku run -a crm-simple-api "node apps/api/dist/scripts/criar-conta.js --empresa 'Loja X' --nome 'Maria Silva' --email maria@lojax.com.br"
```

**Com senha, sem e-mail** (só para contas de teste). O usuário é criado já confirmado (`email_confirm: true`) e entra direto com a senha (mínimo de 8 caracteres):

```bash
pnpm --filter api criar-conta --empresa "Loja Teste" --nome "Admin Teste" --email admin@example.test --senha "senha-de-teste-123"

heroku run -a crm-simple-api "node apps/api/dist/scripts/criar-conta.js --empresa 'Loja Teste' --nome 'Admin Teste' --email admin@example.test --senha 'senha-de-teste-123'"
```

A senha passada na linha de comando aparece no eco do `pnpm` e no histórico do shell. Não use `--senha` para contas de clientes.

## 5. Primeiro teste com a Evolution

1. Crie a conta com o comando da seção 4 e entre no web com o admin.
2. Em **Conexões → Nova conexão**, informe a URL **pública** da Evolution, o nome da instância e o token da instância. O CRM sobrescreve o webhook dessa instância para `API_URL/webhooks/evolution/...`.
3. Mande uma mensagem de outro celular para o número conectado. O lead deve aparecer em Mensagens e no Funil, na primeira etapa.
4. Pontos a conferir, porque a documentação pública da Evolution v2 é incompleta:
   - se o webhook foi salvo, em `GET /webhook/find/<instancia>` na Evolution (campos `enabled`, `events` e `headers`);
   - se a mídia recebida aparece no chat (download por `getBase64FromMediaMessage`);
   - se o áudio gravado no navegador chega como mensagem de voz;
   - contatos que chegam como `@lid`. Mensagens ignoradas geram `warn` no log, que se lê com `heroku logs --tail`.

## 6. Migrations pela integração Supabase ↔ GitHub

As migrations de `supabase/migrations/` são aplicadas no projeto de produção pela **integração do Supabase com o GitHub** (Project Settings → Integrations → GitHub), a cada push na `main`. Não há workflow do GitHub Actions para isso.

Confira na integração:
- **Supabase directory**: `supabase` (a pasta na raiz do repo);
- **Production branch**: `main`, com "Deploy to production" ligado.

### Acertar o histórico (uma vez, antes do primeiro deploy)

A primeira migration (`20261208120000_fundacao.sql`) foi aplicada à mão pelo SQL Editor, e por isso não está no histórico do projeto. Sem este passo, a integração tentaria aplicá-la de novo e falharia, porque as tabelas já existem. Rode na sua máquina, na raiz do repo:

```bash
npx supabase login
npx supabase link --project-ref <ref-do-projeto>
npx supabase migration list          # 20261208120000 aparece só na coluna Local
npx supabase migration repair --status applied 20261208120000
npx supabase migration list          # agora aparece em Local e Remote
```

O `repair` só marca a migration como aplicada; ele não executa SQL. Não marque `20261208150000_foto_lead` nem `20261208160000_permissoes_conexao`: elas ainda não estão no banco, e a integração vai aplicá-las.

### Regras daqui para frente

- **Nunca** aplique migration pelo SQL Editor. Se aplicar, rode `migration repair` daquela versão.
- Migration que já está na `main` não se edita: a correção vai numa migration nova.
- Uma migration nova precisa de timestamp maior que todas as que já estão na `main`.
- Os deploys do Heroku e da Vercel são independentes da integração. Se o código novo depende de uma migration, confira no painel do Supabase que ela foi aplicada antes de usar a versão nova.

### Ordem de publicação quando há migration nova

A web lê colunas novas direto do Supabase (por exemplo, a lista de conversas e o funil pedem `conversa_previas.tipo`, `conversa_previas.aguardando_resposta`, `leads.responsavel_id` e `membros.foto_path`). Se a Vercel publicar antes da migration, a consulta falha e a lista e o funil ficam em erro até a migration entrar. A web não tem consulta reserva para isso: a ordem abaixo resolve.

1. Faça o merge na `main` e espere a integração do Supabase aplicar as migrations.
2. Confira no painel (**Database → Migrations**, ou `npx supabase migration list`) que todas as migrations novas aparecem como aplicadas, e que nenhuma falhou.
3. Só então publique a API no Heroku (`git push heroku main`) e promova o deploy da Vercel para produção.
4. Se a Vercel publicou sozinha antes do passo 2 e a lista ficou em erro, use **Instant Rollback** para o deploy anterior e promova o novo depois que a migration entrar.

A API tolera a ordem inversa no envio de mensagens (a assinatura não lê colunas novas), mas não conte com isso para o resto: siga a ordem.

## CI

`.github/workflows/ci.yml` roda em todo PR e em todo push na `main`: lint, typecheck, testes, build e pgTAP contra um Supabase local no runner. Não toca em nada remoto.
