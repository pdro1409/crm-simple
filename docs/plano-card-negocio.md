# Plano · Card do negócio completo (referência DataCrazy)

Frente `card-negocio-datacrazy`. O card do quadro passa a ser cópia do card do DataCrazy (print aprovado):

```
┌─────────────────────────────────────────────┐
│ (J)  Jeferson - Ma…  [👤 Pessoa]    #10274  │  avatar 32 · nome truncado · selo · número cinza
│      Sem produto                             │  link azul sublinhado (produtos)
│ (L)  Luan Leal                               │  atendente principal (como hoje)
│ [💵] R$ 0,00                                 │  link azul sublinhado → campo no próprio card
│ [📅] 01/09/2026                              │  entrada (criado_em do negócio)
│ [⏱] Sem atividades                    (wa)  │  próxima atividade pendente · ícone WhatsApp
│ [≡+] Campos adicionais                  (+)  │  link → popover campos · + nova atividade
│ ─────────────────────────────────────────── │
│ [GO] [SDR]                              🏷   │  tags · editar tags (como hoje)
└─────────────────────────────────────────────┘
```

A linha "Último contato" sai do card (o print não tem). O ⋯ (menu) e a bandeira de ganho/perdido continuam.

## 1. Decisões de produto (aprovadas)

1. **Selo Pessoa/Empresa**: derivado do documento do lead. CNPJ → "Empresa" (ícone `Building2`); CPF ou sem documento → "Pessoa" (ícone `User`). `leads.documento_mascarado` com `/` = CNPJ. Sem campo novo.
2. **Número #**: sequência por conta (#1, #2…), nunca reaproveita (negócio excluído não devolve número). Negócios existentes numerados por `criado_em, id`. Busca do funil acha por `#123` ou `123` (além de nome/telefone).
3. **Produtos**: catálogo por conta (nome, preço). Negócio tem **itens** (produto × quantidade × preço; o preço é copiado do catálogo ao adicionar e é editável no item). Produto usado em algum negócio não se apaga: arquiva (some da escolha, continua nos itens).
   - Link sob o nome: "Sem produto" / "Plano anual" / "Plano anual +2" (primeiro item por ordem de inclusão).
4. **Valor**: `negocios.valor_manual`.
   - Itens mudam (incluir, alterar, remover) e `valor_manual = false` → `valor = soma(quantidade × preço)` (sem itens: valor fica como está).
   - Editar o valor (card, painel, criação) → `valor_manual = true`; a soma deixa de sobrescrever.
   - "Usar soma dos produtos" (painel e popover de valor, só com itens) → `valor_manual = false` e recalcula.
   - Migração: negócios com valor preenchido ficam `valor_manual = true`.
5. **Atividades**: por negócio. Título (1–200), data e hora (`vence_em`), responsável (membro; padrão quem cria), feita/não feita. Sem lembrete nesta frente.
   - Card: próxima pendente (menor `vence_em` sem `feita_em`) — "Ligar · amanhã 14:00"; vermelho (`text-perigo`) se `vence_em < agora`; sem pendente, "Sem atividades" em cinza. Clicar abre popover com a lista (pendentes primeiro; marcar feita; criar).
   - "+" na linha de campos adicionais = **nova atividade** (popover com título, data, hora).
6. **Campos adicionais**: definidos **por funil** em "Editar funil" (nome 1–60, tipo `texto | numero | data | lista | sim_nao`, opções para lista 1–50 de 1–60 chars, ordem). Tipo não muda depois de criado. O negócio mostra os campos do funil em que está; ao mudar de funil, valores de campos de outro funil ficam guardados e ocultos (voltam se o negócio voltar).
   - Card: link "Campos adicionais" (sempre azul sublinhado; com valores preenchidos, "Campos adicionais (3)") → popover com os campos do funil, editáveis.
7. **Onde se edita**: card (popovers rápidos) + painel do negócio (`?negocio=`) com seções completas Produtos, Atividades e Campos adicionais.
8. **Permissões**:
   - `produtos.gerenciar` (nova, grupo Configurações): cadastro de produtos. Ninguém ganha na migração; Administrador tem por acesso total. Não entra em `criar_cargos_padrao`.
   - `funis.gerenciar` (existente): definir campos do funil.
   - `negocios.editar` (existente): itens, valor, usar soma, atividades (criar, editar, concluir, apagar), valores dos campos.
   - Ver: produtos e campos do funil → todo membro da conta; itens, atividades e valores de campo → quem vê o negócio (mesma regra de `negocios_select`).
   - Sem `negocios.editar`: links do card viram texto/abrem só leitura; valor vira texto comum.

## 2. Banco — `supabase/migrations/20261210020222_card_negocio.sql`

Uma transação (`begin; … commit;`), `set local lock_timeout = '5s'` como nas anteriores. Não editar migrations antigas.

- `conta_contadores (conta_id uuid pk references contas on delete cascade, ultimo_negocio integer not null default 0 check (>= 0))`. Sem policy (nem select): só a função de numeração.
- `negocios.numero integer` — trigger `before insert` (`negocios_numerar`, security definer, `search_path = ''`): `insert into conta_contadores … on conflict (conta_id) do update set ultimo_negocio = conta_contadores.ultimo_negocio + 1 returning ultimo_negocio` (a linha travada serializa por conta). Ignora `numero` vindo no insert (sempre sobrescreve). Backfill com `row_number() over (partition by conta_id order by criado_em, id)`, contador = máximo por conta, depois `set not null` e `unique (conta_id, numero)`.
- `negocios.valor_manual boolean not null default false`; backfill `true` onde `valor is not null`.
- `produtos (id, conta_id, nome text check 1–120 trim, preco numeric(14,2) not null check >= 0, arquivado_em timestamptz, criado_em, atualizado_em, unique (id, conta_id))` + índice único `(conta_id, lower(trim(nome))) where arquivado_em is null`.
- `negocio_itens (id, conta_id, negocio_id → negocios (id, conta_id) on delete cascade, produto_id → produtos (id, conta_id) on delete restrict, quantidade integer not null check 1–99999, preco numeric(14,2) not null check >= 0, criado_em clock_timestamp(), atualizado_em, unique (negocio_id, produto_id))`. Índices `(negocio_id, criado_em)`, `(produto_id)`.
- Trigger `after insert or update or delete on negocio_itens` (`negocio_itens_somar`, statement por linha): se o negócio tem `valor_manual = false` e tem ≥ 1 item → `valor = soma`. Função SQL `usar_soma_negocio(p_conta_id, p_negocio_id)` (service_role): erro `sem_itens` (P0001 ou errcode próprio) se não houver itens; senão `valor_manual = false`, `valor = soma`; devolve o valor.
- `negocio_atividades (id, conta_id, negocio_id → negocios cascade, titulo text check 1–200 trim, vence_em timestamptz not null, responsavel_id uuid, foreign key (conta_id, responsavel_id) references membros (conta_id, usuario_id) on delete set null (responsavel_id), feita_em timestamptz, feita_por uuid references auth.users on delete set null, criado_por uuid references auth.users on delete set null, criado_em, atualizado_em)`. Índices `(negocio_id, vence_em) where feita_em is null`, `(negocio_id, criado_em)`, `(responsavel_id) where not null`.
- `funil_campos (id, conta_id, funil_id → funis (id, conta_id) on delete cascade, nome text check 1–60 trim, tipo text check in (...), opcoes text[] (lista: 1–50 itens, cada 1–60 chars, sem repetir; outros tipos: null), posicao integer not null default 0, criado_em, unique (id, conta_id), unique (id, funil_id))` + índice único `(funil_id, lower(trim(nome)))`.
- `negocio_campo_valores (negocio_id → negocios cascade, campo_id → funil_campos (id, conta_id) cascade, conta_id, valor jsonb not null, atualizado_por uuid → auth.users set null, atualizado_em, primary key (negocio_id, campo_id))`. Validação de formato na API; o banco só garante `jsonb_typeof(valor) in ('string','number','boolean')`.
- Catálogo: recriar `cargo_permissoes_chave_valida` com `produtos.gerenciar`.
- RLS select: `produtos`, `funil_campos` → `conta_id = (select minha_conta())`; `negocio_itens`, `negocio_atividades`, `negocio_campo_valores` → `conta_id = minha_conta() and (sou_admin() or negocio_id in (select n.id from negocios n))` (como `negocio_arquivos_select`). `conta_contadores` com RLS ligado e sem policy.
- Grants: `authenticated` só select (como o resto); funções `revoke all … from public, anon, authenticated` e `grant execute … to service_role` onde a API chama.
- Realtime: `produtos, negocio_itens, negocio_atividades, funil_campos, negocio_campo_valores`.
- pgTAP: `supabase/tests/card_negocio_test.sql` cobrindo numeração (sequência, concorrência lógica, não reaproveita, ignora numero passado, backfill), soma (manual × automático, remover último item, `usar_soma_negocio`), FKs entre contas (produto de outra conta, campo de outro funil/conta), cascatas (excluir negócio/funil/lead), RLS (membro sem ver o lead não vê itens/atividades/valores; outra conta não vê produtos), catálogo. Ajustar `cargos_test.sql` se ele conta chaves.
- Regerar tipos: `pnpm db:types` (Supabase local **desta worktree**, `crm-cards`, portas 60xxx).

## 3. API (`apps/api/src/rotas/`)

Tudo filtra por `conta_id` do membro; "lead visível" = mesma checagem das rotas de negócio existentes. Erros no padrão de `erros.ts`.

| Rota | Exige | Notas |
|---|---|---|
| `POST /api/produtos` `{ nome, preco }` | `produtos.gerenciar` | 409 `nome_repetido` |
| `PATCH /api/produtos/:id` `{ nome?, preco?, arquivado? }` | `produtos.gerenciar` | mudar preço não mexe em itens existentes |
| `DELETE /api/produtos/:id` | `produtos.gerenciar` | 409 `produto_em_uso` se tem itens (o front oferece arquivar) |
| `POST /api/negocios/:id/itens` `{ produtoId, quantidade?=1, preco? }` | `negocios.editar` + lead visível | produto da conta e não arquivado; se já existe no negócio, soma a quantidade |
| `PATCH /api/negocio-itens/:id` `{ quantidade?, preco? }` | idem | |
| `DELETE /api/negocio-itens/:id` | idem | |
| `PATCH /api/negocios/:id` `{ titulo?, valor? }` (existe) | idem | `valor` presente → `valor_manual = true` |
| `POST /api/negocios` (existe) | idem | `valor` informado → `valor_manual = true` |
| `POST /api/negocios/:id/usar-soma` | idem | 409 `sem_itens`; devolve `{ valor }` |
| `POST /api/negocios/:id/atividades` `{ titulo, venceEm, responsavelId? }` | idem | responsável = membro da conta (padrão: quem cria) |
| `PATCH /api/negocio-atividades/:id` `{ titulo?, venceEm?, responsavelId?, feita? }` | idem | `feita: true` grava `feita_em`/`feita_por`; `false` limpa |
| `DELETE /api/negocio-atividades/:id` | idem | |
| `POST /api/funis/:id/campos` `{ nome, tipo, opcoes? }` | `funis.gerenciar` | posição = fim |
| `PATCH /api/funil-campos/:id` `{ nome?, opcoes? }` | `funis.gerenciar` | tipo imutável; tirar opção não apaga valores (o front mostra o valor antigo marcado "fora da lista") |
| `PUT /api/funis/:id/campos/ordem` `{ ids }` | `funis.gerenciar` | ids = exatamente os campos do funil |
| `DELETE /api/funil-campos/:id` | `funis.gerenciar` | apaga os valores (cascade) |
| `PUT /api/negocios/:id/campos/:campoId` `{ valor }` | `negocios.editar` + lead visível | campo do funil **atual** do negócio; `null`/`''` apaga. Validação: texto ≤ 1000; número finito; data `YYYY-MM-DD` válida; lista ∈ opções; sim_nao booleano |

Catálogo da API (`permissoes.ts`): `produtos.gerenciar` no grupo Configurações. Testes em `apps/api/test/card-negocio.test.ts` (permissões, outra conta, lead invisível, validações, soma × manual, numeração visível na resposta) e ajustes nos testes que listam o catálogo.

## 4. Web

- **Catálogo** (`lib/permissoes.ts`): `produtos.gerenciar` → "Gerenciar produtos" no grupo Configurações (teste de igualdade com a API).
- **Consulta do quadro** (`filtros-funil.ts`): o select do negócio traz `numero, valor_manual`, `itens:negocio_itens(id, quantidade, preco, criado_em, produto:produtos(id, nome))` ordenado por `criado_em`, a próxima atividade pendente (`negocio_atividades` com `feita_em=is.null`, ordem `vence_em`, `limit 1` no embed, ou equivalente que o PostgREST aceite), contagem de valores de campos, e o lead com `documento_mascarado`. Busca: `#123`/`123` filtra `numero`.
- **CardFunil** igual ao desenho acima. Tokens do projeto (`text-primaria` para links azuis sublinhados, como o "Sem atendente"); selo com `rounded-full`, borda e fundo `primaria-suave`, ícone 12 px, texto 11–12 px; número `text-texto-3 tabular-nums`. Valor: clique → `<input inputMode="decimal">` com máscara R$ no lugar do link; Enter/blur salva (PATCH), Esc cancela, erro volta o valor e avisa. Cada link/ícone para o arrasto (`bloquear`, como os botões atuais) e não abre o card.
- **Popovers do card**: Produtos (lista de itens com qtd × preço e subtotal, adicionar produto por combobox do catálogo, remover; total e "Usar soma dos produtos" se `valor_manual`), Atividades (lista + nova), Nova atividade (+), Campos adicionais (campos do funil editáveis por tipo).
- **Painel do negócio**: seções Produtos, Atividades, Campos adicionais (mesmos componentes dos popovers, em tamanho de painel) e o número `#N` no cabeçalho.
- **Configurações → Produtos** (`/configuracoes/produtos`, `produtos.gerenciar`): lista com busca, criar, editar nome/preço, arquivar/desarquivar, excluir (409 em uso → sugere arquivar). Seguir `TagsPagina`.
- **Editar funil**: seção "Campos adicionais" (criar, renomear, opções da lista, reordenar, excluir com confirmação dizendo que apaga os valores).
- **Realtime**: invalidações para as tabelas novas (como `negocios`/`negocio_arquivos`).
- **Estados** (docs/estados-telas.md): carregando, vazio, erro, sem permissão, nomes longos (truncar com `title`), muitos itens (+N), atividade atrasada, campo de lista com valor fora da lista, celular (popover vira sheet onde já é o padrão).

## 5. Docs

`docs/decisoes/card-negocio.md` com as decisões da seção 1 e as de implementação; `docs/estados-telas.md` com as telas novas.

## 6. Entrega

Dois PRs, como em negócios: (1) migration + pgTAP + tipos + docs de decisão; (2) API + web.
