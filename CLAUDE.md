# CRM Simples

CRM de atendimento por WhatsApp (Evolution API do cliente). Monorepo pnpm:

- `apps/api`: Express + TypeScript, deploy no Heroku. Toda escrita no banco passa por aqui (service role).
- `apps/web`: React + Vite + TypeScript + Tailwind, deploy na Vercel. Só lê do Supabase (RLS) e assina o Realtime.
- `supabase/`: migrations, testes pgTAP (`supabase/tests`) e config local.

Decisões da fundação: `docs/plano-fundacao.md`.

## Fluxo

- Branch base do PR: `main`
- Checagens: `pnpm lint && pnpm typecheck && pnpm test` e `pnpm test:db` (pgTAP; exige `npx supabase start`). O CI (`.github/workflows/ci.yml`) roda as mesmas.
- Migrations: `supabase/migrations/`. São aplicadas no Supabase de produção pela integração Supabase ↔ GitHub no push para a `main`. Agente nunca aplica no remoto à mão. Migration já na `main` não se edita: correção vai em migration nova.
- Decisões: `docs/decisoes/`

## Regras

- `authenticated` só tem `select`. Nenhuma policy de insert, update ou delete para o front.
- Toda tabela tem `conta_id`. Toda consulta da API filtra por `conta_id` do membro.
- Regra de entrada e reentrada no funil fica só na função SQL `registrar_mensagem_recebida`.
- Segredo de conexão (token da Evolution) fica cifrado em `conexao_segredos` e nunca volta ao front.
- Commits sem linha de autoria de IA.
