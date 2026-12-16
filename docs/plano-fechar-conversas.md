# Plano: fechar conversas (atendimento #N) e redesenho de Mensagens

Frente `pdro1409/fechar-conversas`. Referência visual: telas de Multiatendimento do DataCrazy (prints da pessoa, 2026-12-16). Decisões fechadas no grilling de 2026-12-16; vão para `docs/decisoes/fechar-conversas.md` no merge.

## Decisões

### Atendimento (banco e API)

1. **Situação da conversa**: `conversas.situacao` (`aberta` | `em_espera` | `finalizada` | `arquivada`), `espera_ate timestamptz` (só em espera, opcional) e `atendimento_id` (atendimento atual).
2. **Tabela `atendimentos`**: `id`, `conta_id`, `conversa_id`, `numero` (sequência por conta, `unique (conta_id, numero)`), `aberto_em`, `aberto_por` (membro ou nulo), `finalizado_em`, `finalizado_por` (membro ou nulo = automação). Contador em `contas.proximo_atendimento` (ou tabela própria), travado na hora de numerar.
3. **Backfill**: cada conversa existente ganha um atendimento aberto, numerado por `conversas.criado_em` (mais antiga = #1). Todas começam `aberta`.
4. **Lead escreve** (`registrar_mensagem_recebida`):
   - `finalizada` → novo atendimento #N+1, situação `aberta`, responsável = atendente principal do lead (`leads.responsavel_id`) ou nulo (fila; rodízio e automação de entrada seguem como hoje).
   - `em_espera` → `aberta`, mesmo atendimento, mesmo responsável, `espera_ate` nulo.
   - `arquivada` → mensagem registrada, conversa continua arquivada, **sem** somar não lidas, sem som (o front ignora), sem disparar automação e sem reentrada no funil.
5. **CRM envia**:

   | Quem | finalizada | em_espera | arquivada |
   |---|---|---|---|
   | atendente (chat) | novo atendimento, responsável = ele | retoma | bloqueado (409 `conversa_arquivada`) |
   | automação | não reabre (mensagem entra no histórico) | continua em espera | não envia: passo pulado, motivo "conversa arquivada" |
   | celular (eco) | novo atendimento, sem responsável (fila) | retoma | continua arquivada |
   | agendada que vence | não reabre | continua em espera | cancelada, motivo "conversa arquivada" |

6. **Finalizar**: direto, sem diálogo. Limpa `conversas.responsavel_id` e zera `nao_lidas`. Toast "Atendimento #N finalizado" com **Desfazer** (5 s) que reabre o mesmo atendimento com o responsável anterior. Sem mensagem de encerramento, sem motivo.
7. **Em espera**: prazo opcional (atalhos "Sem prazo", "Daqui a 1 hora", "Amanhã às 9h", "Segunda às 9h", "Escolher data…", iguais ao agendamento). Volta a `aberta` quando o lead escreve ou o prazo vence (o agendador da API cuida do prazo); na volta pelo prazo, som de alerta e aviso "Espera encerrada" no chat. Mesmo responsável.
8. **Reabrir** (finalizada) abre atendimento novo com quem reabriu como responsável. **Desarquivar** volta como `finalizada`. **Retomar** (em espera) volta a `aberta`.
9. **Permissões**: Finalizar, Em espera, Retomar, Reabrir, Arquivar, Desarquivar = quem pode responder a conversa (responsável, quem vê todas, admin). "Finalizar todas desta aba" só admin, com confirmação e quantidade. Finalizar e arquivar zeram não lidas; arquivada sai do badge de Mensagens e do título da aba.
9b. **Visibilidade de finalizada/arquivada** (decidido em 2026-12-16, depois da revisão de segurança): a conversa guarda o último responsável (`conversas.ultimo_responsavel_id`, gravado ao finalizar e ao arquivar). Finalizada ou arquivada sem responsável fica visível só para esse último responsável e para quem vê todas (admin/`conversas.ver_todas`), e não para todos os atendentes do número. Quando o lead volta e a conversa cai na fila, a regra de fila de sempre vale de novo.
10. **Automações**: ação nova "Finalizar atendimento" (permissão `automacoes.editar`). Sem gatilho "Atendimento finalizado" nesta frente.
11. **Atendente pelo funil e pela tela de Leads**: item "Atendente ▸" (membros + "Assumir") no menu do card do funil e na linha de Leads. Muda `conversas.responsavel_id` da conversa mais recente do lead; mesma regra de permissão de transferir. Na fila → em atendimento.
12. **Eventos no histórico**: atendimento iniciado, finalizado, em espera, retomado, arquivado, desarquivado, atendente alterado. Aparecem na timeline da ficha e como aviso em pílula no chat.

### Abas da lista

Exclusivas, nesta ordem de precedência:

| Aba | Ícone lucide | Regra |
|---|---|---|
| Arquivadas | `Archive` | `situacao = arquivada` |
| Finalizadas | `CircleCheck` | `situacao = finalizada` |
| Em espera | `FolderClock` | `situacao = em_espera` |
| Em automação | `Bot` | aberta, sem responsável, com execução `ativa`/`esperando` na conversa |
| Em atendimento | `Inbox` | aberta com responsável |
| Na fila | `Clock` | aberta, sem responsável, sem fluxo rodando |

**Com falha** (`TriangleAlert`) se sobrepõe: conversa não arquivada cuja última mensagem enviada pelo CRM tem `status = falhou`. Contador vermelho quando > 0.

Ordem visual da fileira (como o print): Em atendimento · Na fila · Em espera · Em automação · Finalizadas · Com falha · Arquivadas.

- Título "Nome da aba ▾" + contador; o ▾ escolhe **Minhas / Todas** (substitui as abas de hoje; atendente sem "ver todas" só tem Minhas). Em "Na fila" e "Em automação" o escopo não se aplica.
- Contadores: respeitam escopo e filtros ativos, vêm de uma única consulta (função SQL), atualizados pelo Realtime com debounce.
- Filtro "Status" de hoje (não lidas, aguardando resposta, respondidas) continua no painel Filtros.

### Topo da lista

- Campo "Pesquise seus contatos" (busca de hoje) com lupa dentro.
- `CalendarClock`: popover com as mensagens agendadas de todas as conversas.
- `SquarePen`: nova conversa.
- Linha do título: "Aba ▾" + contador, **Filtros** (contador de ativos), `⋯` ("Marcar todas como lidas"; "Finalizar todas desta aba", só admin).

### Item da lista (fiel ao print)

Foto (com selo do canal WhatsApp), nome (negrito se não lida), prévia (em `primaria-texto` se não lida), à direita pílula de espera e data/tempo. Sem etapa, tags, atendente, contador numérico ou selo de menção. Pílula de espera = tempo desde a mensagem mais antiga do lead ainda sem resposta (`12m`, `3h`, `119h`), azul suave até 2 h, vermelha com `Timer` depois; só aparece quando há espera.

### Cabeçalho do chat

Esquerda: foto, nome (🎂), seletor de número embaixo. Direita: `#N` (`texto-3`), botão da situação, `⋮`, botão do painel. Etapa, responsável e tags saem do cabeçalho.

| Situação | Botão | `⋮` |
|---|---|---|
| aberta | Finalizar (contorno azul, `CircleCheck`) | Em espera…, Arquivar |
| em espera | Retomar | Finalizar, Arquivar |
| finalizada | Reabrir | Arquivar |
| arquivada | Desarquivar | — |

### Mensagens

Fundo branco (sai a textura bege), cabeçalho do grupo com foto, nome e hora ("Lead Exemplo • 07:56"; nome do lead na cor estável dele), bolhas sem rabinho, enviada continua azul claro `#D9E8FF`. Avisos do sistema em pílula cinza central ("Atendente Teste finalizou o atendimento #14803", "Atendimento #14812 iniciado", "Espera encerrada").

### Ficha do lead (Mensagens e gaveta de Leads)

Ordem: cabeçalho (foto, nome editável, `↗` abre o lead em Leads, tags em chips + "+ Adicionar tags") · **Ações** ("+ Adicionar negócio", "+ Executar automação" com as automações publicadas de gatilho manual) · **Atendimento** (só em Mensagens: atendente da conversa, atendente principal, número/conexão, etapa) · **Negócios** · **Perfil** (rótulo à esquerda, valor à direita: Nome, E-mail, Telefone(s), Documento, Data de nascimento, Empresa) · **Notas** (anotações de hoje; campo novo em caixa azul clara com borda à esquerda) · **Endereço principal** (recolhido por padrão) · **Histórico** (timeline vertical: bolinha com ícone, linha, cartão com texto e autor/data; filtro por tipo).

Fora: "Adicionar lista", "Site", campos personalizados, "Adicionar +" do histórico.

### Caixa de envio

Ícones à esquerda: `Plus` (anexar), `Bot` (executar automação nesta conversa), `CalendarClock` (agendar; a seta do enviar some), `PenLine` (assinar), `Sparkles` (IA), `Mic`. Campo em pílula com emoji dentro à direita; enviar aparece com texto ou anexo. Mensagem/Nota acima do campo. Em conversa arquivada: caixa bloqueada com "Conversa arquivada" + Desarquivar. Sem respostas rápidas.

### Celular (< md)

Lista com busca, título ▾ + Filtros e a fileira das 7 abas-ícone (44 px cada). Cabeçalho do chat: voltar, foto, nome com `#N` embaixo, botão da situação só ícone (com rótulo acessível), `⋮` (com o seletor de número), ficha. Caixa: `Plus` e `Mic` visíveis, o resto num `⋯` que abre folha de baixo. Ficha em tela cheia. Toast acima da caixa de envio.

### Fora da frente

Pastas com nome, respostas rápidas, motivo e mensagem de encerramento, gatilho "Atendimento finalizado", listas, campo Site, campos personalizados.

## Entrega

Dois PRs, base `main`: (1) migrations + pgTAP; (2) API + web. Checagens: `pnpm lint && pnpm typecheck && pnpm test && pnpm test:db`.
