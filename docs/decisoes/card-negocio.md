# Decisões — Card do negócio completo (referência DataCrazy)

Frente `card-negocio-datacrazy`. Plano: `docs/plano-card-negocio.md` (desenho do card, banco, API e telas).
Migration: `supabase/migrations/20261210020222_card_negocio.sql`.

## Produto (aprovadas)

1. **Card igual ao print do DataCrazy**: avatar, nome, selo, `#número`, link de produtos, atendente, valor, entrada, próxima atividade + WhatsApp, "Campos adicionais" + "+" (nova atividade), divisor e tags. "Último contato" e o telefone saem do card.
2. **Selo Pessoa/Empresa**: derivado do documento (CNPJ = Empresa; CPF ou sem documento = Pessoa). Sem campo novo.
3. **Número #**: sequência por conta, nunca reaproveitada; negócios antigos numerados por `criado_em, id`. Busca do funil por `#123` (só ele) ou `123` (ele e leads que casam).
4. **Produtos**: catálogo por conta (Configurações → Produtos, `produtos.gerenciar`); negócio tem itens (produto × quantidade × preço copiado e editável). Produto em uso não se apaga: arquiva.
5. **Valor**: soma dos itens enquanto `valor_manual = false`; digitar o valor (card, painel, criação) fixa (`valor_manual = true`); "Usar soma dos produtos" volta ao automático. Negócios que já tinham valor começam manuais.
6. **Atividades**: título, data e hora, responsável (padrão quem cria), feita. Card mostra a próxima pendente, em vermelho se atrasada. Sem lembrete.
7. **Campos adicionais por funil** (Editar funil, `funis.gerenciar`): texto, número, data, lista, sim/não; tipo imutável; valores de outro funil ficam guardados e ocultos.
8. **Edição**: popovers no card + seções completas no painel do negócio.

## Implementação

- **Numeração**: trigger `before insert` com `insert … on conflict do update` em `conta_contadores` (trava por conta até o commit). `numero` tem default 0 só para os tipos gerados; o trigger sempre sobrescreve e o check exige ≥ 1.
- **Soma**: trigger em `negocio_itens` trava o negócio antes de somar (comando separado), para não perder item sob concorrência. Negócio criado com valor nasce manual (trigger `negocios_valor_manual_inicial`).
- **`negocio_itens → produtos` sem `restrict`** (no action): produto em uso não se apaga, mas apagar a conta funciona qualquer que seja a ordem das cascatas.
- **Backfill** de `numero` e `valor_manual` num único `update` (negócios fica travada pouco tempo).
- **Erros da API**: `sem_itens` (409), `produto_em_uso` (409), `item_repetido` (409, inclusão concorrente do mesmo produto), `valor_grande` (422; total conferido em centavos antes de gravar), `campo_de_outro_funil` (422), `tipo_imutavel` (422). Até 200 campos por funil.
- **Realtime**: DELETE chega a todo assinante só com a chave primária; o front só reage se o id está em cache (não recarrega o quadro por exclusões de outras contas).
- **Campo data**: salva ao sair do campo ou no Enter, só com ano de 4 dígitos (não grava a cada tecla).
- **Busca `123`**: consulta prévia acha o negócio #123; se o lead dele também casa com a busca, todos os negócios desse lead entram.
- **⋯ do card** foi para o rodapé (ao lado das tags), para não disputar espaço com o número e a bandeira.

## Fora desta frente

Lembrete de atividade; produto com desconto; campos adicionais no lead; filtro do quadro por campo adicional ou atividade atrasada.
