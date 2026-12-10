# Decisões — IA no atendimento

Frente `ia-atendimento`.

## Decisões

1. **✨ Melhorar texto na caixa de envio**, com quatro modos (Corrigir, Mais claro, Mais formal, Mais simpático) e prévia com Usar / Tentar de novo / Descartar. O texto do campo só muda quando o atendente escolhe Usar; enquanto a prévia carrega ou está aberta, o campo fica travado. Não aparece no modo Nota interna.
2. **Chamar atenção para o recurso**: balão explicativo na primeira vez (guardado por usuário no navegador), selo "Novo" até 3 usos (contagem da API, vale em qualquer aparelho) e um anel que pulsa quando o texto passa de 40 caracteres (parado para quem pede menos movimento).
3. **Copiloto sob demanda**: "Sugerir resposta" gera 3 sugestões a partir das últimas 20 mensagens da conversa (mídia vira rótulo, áudio usa a transcrição; notas internas não entram). Clicar só coloca o texto na caixa. Sugestões e prévia não transformam URL em link.
4. **Transcrição automática de todo áudio recebido** via Groq (Whisper), em tarefa de fundo, mostrada abaixo do player. Um `pendente` com mais de 5 minutos aparece como erro.
5. **Sem interruptor nem permissão nova**: quem pode enviar mensagem usa Melhorar e Copiloto.
6. **Cotas**: Melhorar e Copiloto com 500 usos por dia por empresa e 20 por minuto por usuário; transcrição com cota própria, 500 por dia por empresa e 30 por dia por conversa, para que áudios de um cliente não tirem o recurso dos atendentes. O uso conta no pedido, mesmo que o provedor falhe. Dia de Brasília; registros com mais de 40 dias são apagados.
7. **Gemini e Groq só na API**, por REST, com `GEMINI_API_KEY`, `GEMINI_MODEL` (padrão `gemini-3.6-flash`, raciocínio "minimal" com queda para "low"), `GROQ_API_KEY` e `GROQ_MODEL`. Sem chave, os botões aparecem desabilitados com "IA não configurada". A chave nunca vai ao front e o conteúdo das conversas não vai para o log.
8. **Limpeza do que volta do modelo**: tira caracteres invisíveis, cercas de código e aspas em volta; uma apresentação ("Segue:", "Aqui está:") só sai quando ocupa uma linha sozinha e o original não começa com a mesma palavra. A reescrita que perder uma variável `{{...}}` é recusada.
