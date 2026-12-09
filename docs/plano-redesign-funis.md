# Plano · Redesign do funil (referência DataCrazy)

Frente `REDESIGN-FUNIS`. Fidelidade visual ao DataCrazy (prints na conversa de planejamento), só na tela do funil.
Vai para a `main` antes da frente `trocar-cards-por-negocios`, que depois troca a fonte do card (lead → negócio) e
preenche número #, valor (R$), produto, atividades, campos adicionais, selo Pessoa/Empresa e "+ Novo negócio".
**Nada disso entra aqui** — nem como texto falso ("R$ 0,00", "Sem produto").

## Regras do repo que valem para tudo

- `authenticated` só tem `select`. Toda escrita passa pela API (service role). Nenhuma policy de insert/update/delete.
- Toda tabela tem `conta_id`; toda consulta da API filtra por `conta_id` do membro.
- Migrations novas em `supabase/migrations/` (timestamp posterior a `20261209134413`). Migration já na `main` não se edita.
- Banco local é compartilhado entre worktrees: aplicar com `npx supabase migration up --local`, **nunca `db reset`**. Nunca tocar banco remoto.
- Depois das migrations: `pnpm db:types` (gera `apps/api/src/db/tipos.ts` e `apps/web/src/lib/tipos-db.ts`).
- Checagens: `pnpm lint && pnpm typecheck && pnpm test` e `pnpm test:db`.
- Sem commit. Commits (quando houver) sem linha de autoria de IA.

## 1. Banco (uma migration `..._redesign_funis.sql` + teste pgTAP `supabase/tests/redesign_funis_test.sql`)

- `funil_grupos (id, conta_id, nome text 1..60, posicao int, criado_em)`, `unique (id, conta_id)`, RLS só select para membro da conta (mesmo padrão de `automacao_grupos`). Realtime.
- `funis.grupo_id uuid null` → FK composta `(grupo_id, conta_id)` para `funil_grupos`, `on delete set null` (coluna grupo_id apenas; cuidado: `set null` em FK composta zeraria conta_id — usar `on delete set null (grupo_id)` do PG15+ ou trigger).
- `funis.posicao int not null` (backfill por `criado_em` por conta), `funis.descricao text null` (≤ 200).
- `etapas.cor text not null` com check na paleta: `cinza, azul, violeta, roxo, rosa, vermelho, laranja, ambar, verde, teal, ciano, indigo`. Backfill = cor de hoje: ganho → `verde`, perdido → `vermelho`, normal pela posição (índice 0-based entre todas as etapas do funil, `i % 10`) na ordem `azul, violeta, ambar, ciano, rosa, indigo, laranja, teal, roxo(=fuchsia), ... ` — mapear exatamente as 10 de `--color-etapa-1..10` hoje (blue, violet, amber, cyan, pink, indigo, orange, teal, fuchsia, sky); acrescentar tokens até fechar 12 (incluindo `cinza`, `verde`, `vermelho`). Os nomes finais da paleta são decisão do implementador, mas a cor de cada etapa existente não pode mudar.
- `criar_funil` passa a gravar `posicao` = última + 1 e as cores das etapas padrão. Etapa nova sem cor recebe a próxima cor da paleta (default na API).
- Funções novas (security definer, `search_path` fixo, `revoke` de public/authenticated, como as existentes): `reordenar_funis(p_conta_id, p_ids uuid[])`, `duplicar_funil(p_conta_id, p_funil_id, p_nome) returns uuid` (copia etapas: nome, tipo, cor, posicao; sem leads; grupo igual).
- Índices para ordenação/intervalo do quadro: `leads (etapa_id, criado_em desc)`, `leads (etapa_id, nome)`.
- Confirmar `funis`, `etapas`, `funil_grupos` na publicação `supabase_realtime`; se não estiverem, adicionar.
- pgTAP: RLS (outra conta não lê grupo), authenticated sem insert/update/delete, check de cor, backfill de posicao/cor, `duplicar_funil`, `reordenar_funis` rejeita id de outra conta, `on delete` de grupo zera só `grupo_id`.

## 2. API (`apps/api/src/rotas/funis.ts` + testes)

Tudo sob `exigir('funis.gerenciar')`, filtrando por `conta_id`.
- `PATCH /funis/:id` aceita `nome?`, `descricao?` (null limpa), `grupoId?` (null = sem grupo; grupo tem de ser da conta).
- `POST /funis/:id/duplicar` `{ nome }` → funil completo.
- `PUT /funis/ordem` `{ funilIds }` → `reordenar_funis`.
- `POST/PATCH/DELETE /funil-grupos[/:id]` `{ nome }`; `PUT /funil-grupos/ordem`.
- Etapas: `POST /funis/:id/etapas` e `PATCH /etapas/:id` aceitam `cor` (zod enum da paleta). Mover esquerda/direita usa o `PUT /funis/:id/etapas/ordem` que já existe.

## 3. Front — estrutura da tela (`apps/web/src/features/funil/`)

Layout de `FunilPagina`: `[BarraPipelines] [ Cabeçalho / LinhaChips / Visão ]`.

- **BarraPipelines** (substitui `AbasFunil`): título "Pipelines", busca, botão azul "+ Adicionar pipeline" (só `funis.gerenciar`), grupos recolhíveis (▾) com seus funis, "Sem grupo" no fim. Item ativo com fundo `primaria-suave`, ícone de funil (lucide `Filter`), ⠿ para reordenar (dnd-kit sortable, só `funis.gerenciar`; reordenar também por menu do item: subir/descer, mover para grupo). Criar/renomear/excluir grupo pelo menu do grupo. Cada funil é alvo de arrasto de card (mesma regra de `abaElegivel`/`idAba` em `destinos.ts`). Recolhe pela seta ← (estado em `localStorage`); abaixo de 1280 px começa recolhida. No celular (< 768 px) vira `Sheet` aberto por botão com o nome do funil.
- **Cabeçalho**: título do funil em maiúsculas grande (`text-2xl font-bold`), descrição abaixo em cinza. À direita: grupo segmentado de 3 ícones (Quadro `KanbanSquare`, Tabela `Table`, Gráfico `ChartPie`/`ChartBar`) → `?visao=quadro|tabela|grafico`; campo "Pesquisar..." (busca atual, `?q=`); botão "Filtros" com contador (abre o Sheet atual de filtros); botão "Ordenação" (menu); ⋮ com Editar funil (nome, descrição, grupo), Duplicar funil, Excluir funil (só `funis.gerenciar`) e Atualizar. "Novo funil" sai do cabeçalho. No celular: título, ícone de busca que expande, Filtros e ⋮ (visão e ordenação entram no ⋮).
- **LinhaChips**: chip "Ordenação  Mais recentes" e "Intervalo  Todo o período" (rótulo preto + valor azul, borda, `rounded-md`, como no print) — clicar abre o mesmo menu; um chip por filtro ativo ("Responsável · Lara" ×); "Limpar" quando há filtro; "N de M leads" à direita só com filtro ativo. Os 4 seletores rápidos da `BarraFiltros` saem (continuam no Sheet).
- **Ordenação global** (`?ordem=`): `contato_recente` (padrão), `contato_antigo`, `criacao_recente`, `criacao_antiga`, `nome`. Vale para quadro e tabela. Sai do menu ⋯ da coluna. `OrdemColuna` vira esse tipo; `useColuna`/`chaveColuna` e o mover otimista em `hooks-quadro.ts` respeitam a nova ordem.
- **Intervalo** (`?intervalo=hoje|7d|30d|90d|ano|tudo` ou `?de=AAAA-MM-DD&ate=AAAA-MM-DD`): filtra `leads.criado_em`; padrão `tudo`. Personalizado com dois campos de data. Vale para as 3 visões e entra em `aplicarFiltrosQuadro`/`chaveFiltros`.

## 4. Front — Quadro

Fundo do quadro cinza bem claro; colunas de ~310 px, fundo branco, borda `borda`, `rounded-lg` (8 px — exceção do funil), **borda superior de 4 px na cor da etapa**.
- Cabeçalho da coluna: bolinha na cor + nome em MAIÚSCULAS `font-semibold` (2 linhas no máx.), ⋯ à direita; linha de baixo: à direita "N leads" (o R$ à esquerda é da frente de negócios — deixar o espaço sem texto).
- Menu ⋯ da coluna (só `funis.gerenciar`; sem permissão o ⋯ some): Editar (nome + paleta de cores, em popover/dialog), Mover para a esquerda/direita, Marcar como ganho / perdido / normal, Excluir (reusa o fluxo de excluir etapa com "mover leads para").
- Colunas reordenáveis arrastando pelo cabeçalho (dnd-kit sortable horizontal no mesmo `DndContext`; o `collisionDetection` precisa separar arrasto de coluna × card — use `data.current.tipo`).
- "+ Nova coluna" no fim (botão cinza claro largo, como no print): vira campo inline; Enter cria, Esc cancela.
- Zonas Ganho/Perdido no arrasto continuam.
- Cor da etapa: `etapas.cor` → token CSS (`--color-etapa-<nome>`) em `cores-etapa.ts`; `corDaEtapa` passa a ler a coluna. Paleta no `index.css` (`@theme static`).

## 5. Front — Card (`CardFunil.tsx`)

Fundo branco, borda, `rounded-lg`, padding ~16 px, sombra leve. Sem barra colorida à esquerda, sem prévia, sem botão azul.
1. Avatar **redondo** 32 px (foto ou inicial em tom pastel) · nome `font-semibold text-base` truncado · (espaço do selo e do # fica para negócios) · ⋯ no canto superior direito visível no hover/foco (menu atual: Ganho, Perdido, Mover para etapa, Abrir conversa, Excluir).
   Abaixo do nome, alinhado ao nome: telefone formatado em cinza (12 px).
2. Linhas com ícone lucide à esquerda (16 px, cinza) e texto 13 px, gap ~8 px:
   - Atendente: mini avatar 16 px + nome; sem responsável → link azul sublinhado "Sem atendente" que, para quem pode transferir, abre menu de membros (rota `POST /conversas/:id/transferir`; checar permissão usada lá).
   - `Calendar` data de entrada (`criado_em`, `dd/mm/aaaa`).
   - `CalendarClock` "Último contato há 3h" / "Sem contato"; à direita ícone do WhatsApp (contorno) que abre a conversa, com ponto vermelho se `nao_lidas > 0` da conversa mais recente.
3. Divisor; tags (chips) à esquerda; à direita ícone `Tags` que abre popover de editar tags (`POST/DELETE /leads/:id/tags`, `leads.editar`).
4. Bandeira (fita em "V" no canto superior direito, como no print): verde em etapa `ganho`, vermelha em `perdido`.
Clique no card abre a conversa (como hoje). Links azuis sublinhados = exceção do funil.

## 6. Front — Tabela e Gráfico

- **Tabela**: reusa `TabelaLeads` (e `CartoesLeads` no celular) com a mesma busca, filtros, ordenação e intervalo, restrita ao funil, com coluna Etapa (pílula na cor). Paginação infinita como na tela Leads.
- **Gráfico**: barras horizontais por etapa (ordem do funil, cor da etapa), com a contagem e a taxa de passagem para a etapa seguinte (`etapa[i+1]/etapa[i]`, "—" se divisão por 0). Respeita filtros e intervalo. Sem lib nova se der (SVG/CSS); ler a skill de dataviz.

## 7. Celular (≥ 390 px)

Colunas com ~85% da largura e `scroll-snap` por coluna; Pipelines em Sheet; Tabela vira cartões; Gráfico já cabe.

## 8. Docs

- `DESIGN.md`: entrada no Registro de decisões descrevendo a exceção visual do funil (8 px, links sublinhados, maiúsculas, borda superior colorida) e a paleta nomeada de etapas, substituindo o que conflitar nas entradas de 2026-12-08 do funil.
- `docs/decisoes/redesign-funis.md`: decisões desta frente (o resumo das 15 respostas).

## Estados a cobrir

Carregando (esqueletos no formato novo), erro, funil vazio, nada encontrado com filtros, sem funis, sem permissão de gerenciar (sem ⋯ de coluna, sem "+ Nova coluna", sem "Adicionar pipeline", sem ⠿), nomes longos (truncar), muitos funis/grupos (rolagem da barra), muitas etapas (rolagem horizontal com setas atuais).
