# Decisões — Importar e exportar automações

Frente `importar-automacoes`.

## Decisões

1. **Formato próprio do Atendy** (`atendy-automacoes`, versão 1), em JSON: uma ou várias automações, rascunho ou publicada. Funil, etapa, tag e atendente vão por nome, não por id, para o arquivo servir em outra conta. Mídia não é exportada: o nó volta como "arquivo faltando" e pede o arquivo de novo.
2. **A importação aceita o formato do Atendy e o do DataCrazy.** Uma tela de correspondência sugere o item da conta pelo nome e oferece "Criar" para funil, etapa e tag que não existem. Tudo entra como rascunho desligado, para a pessoa revisar antes de ligar.
3. **Mapeamento do DataCrazy**: "criar negócio" vira "mover etapa", que já cria o negócio quando ele não existe. "Criar lead" e departamentos não têm equivalente e são ignorados com aviso na tela.
4. **Nó novo "Menu de opções"**: manda um texto numerado com até 10 opções e aceita a resposta pelo número ou pelo texto da opção. Resposta que não bate recebe uma nova tentativa ("Não entendi, responda com o número da opção"); na segunda, ou sem resposta dentro do tempo limite (padrão de 1 dia), o fluxo segue pela saída "não entendeu".
5. **Permissão**: importar e exportar exigem `automacoes.editar`.
6. **Limites da importação** ficam na API: arquivo de até 900 KB, 300 referências e 100 itens criados por importação, mais o limite de chamadas por conta.
7. **Arquivos reais de clientes nunca entram no repo**: os testes usam uma exportação do DataCrazy anonimizada.
8. **Lista de conversas mostra o atendente do lead**: o atendente principal ou, sem ele, quem responde a conversa, com foto e primeiro nome na linha da etapa.
