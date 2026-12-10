# Atendy CRM

> **Projeto de estudos.** Este repositório existe para aprender e praticar, não é um produto comercial nem tem suporte. O código pode mudar sem aviso, e nada aqui deve ser usado em produção com dados reais de clientes sem revisão própria.

CRM de atendimento por WhatsApp. A equipe atende os clientes numa caixa de entrada compartilhada, organiza os contatos num funil e automatiza respostas, usando a instância da [Evolution API](https://github.com/EvolutionAPI/evolution-api) que o próprio usuário hospeda.

## O que dá para fazer

- **Mensagens:** caixa de entrada em tempo real com texto, imagem, vídeo, áudio (player com onda e velocidade), documento, figurinha, localização, contato, enquete e chamada perdida; responder com citação, reagir, agendar envio, formatação do WhatsApp e assinatura com o nome do atendente.
- **Funil:** quadro kanban. O lead que manda a primeira mensagem entra no começo do funil, e quem já estava numa etapa final volta quando escreve de novo.
- **Leads:** ficha com e-mail, telefones extras, aniversário, CPF/CNPJ mascarado, empresa, endereço (preenchido pelo CEP) e anotações; tags.
- **Automações:** fluxos visuais com gatilhos e ações sobre o funil e as mensagens.
- **Horário comercial:** resposta automática quando o cliente escreve com a empresa fechada.
- **Equipe:** convite por e-mail, cargos com permissões por tela e ação, conexões de WhatsApp por empresa.

## Arquitetura

Monorepo [pnpm](https://pnpm.io/) com três partes:

| Pasta | O que é | Stack | Deploy |
|---|---|---|---|
| `apps/api` | API e webhook da Evolution. **Toda escrita** no banco passa por aqui. | Node 24, Express 5, TypeScript | Heroku |
| `apps/web` | Interface. Só **lê** do Supabase (com RLS) e assina o Realtime. | React 19, Vite, Tailwind v4, shadcn/ui | Vercel |
| `supabase/` | Migrations, testes pgTAP e configuração local. | Postgres, Auth, Realtime, Storage | Supabase |

Algumas regras que guiam o projeto:

- O usuário logado (`authenticated`) só tem `select`. Insert, update e delete acontecem na API, com a service role, depois de validar o JWT e as permissões do cargo.
- Toda tabela tem `conta_id`, e toda consulta filtra pela conta do membro (multiempresa).
- O token da Evolution é guardado cifrado (AES-256-GCM) e nunca volta para o navegador.
- A regra de entrada e reentrada no funil fica numa função SQL só (`registrar_mensagem_recebida`).

Mais detalhes em [`docs/plano-fundacao.md`](docs/plano-fundacao.md), nas decisões em [`docs/decisoes/`](docs/decisoes/) e no guia visual em [`DESIGN.md`](DESIGN.md).

## Rodando localmente

Pré-requisitos: Node 24, pnpm 10 e Docker (para o Supabase local).

```bash
pnpm install

# Banco local
npx supabase start
npx supabase db reset

# Variáveis de ambiente (preencha com os valores que o `supabase start` mostra)
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env

# Cria uma empresa e um usuário de teste
pnpm --filter api criar-conta --empresa "Loja Teste" --nome "Admin Teste" \
  --email admin@example.test --senha "senha-de-teste-123"

# Sobe API e web
pnpm dev
```

Para receber mensagens, é preciso uma instância da Evolution API v2 acessível pela API. Em desenvolvimento, `PERMITIR_URL_PRIVADA=1` em `apps/api/.env` permite apontar para `localhost`. Nunca use essa variável em produção.

## Checagens

```bash
pnpm lint && pnpm typecheck && pnpm test   # API e web
pnpm test:db                               # testes pgTAP (exige o Supabase local)
```

O CI (`.github/workflows/ci.yml`) roda as mesmas checagens em cada PR.

## Deploy

O passo a passo de Supabase, Heroku e Vercel está em [`docs/deploy.md`](docs/deploy.md). As migrations chegam à produção pela integração Supabase ↔ GitHub, no push para a `main`.

## Licença

Projeto pessoal de estudos, sem licença de uso definida. Fique à vontade para ler e se inspirar.
