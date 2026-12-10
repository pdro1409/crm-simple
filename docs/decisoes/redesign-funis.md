# Decisões — Redesign do funil (referência DataCrazy)

Frente `REDESIGN-FUNIS`. Plano de implementação: `docs/plano-redesign-funis.md`.

## Decisões

1. **Escopo dividido com a frente `trocar-cards-por-negocios`, por dono do dado.** Aqui: tudo o que é do funil e da tela. Lá: tudo o que é do card como negócio (número #, valor e soma em R$, produto, atividades, campos adicionais, selo Pessoa/Empresa, "+ Novo negócio"). Esta frente vai primeiro para a `main`; a de negócios troca a fonte do card, da tabela e do gráfico de lead para negócio.
2. **Barra lateral "Pipelines" no lugar das abas**, com grupos reais (`funil_grupos`, `funis.grupo_id`, `on delete set null (grupo_id)`) e ordem dos funis (`funis.posicao`). Cada funil continua alvo de arrasto do card (vai para a primeira etapa).
3. **Três visões** — Quadro, Tabela (reusa `TabelaLeads`/`CartoesLeads`) e Gráfico (leads por etapa com taxa de passagem) — na URL (`?visao=`). O Gráfico não é o dashboard da frente de negócios.
4. **Ordenação global** (`?ordem=`): último contato (recente/antigo), criação (recente/antiga), nome. Vale para quadro e tabela; sai do menu da coluna.
5. **Intervalo** por `leads.criado_em`, padrão "Todo o período", chip sempre visível (`?intervalo=` ou `?de=&ate=`).
6. **Busca e Filtros no cabeçalho**; os 4 atalhos rápidos saem (continuam no Sheet de Filtros).
7. **Cor da etapa** em `etapas.cor`, paleta nomeada de 12 cores; backfill mantém a cor que cada etapa tinha. Mudar o tipo sem mandar cor aplica a cor padrão do tipo.
8. **Etapas gerenciadas no quadro** (`funis.gerenciar`): "+ Nova coluna", menu da coluna (editar nome e cor, mover, ganho/perdido, excluir com destino dos leads) e reordenar arrastando.
9. **Card** com os dados que o lead já tem; nenhum texto falso de valor ou produto.
10. **Fidelidade visual só no funil** (8 px, links sublinhados, maiúsculas, borda superior colorida). Registrado no `DESIGN.md`.
11. **Celular**: uma coluna por vez com scroll-snap, Pipelines em Sheet, tabela em cartões.
12. **Menu ⋮ do cabeçalho**: Editar funil (nome, descrição, grupo), Duplicar, Excluir, Atualizar. "Ver automações deste funil" ficou de fora: a tela de Automações não filtra por funil.

## Ordem das migrations

As migrations desta frente são `20261209172819_redesign_funis.sql` e `20261209172820_redesign_funis_indices.sql` (índices de `leads` à parte, para travar só `leads`; a principal trava `leads` antes de `funis`/`etapas`, na ordem do webhook). As da frente de negócios ficaram com timestamp posterior (e depois das de perfil e conversas) (`20261209230000_negocios.sql`, `20261209230001_negocios_storage.sql`, `20261209230002_negocios_indice_mensagens.sql`) e rodam depois destas.
