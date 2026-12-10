# Decisões — Acesso por funil

Frente `acesso-por-funil`.

## Decisões

1. **Alcance de funis no cargo**: "Vê todos os funis" ou "Só os funis em que está". A participação fica em `funil_membros` e se edita na lista "Pessoas neste funil" de cada funil. Funis e negócios fora do alcance somem da leitura (RLS) e a API recusa mover negócio para um funil fora dele.
2. **Alcance de leads no cargo**, opção própria: todos, dos seus funis, ou só onde é atendente principal. Vale como filtro das listagens (Leads, quadro, tabela e gráfico do Funil, busca do "Novo negócio"), não como barreira de RLS: a decisão foi não esconder a ficha de quem chega por outro caminho.
3. **Conversas não mudam**: quem vê a conversa vê a ficha do lead nela, e pode mexer no negócio dentro do funil em que ele já está, mas não levá-lo a um funil fora do alcance.
4. **Dashboard**: para quem tem "Só os funis em que está", os números de negócio (ganhos, perdidos, em aberto, ticket médio, conversão, ganhos por atendente, "Funil agora") ficam nos funis do alcance; os de atendimento (mensagens, conversas, leads novos, primeira resposta, por dia) continuam sendo da empresa inteira.
5. **Fluxo disparado à mão** não confere o alcance de quem disparou: o nó "mover etapa" leva ao funil que o editor do fluxo escolheu. Quem dispara escolhe o fluxo, não o destino.
6. **Mudança de alcance em tempo real**: a tabela `alcance_sinais` avisa as telas abertas para recarregarem o que listam quando o cargo ou a participação num funil muda.
7. **Ordem de deploy**: a migration vai antes da API, porque o `GET /api/eu` passa a chamar `alcance_do_membro`.
