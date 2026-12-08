# Deploy de teste

Três partes: banco no **Supabase**, API no **Heroku** e web na **Vercel**. Siga a ordem abaixo, porque cada etapa precisa de uma URL gerada pela anterior.

## 1. Supabase (projeto remoto)

1. Aplique a migration `supabase/migrations/20261208120000_fundacao.sql`. Ela cria as tabelas, a RLS, as funções, a publicação do Realtime e o bucket `midias`.
2. Em **Project Settings → API**, anote a `URL`, a chave `anon` e a chave `service_role`.
3. Em **Authentication → URL Configuration**:
   - **Site URL**: a URL da Vercel (passo 3), por exemplo `https://crm-simple.vercel.app`.
   - **Redirect URLs**: `https://crm-simple.vercel.app/**`. O convite manda para `/definir-senha`.
4. Em **Authentication → Providers → Email**:
   - Com "Confirm email" ligado, quem cria conta precisa confirmar o e-mail antes de entrar. O front mostra a tela "Confirme seu e-mail".
   - Para testar mais rápido, desligue essa opção.
   - O SMTP padrão do Supabase tem limite baixo de e-mails por hora. Para convites em volume, configure um SMTP próprio.

## 2. API no Heroku

```bash
heroku create <nome-da-api>
heroku config:set \
  SUPABASE_URL=https://<projeto>.supabase.co \
  SUPABASE_SERVICE_ROLE_KEY=<service_role> \
  CRYPTO_KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))") \
  API_URL=https://<nome-da-api>.herokuapp.com \
  WEB_ORIGIN=https://<url-da-vercel> \
  -a <nome-da-api>
git push heroku main
```

- O build usa o `packageManager` (pnpm) e o script `heroku-postbuild`, que compila só a API. O `Procfile` sobe `node apps/api/dist/server.js`.
- **Não** defina `PERMITIR_URL_PRIVADA` em produção, porque isso abre SSRF.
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

## 4. Primeiro teste com a Evolution

1. Crie a conta em `/criar-conta`.
2. Em **Conexões → Nova conexão**, informe a URL **pública** da Evolution, o nome da instância e o token da instância. O CRM sobrescreve o webhook dessa instância para `API_URL/webhooks/evolution/...`.
3. Mande uma mensagem de outro celular para o número conectado. O lead deve aparecer em Mensagens e no Funil, na primeira etapa.
4. Pontos a conferir, porque a documentação pública da Evolution v2 é incompleta:
   - se o webhook foi salvo, em `GET /webhook/find/<instancia>` na Evolution (campos `enabled`, `events` e `headers`);
   - se a mídia recebida aparece no chat (download por `getBase64FromMediaMessage`);
   - se o áudio gravado no navegador chega como mensagem de voz;
   - contatos que chegam como `@lid`. Mensagens ignoradas geram `warn` no log, que se lê com `heroku logs --tail`.
