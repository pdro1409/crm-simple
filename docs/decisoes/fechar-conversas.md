# Decisões — Fechar conversas (atendimento #N) e redesenho de Mensagens

Frente `fechar-conversas`. Referência visual: tela de Multiatendimento do DataCrazy. O plano completo, com as tabelas de cada regra, está em `docs/plano-fechar-conversas.md`.

## Decisões

1. **Atendimento numerado por empresa**: cada ciclo da conversa é um atendimento com número sequencial da conta (`#N`, como protocolo). As conversas que já existiam ganharam um atendimento aberto, numerado pela data de criação.
2. **Situação da conversa**: aberta, em espera, finalizada ou arquivada. Arquivada é "não quero contato": a mensagem do lead entra no histórico, mas não soma não lidas, não toca som, não dispara automação nem entra ou reentra no funil. Finalizada é "terminei, pode voltar".
3. **Lead volta a escrever**: finalizada abre o atendimento seguinte com o atendente principal do lead, ou na fila sem ele; em espera, retoma com o mesmo responsável. Chamada perdida não reabre.
4. **Envio do nosso lado**: o atendente reabre ou retoma (e vira responsável); o eco do celular reabre sem responsável; automação e mensagem agendada nunca reabrem. Em arquivada nada sai: a caixa bloqueia, o passo da automação é pulado e a agendada é cancelada. Motivo: um follow-up automático não deve devolver a conversa à fila sem ninguém agir.
5. **Finalizar**: direto, sem diálogo, mensagem de encerramento nem motivo. Limpa o responsável e as não lidas. Toast com "Desfazer" por 5 s, só para quem finalizou ou admin; o responsável anterior vem do evento gravado, nunca da tela.
6. **Em espera**: prazo opcional com os atalhos do agendamento. Volta sozinha quando o lead escreve ou o prazo vence (o agendador da API cuida do prazo), com o mesmo responsável.
7. **Abas exclusivas**, nesta precedência: Arquivadas, Finalizadas, Em espera, Em automação (aberta, sem responsável e com fluxo rodando), Em atendimento (com responsável), Na fila. "Com falha" se sobrepõe às outras, para que uma falha de envio nunca fique escondida. Os contadores respeitam o escopo e os filtros ativos.
8. **Minhas / Todas** saiu das abas e virou o seletor do título. "Minhas" quer dizer: minhas em Em atendimento; minhas ou sem dono em Em espera e Com falha; atendidas por mim por último em Finalizadas e Arquivadas.
9. **Visibilidade de finalizada e arquivada**: sem responsável, ela não volta para a fila do número. Fica visível só para o último responsável (quem atendia, ou quem finalizou ou arquivou sem responsável), para quem vê todas e para o admin. Motivo: finalizar não pode abrir a conversa de um atendente para os colegas.
10. **Troca de atendente** só em conversa aberta ou em espera; na finalizada ou arquivada pede para reabrir. "Atendente ▸" no funil e em Leads age na conversa aberta ou em espera mais recente do lead.
11. **Permissões**: finalizar, espera, retomar, reabrir, arquivar e desarquivar valem para quem pode responder à conversa. "Finalizar todas desta aba" só para admin.
12. **Automação**: ação nova "Finalizar atendimento". O gatilho "Atendimento finalizado" ficou para uma frente de pesquisa de satisfação, porque a resposta da pesquisa reabriria o atendimento.
13. **Tela no modelo do DataCrazy**: o item da lista mostra só foto com selo do canal, nome, prévia, pílula de espera (azul até 2 h, vermelha depois) e data; etapa, tags e responsável saíram da lista e do cabeçalho do chat e ficaram na ficha (bloco Atendimento). O chat tem fundo branco, cabeçalho por grupo e avisos do sistema em pílula; a bolha enviada continua azul claro para manter o contraste de citação, áudio, links e tiques. A ficha ficou em seções (Ações, Atendimento, Negócios, Perfil, Notas, Endereço, Histórico em linha do tempo).
14. **Fora desta frente**: pastas com nome, respostas rápidas, motivo e mensagem de encerramento, listas, campo Site, campos personalizados. A assinatura continua sendo regra da empresa, sem botão para alternar.
