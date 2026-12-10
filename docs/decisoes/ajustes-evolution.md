# Decisões — Ajustes da Evolution

Frente `ajustes-evolution`.

## Decisões

1. **Visto de "lida" em `#0284C7`** (token `--color-lida`), no lugar do azul do WhatsApp `#53BDEB`. O status já chegava certo à tela; o azul claro sobre a bolha enviada (`#D9E8FF`) tinha contraste de 1,7:1 e parecia um ✓✓ cinza. O novo fica com 3,3:1 na bolha e 4,1:1 na pílula de mídia. Escolha confirmada pelo usuário.
2. **Log de toda chegada de editar e apagar** (`webhook: apagar/editar`), inclusive quando o evento é descartado, com `via`, `resultado` e `motivo`. Nunca entram telefone nem texto; o jid vai só como tipo (`pn`, `lid`, `grupo`, `ausente`) e os ids são cortados em 128 caracteres. Descarte de grupo, status ou broadcast vai como `info`; os demais como `warn`. Objetivo: saber pelo log do Heroku se a Evolution mandou o evento e por que ele não virou nada.
3. **Tipo de mensagem não suportado** fica gravado em `mensagens.dados.tipo_original` (sem coluna nova, sem mexer em `registrar_mensagem_recebida`), e o log traz só a estrutura do payload (chaves e tipos, sem valores). A bolha mostra o nome amigável quando ele é conhecido; o nome técnico não aparece na tela.
4. **Mensagens antigas "não suportadas" não são reprocessadas**: o conteúdo original não foi guardado.
5. **`messages.update` com status DELETED só gera log**; o apagamento continua valendo pelos caminhos que já existiam.
