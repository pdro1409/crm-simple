# Plano — Automações do funil

Frente `automacoes`. O admin desenha fluxos num canvas (React Flow): um gatilho seguido de ações e de nós de controle. Quem roda os fluxos é um worker durável, com a fila guardada no Postgres.

Entrega em 3 PRs, cada uma com base `main`. A seguinte só começa depois do merge da anterior:

1. **Banco + motor + API** (esta PR). Nada aparece na tela; tudo é testável pela API.
2. **Editor e lista**: tela Automações, editor React Flow, publicar e validar, horário comercial.
3. **Monitoramento e conversa**: contador por nó, aba Execuções, bloco "Automações" na conversa e no card (Parar e Executar).

## Decisões de produto

### Grafo
- Canvas livre. O grafo precisa ser um **DAG**: sem ciclos e com junção permitida (dois ramos podem apontar para o mesmo nó).
- **Um gatilho por fluxo.** Ele é sempre o nó inicial e não pode ser apagado.
- O rascunho pode estar inválido. **Publicar** exige um grafo válido:
  - todo nó alcançável a partir do gatilho;
  - configuração de cada nó completa;
  - sem ciclo;
  - no máximo 200 nós.
- Saída sem aresta = fim da execução.

### Gatilhos
| Tipo | Filtros | Origem do evento |
|---|---|---|
| `lead_entrou_etapa` | `etapaId`; `motivos` (vazio = todos: `entrada`, `reentrada_automatica`, `manual`, `automacao`) | trigger em `lead_movimentos` |
| `lead_novo` | `conexaoId` (opcional) | `registrar_mensagem_recebida` (lead criado) |
| `mensagem_recebida` | `conexaoId` (opcional); `palavraChave` (opcional, contém, sem diferenciar maiúsculas) | trigger em `mensagens` (`origem = 'lead'`) |
| `tag_aplicada` | `tagId` | trigger em `lead_tags` |
| `manual` | nenhum | `POST /api/leads/:id/automacoes/:automacaoId/disparar` |

"Lead parado na etapa há X" **não** é gatilho próprio. Monta-se com *entrou na etapa → Esperar X → Condição "está na etapa?"*.

### Reentrada (opção do fluxo)
- `apos_terminar` (padrão): se o lead já tem uma execução ativa desse fluxo, o gatilho é ignorado. Quando ela termina, o lead pode entrar de novo.
- `uma_vez`: o lead que já teve qualquer execução desse fluxo nunca entra de novo.
- `reiniciar`: a execução ativa é cancelada (motivo "reiniciada") e uma nova começa.
- Nunca há duas execuções ativas do mesmo fluxo para o mesmo lead (índice único parcial).
- Todo gatilho ignorado é registrado (`automacao_gatilhos_ignorados`) com o motivo.
- **Proteção extra:** no máximo 20 execuções criadas por lead por hora, somando todos os fluxos. Passou disso, o gatilho é ignorado com o motivo "limite de execuções". Isso protege contra ciclo entre fluxos.

### Nós
| Tipo | Config | Saídas |
|---|---|---|
| `gatilho` | `{ tipo, ...filtros }` | `padrao` |
| `enviar_mensagem` | `{ tipo: 'texto'\|'imagem'\|'documento', texto, midia?: { path, mime, nome }, textoSemNome?, soHorarioComercial (padrão true) }` | `padrao` |
| `mover_etapa` | `{ etapaId }` (qualquer funil) | `padrao` |
| `rodizio` | `{ usuarioIds: uuid[] (1..50), soSemResponsavel (padrão true) }` | `padrao` |
| `definir_responsavel` | `{ usuarioId, soSemResponsavel (padrão false) }` | `padrao` |
| `aplicar_tag` / `remover_tag` | `{ tagId }` | `padrao` |
| `esperar_tempo` | `{ quantidade, unidade: 'minutos'\|'horas'\|'dias' }`, entre 1 min e 30 dias | `padrao` |
| `esperar_resposta` | `{ quantidade, unidade }`, entre 1 min e 30 dias | `respondeu`, `nao_respondeu` |
| `esperar_horario_comercial` | `{}` | `padrao` |
| `condicao` | `{ teste: 'tem_tag' (tagId) \| 'esta_na_etapa' (etapaId) \| 'tem_responsavel' \| 'horario_comercial' }` | `sim`, `nao` |

Ficam de fora: webhook HTTP externo, notificação ao atendente, campo customizado, IA, áudio na automação, peso e pausa no rodízio, feriados, fuso por conta e modelos prontos de fluxo.

### Enviar mensagem
- **Por onde sai:** pela conversa de contexto da execução. É a conversa da conexão do gatilho; se o gatilho não traz conexão, é a conversa com a mensagem mais recente do lead.
- **Variáveis:** `{{nome}}`, `{{primeiro_nome}}`, `{{responsavel}}`. Quando falta o nome, o trecho usa `textoSemNome` (se vazio, a variável vira texto vazio).
- **Origem e posse:** grava com `origem = 'automacao'`. **Não** dá a posse da conversa e **não** zera `nao_lidas`.
- **Falha e timeout:** usa o mesmo caminho `registrar_mensagem_enviada` → provedor → `confirmar_envio`/`falhar_envio`. Falha vira um passo `erro` e a execução segue. Timeout deixa a mensagem `pendente` e a execução segue. O atendente pode reenviar uma mensagem de automação que falhou (a regra do reenvio aceita `origem in ('crm','automacao')`). O eco `fromMe` também casa com `origem = 'automacao'`.
- **Conexão desconectada:** o nó termina em `erro` e a execução segue.
- **Teto por lead:** no máximo 10 mensagens `origem = 'automacao'` por lead a cada 24 h, somando todos os fluxos. Passou do teto, o nó fica `pulado`.
- **Ritmo por conexão:** no máximo 1 envio automático a cada 2 s por conexão. Quando ainda não é a vez, o nó é reagendado sem registrar passo.
- **Horário comercial:** com `soHorarioComercial`, se o horário estiver fechado, o nó é adiado até a próxima abertura (passo `adiado`).

### Rodízio
- Round-robin sequencial **por nó** (ponteiro em `automacao_rodizio_ponteiros (automacao_id, no_id)`), andando sob lock.
- **Conversa que recebe o responsável:** a conversa de contexto.
- **Quem é pulado:** quem não é mais membro da conta e quem não tem acesso à conexão da conversa (admin sempre tem). Se ninguém da lista pode receber, o passo fica `erro` e a execução segue sem responsável.
- Com `soSemResponsavel` e a conversa já com responsável, o passo fica `pulado` e o ponteiro não anda.

### Condições de saída (opção do fluxo)
| Condição | Padrão | Regra |
|---|---|---|
| `etapaFinal` | ligada | o lead está numa etapa `ganho` ou `perdido`. **Não vale** quando o gatilho é `lead_entrou_etapa` numa etapa `ganho` ou `perdido` (ex.: pós-venda ao entrar em Ganho); automático, sem opção nova. As outras condições continuam valendo. |
| `saiuEtapaGatilho` | ligada (só no gatilho `lead_entrou_etapa`) | `leads.etapa_id <> execucao.etapa_referencia`. O nó `mover_etapa` da própria execução atualiza `etapa_referencia`, então o movimento feito pela própria execução não conta. |
| `humanoRespondeu` | desligada | existe mensagem `direcao = 'saida'` com `origem = 'celular'`, ou com `origem = 'crm'` e `enviado_por` preenchido, nas conversas do lead depois de `iniciado_em` |
| `tagId` | nenhuma | o lead tem essa tag |

A checagem é feita **ao acordar, antes de cada nó**. Quando uma condição vale, a execução vira `cancelada` com o motivo.

### Horário comercial
- Cadastro por conta em `horarios_comerciais (conta_id, dia_semana 0..6, inicio, fim)`. Pode haver várias faixas por dia. O fuso é fixo em `America/Sao_Paulo`.
- **Conta sem nenhuma faixa = sempre aberto.**
- Funções: `horario_comercial_aberto(conta, instante)` e `proxima_abertura(conta, instante)`. A segunda devolve o próprio instante se o horário já está aberto, e procura até 14 dias à frente.

### Edição, versões e ciclo de vida
- Só quem tem **`automacoes.editar`** cria, edita, publica, pausa, ativa, duplica e exclui (antes dos cargos: só admin). Sem `automacoes.ver`, a pessoa vê só os fluxos `ativa`; com `mensagens.enviar`, dispara os de gatilho `manual` nos leads que pode ver.
- **Rascunho:** fica em `automacao_rascunhos`, visível só com `automacoes.ver`.
- **Publicar** cria uma `automacao_versoes` imutável (numero N+1), com o grafo, o gatilho, a reentrada e a saída. Se o fluxo estava em `rascunho`, ele vira `ativa`; se estava `pausada`, continua pausada.
- **Versão nova:** cada execução continua na versão em que começou.
- **Pausar:** não cria execuções novas, e as em andamento ficam congeladas (o worker não pega execução de fluxo pausado). **Ativar** exige uma versão publicada.
- **Excluir:** só com o fluxo pausado ou nunca publicado. É lógico (`excluido_em`) e cancela as execuções ativas.
- **Duplicar:** copia o rascunho e as opções para um fluxo novo, `rascunho`, com o nome "<nome> (cópia)".
- **Referência quebrada** (etapa, tag, membro ou conexão que não existe mais): o nó fica `erro` com a mensagem e o fluxo ganha `precisa_revisao = true`. Numa ação, a execução segue pela saída `padrao`; numa `condicao`, a execução termina com `erro`. Publicar uma versão nova zera `precisa_revisao`.

## Arquitetura do motor

### Eventos (outbox)
- `automacao_eventos (id bigserial, conta_id, tipo, lead_id, dados jsonb, criado_em, processado_em)`.
- Os eventos são gravados **na mesma transação** da mudança, por triggers `after insert` em `lead_movimentos`, `mensagens` (`origem = 'lead'`) e `lead_tags`. `lead_novo` é inserido por `registrar_mensagem_recebida` quando ela cria o lead, com a conexão no evento. A regra de entrada e reentrada no funil continua só nessa função.
- `automacoes_consumir_eventos(p_limite)` (SQL, `for update skip locked`; coluna `tentativas` para falhas passageiras), para cada evento:
  1. casa o evento com os fluxos `ativa` da conta pela versão publicada;
  2. aplica a reentrada e o limite de 20 por hora;
  3. cria as execuções com a conversa de contexto e `proximo_em = now()`;
  4. em `mensagem_recebida`, acorda as execuções do lead que estão em `esperar_resposta` (`proximo_em = now()`);
  5. marca o evento como processado.
- Eventos processados há mais de 30 dias são apagados pela limpeza do worker.

### Execuções
- `automacao_execucoes`: `status` (`ativa`, `esperando`, `concluida`, `erro`, `cancelada`), `no_atual`, `proximo_em`, `esperando` (jsonb), `etapa_referencia`, `conversa_id`, `conexao_id`, lease (`trava_token`, `trava_ate`), `tentativas`, `motivo_fim`.
- Índice único parcial `(automacao_id, lead_id) where status in ('ativa','esperando')`.
- `automacao_passos`: o histórico. Uma linha por nó executado, com `status` (`iniciado`, `ok`, `erro`, `pulado`, `adiado`), `saida`, `detalhe` e `mensagem_id`.

### Worker
- `apps/api/src/automacoes/worker.ts`. Sobe dentro do processo web quando `AUTOMACOES_WORKER=1`, e já está pronto para virar `worker: node apps/api/dist/worker.js` no `Procfile`.
- A cada 5 s:
  1. consome até 50 eventos;
  2. reivindica até 50 execuções vencidas (`automacoes_reivindicar`, `for update skip locked`, lease de 2 min). Só entram fluxos `ativa` e não excluídos;
  3. para cada execução: checa a saída e roda nós até um Esperar, um adiamento ou o fim (no máximo 50 nós por volta). Cada nó é gravado por uma função que confere o lease (`trava_token`).
- **Envio sem duplicar:** o passo `iniciado`, com o `mensagem_id`, é gravado **antes** de chamar o provedor. Se o worker cair e a execução for retomada com um passo `iniciado` de envio, o nó não reenvia (detalhe em "Retomada do envio", abaixo).
- **Erro inesperado** (banco ou rede): o lease é solto e a execução tenta de novo com espera crescente. Depois de 5 tentativas, termina em `erro`.
- **SIGTERM:** o worker para de pegar trabalho, devolve na hora as execuções reivindicadas que não começaram, termina as que estão rodando dentro dos mesmos 25 s, e o lease protege o que ficar pela metade.

## Contrato da API (novas rotas)

| Método | Rota | Quem | Corpo / efeito |
|---|---|---|---|
| POST | `/api/automacoes` | `automacoes.editar` | `{ nome, gatilho: { tipo, ... } }` → cria o fluxo `rascunho` com o rascunho só com o nó gatilho |
| PATCH | `/api/automacoes/:id` | `automacoes.editar` | `{ nome?, grafo?, reentrada?, saida? }`. Salva o rascunho (validação de forma, ainda não de publicação; teto de 256 KB) |
| POST | `/api/automacoes/:id/publicar` | `automacoes.editar` | valida tudo; 422 `grafo_invalido` com `{ erros: [{ noId?, mensagem }] }` |
| POST | `/api/automacoes/:id/pausar` | `automacoes.editar` | |
| POST | `/api/automacoes/:id/ativar` | `automacoes.editar` | 409 sem versão publicada |
| POST | `/api/automacoes/:id/duplicar` | `automacoes.editar` | → `{ id }` |
| DELETE | `/api/automacoes/:id` | `automacoes.editar` | 409 se estiver `ativa` |
| POST | `/api/automacoes/midia` | `automacoes.editar` | multipart `arquivo`, `tipo` (`imagem` \| `documento`) → `{ path, mime, nome }` em `midias/{conta}/automacoes/{uuid}.{ext}` |
| POST | `/api/leads/:id/automacoes/:automacaoId/disparar` | `mensagens.enviar` + lead visível | `{ conversaId? }`. Só fluxo `ativa` com gatilho `manual` |
| POST | `/api/automacao-execucoes/:id/parar` | quem vê o lead | cancela a execução (motivo "parada por <nome>") |
| PUT | `/api/horario-comercial` | `automacoes.editar` | `{ faixas: [{ diaSemana, inicio: 'HH:MM', fim: 'HH:MM' }] }` (substitui tudo; sem sobreposição; `inicio < fim`) |

## Banco: o que muda no que já existe
- `movimento_motivo` ganha o valor `automacao`, e `mensagem_origem` ganha `automacao`. Os dois ficam numa migration própria, antes das que usam os valores.
- `registrar_mensagem_enviada` ganha `p_origem` (padrão `'crm'`). Com `'automacao'`, ela não atribui responsável nem zera `nao_lidas`, e o `p_usuario_id` pode ser nulo.
- O eco em `registrar_mensagem_recebida`, `confirmar_envio` e `falhar_envio` passa a aceitar `origem in ('crm','automacao')`.
- `registrar_mensagem_recebida` insere o evento `lead_novo` quando cria o lead.

## RLS (só select; escrita só pela API)
- `automacoes`: com `automacoes.ver` vê tudo da conta; sem ela, `status = 'ativa' and excluido_em is null` (desde `20261209000511_cargos.sql`; antes, admin/atendente).
- `automacao_rascunhos`, `automacao_versoes` e `automacao_gatilhos_ignorados`: só com `automacoes.ver`.
- `automacao_execucoes` e `automacao_passos`: admin, ou `pode_ver_lead(lead_id)`.
- `horarios_comerciais`: qualquer membro da conta.
- `automacao_eventos`, `automacao_rodizio_ponteiros` e `conexao_ritmo_envio`: sem policy (só service role).
- Realtime: `automacao_execucoes` entra na publicação.

## Variáveis de ambiente
- API: `AUTOMACOES_WORKER=1` liga o worker no processo web (em produção, ligar no Heroku).

## Implementação da PR 1: detalhes e divergências

O que a implementação decidiu onde o plano não descia ao detalhe, ou onde ficou diferente:

- **Mídia do fluxo:** o upload fica em `midias/{conta}/automacoes/{uuid}.{ext}`, que só o admin lê (policy `midias_automacoes_select`, para a pré-visualização do editor). No envio, o worker **copia** o arquivo para `midias/{conta}/{conversa}/{uuid}.{ext}` e a mensagem aponta para a cópia. Assim o chat lê pela policy `midias_select` da fundação, sem abrir a pasta do fluxo para o atendente. A publicação e o worker conferem que o caminho é da própria conta e que o arquivo existe; arquivo sumido é referência quebrada.
- **Passos das esperas:** `esperar_tempo`, `esperar_resposta` e `esperar_horario_comercial` gravam um único passo, quando a espera termina (`ok` com a saída). Durante a espera, a execução fica `esperando` com `esperando = { tipo: 'tempo' | 'resposta' | 'horario_comercial', desde, ate }` (gravados pelo banco; ver "Correções da re-revisão") e `no_atual` no nó.
- **Envio adiado** (horário comercial fechado): passo `adiado` com `detalhe = adiado_ate:<instante>`; a execução continua `ativa`, no mesmo nó, com `proximo_em` na próxima abertura. Ritmo por conexão: reagenda sem passo, também `ativa`.
- **Variáveis:** `textoSemNome` substitui só `{{nome}}` e `{{primeiro_nome}}`. Sem responsável, `{{responsavel}}` vira vazio. Mensagem de texto que fica vazia depois das variáveis não sai: passo `erro` (`texto_vazio`).
- **Retomada do envio:** nunca reenvia sozinha. Antes de chamar o provedor, o worker marca o passo (`automacao_passos.provedor_em`, por `automacao_marcar_envio`). Na retomada de um passo `iniciado`:
  - mensagem `falhou` → passo `erro`;
  - mensagem `pendente` **sem** `provedor_em` (nunca foi ao WhatsApp: queda ou resposta perdida logo depois de gravar) → a mensagem vira `falhou` com o erro "Envio interrompido…", que o atendente pode reenviar pelo chat, e o passo fecha como `erro` (`envio_interrompido`). Não reenvia automaticamente porque a retomada pode acontecer minutos depois (lease + espera crescente), fora do horário e do contexto em que o nó decidiu enviar; e não fecha como `ok` porque a mensagem não saiu;
  - mensagem `pendente` **sem** `externo_id` e **com** `provedor_em` há menos de 10 min (relógio do banco) → o passo continua `iniciado` e a execução volta a checar quando fizer 10 min (o eco ou a confirmação ainda podem chegar);
  - a mesma situação com `provedor_em` há 10 min ou mais → a mensagem vira `falhou` ("Envio sem confirmação do WhatsApp…"), reenviável pelo atendente, e o passo fecha como `erro` (`envio_sem_confirmacao`). Não reenvia sozinho (duplicaria se tiver saído). 10 min é a mesma janela em que o eco `fromMe` casa com a pendente;
  - `pendente` com `externo_id`, enviada/entregue/lida → `ok`.
- **Rodízio com alguém que saiu da conta:** o rodízio pula a pessoa (como no plano) e o fluxo ganha `precisa_revisao`.
- **Rascunho:** a validação de forma exige exatamente um nó `gatilho` (o editor não deixa apagá-lo). O `gatilho_tipo` do rascunho acompanha o `config.tipo` desse nó.
- **Respostas da API:**
  - `POST /api/automacoes` → 201 com a automação e `rascunho`.
  - `PATCH` → a automação com `rascunho`. Forma inválida → 422 `grafo_invalido` com `erros`.
  - `publicar` → 422 com corpo `{ erro: { codigo: 'grafo_invalido', mensagem }, erros: [{ noId?, mensagem }] }`. Também confere se etapas, tags, membros, conexões e mídias existem na conta.
  - `pausar` um fluxo nunca publicado → 409 `automacao_nao_publicada` (o mesmo código de `ativar` sem versão).
  - `disparar` → 202 `{ eventoId }` (a execução nasce na próxima volta do worker). Atendente sem `conversaId` dispara pela conversa mais recente que ele vê.
  - `parar` uma execução já encerrada → 409 `execucao_encerrada`.
  - `PUT /api/horario-comercial` → `{ faixas }` como ficaram salvas.
- **Worker:** processa até 5 execuções ao mesmo tempo dentro da volta (cada uma com o seu lease). Reivindica no máximo 10 execuções por conta por volta (`automacoes_reivindicar(p_por_conta)`), e pula a execução parada num `enviar_mensagem` cuja conexão ainda não está na vez do ritmo. Com o ritmo de 2 s por conexão e a volta de 5 s, o ritmo efetivo de uma fila grande na mesma conexão fica perto de 1 envio por volta. Se um lote passar dos 2 min do lease (muitos timeouts do provedor), a execução recebe `lease_perdido`, é abandonada sem erro e retomada na volta seguinte, sem reenviar.

### Correções da revisão da PR 1

- **Fechar o nó e avançar numa transação só.** `automacao_avancar` recebe o passo do nó que terminou (`p_passo_status`, `p_passo_saida`, `p_passo_detalhe`, `p_passo_mensagem_id`, e `p_passo_id` para fechar o passo `iniciado` do envio, ou `p_passo_no_id`/`p_passo_no_tipo` para criar um). O motor usa isso em todos os nós. Os nós com efeito (`mover_etapa`, `rodizio`, `definir_responsavel`, `aplicar_tag`, `remover_tag`) fazem efeito + passo + avanço dentro da própria função (`p_no_id`, `p_proximo_no`; `p_proximo_no` nulo conclui a execução), então o rodízio não anda duas vezes por queda. `automacao_registrar_passo` continua existindo, mas o worker não usa mais.
- **Defesa extra:** `automacoes_reivindicar` devolve `passo_final_status`/`passo_final_saida`: o último passo final (não `iniciado` nem `adiado`, com saída) do `no_atual`. Se existir, o worker segue pela saída gravada sem rodar o nó.
- **Lease renovado:** sempre que `automacao_avancar` mantém o lease, `trava_ate = now() + p_lease_segundos` (o worker passa o mesmo lease da reivindicação). Como o motor avança depois de cada nó, o lease é renovado antes de cada nó seguinte.
- **Evento que falha não trava a fila.** `automacoes_consumir_eventos` isola cada evento (`begin … exception`): o que falha fica processado com `automacao_eventos.erro = '<sqlstate>:<mensagem>'` (só service role lê) e um `warning` no log do banco. `etapa_referencia` e `disparado_por` só são gravados se a etapa e o usuário ainda existem. No worker, falha no consumo vira log e a volta segue para `reivindicar`.
- **Esperar resposta por ordem de chegada.** Ao entrar na espera, o banco grava `esperando.desde` (relógio do banco) e `esperando.desde_evento`: o id do último evento do lead, lido sob a trava do lead (a mesma de `registrar_mensagem_recebida`). Respondeu = existe evento `mensagem_recebida` do lead com id maior. Uma mensagem atrasada, com horário antigo do WhatsApp, conta se chegou depois do início. O consumidor só acorda esperas cujo marco é anterior ao evento. Espera que continua no mesmo nó mantém `desde` e `desde_evento`.
- **Pausar e ativar** passaram para as funções `pausar_automacao`/`ativar_automacao` (com `p_conta_id`), que mudam o fluxo e marcam `automacao_execucoes.pausada` na mesma transação. O índice da fila (`automacao_execucoes_fila_idx`) exclui `pausada`; o worker não relê execuções de fluxo pausado.
- **Disparo manual:** limite próprio de 30/min por usuário e 120/min por conta (`disparosPorMinutoUsuario`/`disparosPorMinutoConta`). Responde **409 `execucao_ativa`** se o lead já tem execução ativa desse fluxo **ou** um disparo dele ainda não consumido (clique duplo). Vale também para fluxo com reentrada `reiniciar`: para reiniciar à mão, o atendente para a execução e dispara de novo.
- **Teto de 10/24 h** conferido também dentro de `automacao_iniciar_envio`, sob a trava do lead (`p_teto_24h`). Quando atingido, a função devolve `status = 'pulado'` sem gravar nada e o nó fecha como `pulado` (`teto_24h`). A checagem antes do envio continua, como atalho.
- **Gatilhos ignorados:** o mesmo (fluxo, lead, motivo) não é gravado de novo dentro de 1 hora; a limpeza do worker (`automacoes_limpar_eventos`) apaga também os ignorados com mais de 30 dias e devolve o total apagado.
- **Mídia no envio:** se `automacao_iniciar_envio` devolve erro, a cópia da mídia só é apagada quando nenhuma mensagem aponta para ela (a transação pode ter sido gravada e só a resposta perdida).
- **`ultimo_erro`** guarda só um código curto (`banco:<sqlstate>`, `provedor:<tipo>`, `api:<codigo>` ou `interno`). O detalhe fica no log do worker.
- **Colunas de `automacao_execucoes` para o front:** `authenticated` tem `select` por coluna, **sem** `trava_token` e `trava_ate`. O front (PR 3) lista as colunas: `id, conta_id, automacao_id, versao_id, lead_id, conversa_id, conexao_id, evento_id, disparado_por, status, no_atual, proximo_em, esperando, etapa_referencia, tentativas, ultimo_erro, pausada, motivo_fim, iniciado_em, finalizado_em, atualizado_em`. `select *` falha com 42501. No Realtime, a PR 3 precisa conferir como os eventos de `automacao_execucoes` chegam com o grant por coluna (não verificado nesta PR). A resposta de `POST /api/automacao-execucoes/:id/parar` devolve as mesmas colunas.
- **`versao_imutavel`** só dispara em update das colunas da versão (todas menos `publicado_por`): apagar do Auth o usuário que publicou funciona e zera `publicado_por`.
- **SIGTERM:** o worker para de tirar execuções da fila da volta; as que foram reivindicadas e não começaram voltam na hora (`automacao_devolver_lease`, sem contar tentativa).
- **Migrations:** `20261208161253_automacoes_enums.sql` e `20261208161254_automacoes.sql` (padrão de transação e travas descrito em "Adaptações à main").

### Correções da re-revisão

- **Deadlock entre pausar/ativar/excluir/publicar e o consumidor.** As quatro funções travam a linha de `automacoes` com `for no key update` (antes `for update`, que conflita com a `key share` da FK que o consumidor e o worker pegam ao gravar execuções e passos). Pausar, ativar e excluir travam as execuções do fluxo **antes** do update em massa, na ordem do consumidor (`order by l.telefone`, `for no key update`). O consumidor trava a execução ativa do lead com `for no key update`. `parar_execucao` também passou para `for no key update`. Teste com concorrência real em `supabase/tests/automacoes_travas_test.sql` (duas conexões `dblink` com commit; com o `for update` antigo o teste dá `deadlock detected`).
- **Falha passageira no consumo não perde o evento.** No `exception when others` por evento, `sqlstate in ('40P01','40001','55P03')` não marca o evento: soma `automacao_eventos.tentativas` e o evento volta na próxima volta. Na 5ª vez fica processado com o erro, como os outros erros (que continuam marcando `erro` na hora). Os eventos seguintes do mesmo lead no lote também ficam para a próxima volta, para não passarem na frente. Os adiados não contam no total devolvido.
- **Status do fluxo relido no consumo.** Antes de criar a execução, o consumidor relê `automacoes.status`/`excluido_em` com `for key share` (não espera pausar/ativar). Fluxo pausado nesse meio-tempo → a execução nasce com `pausada = true`; excluído ou rascunho → não cria. `automacoes_reivindicar` passou a rechecar também `not x.pausada` sob a trava da linha. Resta uma janela: pausar ainda não commitado quando o consumidor relê; a execução nasce com `pausada = false`, mas o worker não a roda (só reivindica de fluxo `ativa`) e ativar/excluir tratam a linha normalmente.
- **Tempo das esperas pelo relógio do banco.** O motor não manda mais `desde`/`ate`: manda `{ tipo, duracao_ms }` (tempo, resposta) ou `{ tipo, ate }` (horário comercial, com o `ate` vindo de `proxima_abertura`, que agora também usa o `now()` do banco). `automacao_avancar` grava `desde = now()`, `ate = now() + duração` e `proximo_em = ate`; espera que continua mantém `desde`, `ate` e `desde_evento` (o horário comercial pode trocar o `ate`). `automacoes_reivindicar` devolve `agora_banco` (o `now()` da reivindicação), e o motor decide vencimento da espera e idade do envio sem confirmação por ele. A opção `agora` do motor saiu.
- **Retomada de envio sem confirmação:** ver "Retomada do envio" acima (10 min pelo relógio do banco).
- **SIGTERM:** `parar()` devolve na hora (`automacao_devolver_lease`) as execuções reivindicadas que ainda não começaram, sem esperar os trabalhadores; a volta só termina depois dessas devoluções.
- **Eventos por volta:** 50 (antes 100).

### Adaptações à main (permissões por número, iniciar conversa, foto do lead)

- **Nenhuma função substituída foi redefinida pela main.** `registrar_mensagem_recebida`, `registrar_mensagem_enviada`, `confirmar_envio`, `falhar_envio` e `atualizar_status_mensagem` continuam só na fundação e nesta migration; as migrations novas da main (`foto_lead`, `permissoes_conexao`) não tocam nelas. `iniciar_conversa` (nova) não grava mensagem nem movimento, então não gera evento.
- **Visibilidade (`ver_todas`).** A RLS de `automacao_execucoes` e `automacao_passos` usa `lead_id in (select lead_id from conversas)`, e `conversas` já segue a policy nova da main (responsável, ou linha da conexão e sem responsável, ou `ver_todas`). Quem tem `ver_todas` vê as execuções dos leads de conversas atribuídas a outros (teste novo no pgTAP de RLS). A API (`leadVisivel`, `conversaVisivel`, `conversasVisiveisDoLead`) usa `carregarAcesso`/`podeVerConversa` da main.
- **Rodízio e definir responsável** já seguiam a regra de destino da transferência da main: admin, ou quem tem a linha da conexão em `usuario_conexoes` (qualquer perfil; as flags `ver_todas`/`iniciar_conversa`/`transferir` não contam para ser responsável). Sem mudança de código.
- **Iniciar conversa:** a conversa nasce sem mensagem (`ultima_mensagem_em` nula) e com responsável. Na escolha da conversa de contexto (consumidor e disparo manual), ela fica por último (`nulls last`), então o fluxo usa a conversa por onde o lead realmente fala. Mensagem do CRM nessa conversa conta como `humanoRespondeu`.
- **Foto do lead:** sem impacto no motor. O ambiente de teste limpa também `fotos-leads`.
- **Migrations no padrão da main:** `20261208161254_automacoes.sql` roda em `begin; … commit;` com `set local lock_timeout = '5s'` e, antes de qualquer DDL, `lock table leads, conversas, mensagens, lead_movimentos, lead_tags in access exclusive mode` (mesma ordem de `20261208160000_permissoes_conexao.sql`) e `lock table contas, conexoes, etapas in share row exclusive mode` (alvos de FK: o modo que `add foreign key` pede, que não conflita com leitura nem com a checagem de FK que o webhook faz depois de travar o lead; com access exclusive, um webhook que já leu a conexão e espera o lead fecharia um ciclo). `auth.users` (FK) e `storage.objects` (policy) ficam com a trava do próprio comando, sob o mesmo `lock_timeout`. A de enums também ganhou `begin`/`lock_timeout`/`commit`, sem `lock table` (`add value` só trava o tipo). As duas são aplicadas em produção pela integração no push para a `main`.

### Pendências

- **Mídia de automação:** cota de armazenamento por conta e limpeza da mídia órfã (arquivos em `{conta}/automacoes/` que nenhum rascunho ou versão usa, e cópias de envio que ficaram sem mensagem quando a remoção falhou ou foi pulada na dúvida).

## PR 2: grupos e conflito de edição

Parte de backend da PR 2 (o editor e a lista vêm depois, no front). Migration `20261209080221_automacoes_grupos_rascunho.sql` (padrão `begin` + `lock_timeout`; trava só `automacoes` e `automacao_rascunhos`, nessa ordem, a mesma de `publicar_automacao`). Testes: `supabase/tests/automacoes_grupos_test.sql` e `apps/api/test/automacoes-grupos.test.ts`.

A migration nasceu como `20261208173135_…` e foi renomeada para `20261209080221_…` quando a main recebeu os cargos (`20261209000511_cargos.sql` e `20261209000512_cargos_storage.sql`): precisa rodar depois deles. Ela parte do estado da main: não redefine `sou_admin`, `tenho_permissao`, `pode_ver_lead`, `pode_ver_conversa` nem as policies de automação (que a de cargos trocou para `automacoes.ver`); só cria `automacao_grupos`, colunas novas, `salvar_rascunho_automacao` e a nova assinatura de `publicar_automacao` (que a de cargos não tocou).

### Permissões (cargos)
Segue o catálogo de `docs/decisoes/cargos.md` (o papel `admin`/`atendente` saiu; o Administrador é o cargo de sistema com acesso total):
- **API**: todas as rotas de escrita de automação (criar, salvar rascunho, nome e grupo, mídia, publicar, pausar, ativar, duplicar, excluir), as de grupos (`/api/automacao-grupos`) e `PUT /api/horario-comercial` exigem `automacoes.editar` (`exigir('automacoes.editar')`; acesso total sempre passa). Disparo manual: `mensagens.enviar` + lead visível. Parar execução: lead visível (sem chave), como a main deixou.
- **RLS**: sem mudança nesta PR. `automacoes` (todas), `automacao_rascunhos`, `automacao_versoes` e mídia do fluxo com `automacoes.ver` (sem ela, só os fluxos ativos, para o disparo manual). `automacao_grupos`: qualquer membro da conta, como os fluxos ativos (o nome do grupo não é sensível).
- **Web**: menu e rota `/automacoes` por `automacoes.ver` (`ExigePermissao`, como Mensagens/Funil/Leads); o editor `/automacoes/:id` também exige `automacoes.ver` na rota e, dentro, `automacoes.editar` (sem ela volta para a lista: não há editor só de leitura). Na lista, `automacoes.ver` mostra tudo (todos os status, grupos vazios, selos, filtro, gatilho e data) e `automacoes.editar` libera "Nova automação", os menus da linha e do grupo e o link para o editor. Configurações › Horário comercial pela chave `automacoes.editar` (`secoes.ts`).
- Quem só tem `automacoes.ver` (ex.: Supervisor padrão) vê a lista em modo leitura e não abre o editor. Escolha conservadora: o editor só de leitura fica para depois, se for pedido.

### Grupos (decisão de produto)
- Pastas criadas por quem tem `automacoes.editar`, com nome livre (1 a 60 caracteres, único por conta sem diferenciar maiúsculas nem espaços nas pontas, como as tags). Cada fluxo fica em no máximo um grupo; sem grupo = "Sem grupo".
- `automacao_grupos (id, conta_id, nome, criado_em)`; `automacoes.grupo_id` com FK composta `(grupo_id, conta_id)` e `on delete set null (grupo_id)`: apagar o grupo devolve os fluxos para "Sem grupo".
- RLS: qualquer membro da conta lê os grupos (sem `automacoes.ver`, a RLS ainda mostra os fluxos ativos; o front esconde grupo sem fluxo visível). Escrita só pela API.
- Duplicar mantém o grupo da original.

### Conflito de edição do rascunho (decisão: detectar, não sobrescrever em silêncio)
- O editor guarda o `automacao_rascunhos.atualizado_em` que carregou (string, **exatamente como veio** do Supabase ou da API; reformatar com `Date` perde os microssegundos e gera conflito falso) e manda como `baseAtualizadoEm` ao salvar e ao publicar.
- `salvar_rascunho_automacao` (SQL) trava a linha do rascunho e compara: mudou desde a base e sem `forcar` → não grava e devolve o atual. Conteúdo igual ao salvo não grava (o `atualizado_em` não muda). Quando grava: `atualizado_em = max(clock_timestamp(), anterior + 1 µs)` e `atualizado_por` = quem salvou.
- `publicar_automacao` ganhou `p_base_atualizado_em`: sob a trava do fluxo e depois a do rascunho, recusa (`rascunho_alterado`) se o rascunho mudou desde a base. A API sempre manda uma base: a do editor ou, sem ela, a do rascunho que acabou de validar. Assim a publicação não publica nem sobrescreve um rascunho que outra pessoa salvou no meio. Grava `atualizado_por` = quem publicou.
- Na tela: 409 `rascunho_alterado` → "Fulano alterou este fluxo agora" (`atualizadoPor.nome`), com as opções recarregar ou salvar por cima (`forcar: true`).

### "Alterações não publicadas"
Sem coluna nova: o front compara dois instantes que já existem.

```
versao_publicada_id is not null
and automacao_rascunhos.atualizado_em > automacao_versoes.publicado_em   -- a versão é a versao_publicada_id
```

Publicar grava os dois com o mesmo `now()`; salvar só muda `atualizado_em` quando o conteúdo muda, sempre para depois. Consulta do front (`automacoes.ver`, pela RLS):

```ts
supabase.from('automacoes').select(
  '*, rascunho:automacao_rascunhos(atualizado_em, atualizado_por), ' +
  'versao:automacao_versoes!automacoes_versao_publicada_fk(numero, publicado_em)')
```

(`rascunho` pode vir como objeto ou lista de um item, conforme o PostgREST classifique a relação; tratar os dois.) Nunca publicado (`versao_publicada_id` nulo) é "Rascunho", não "alterações não publicadas". O nome e o grupo não fazem parte da versão e não contam.

### O que o editor lê direto do Supabase (RLS, só select)
- Com `automacoes.ver`: `automacoes` (todas as colunas, inclusive `grupo_id`), `automacao_rascunhos` (`grafo`, `gatilho_tipo`, `reentrada`, `saida`, `atualizado_em`, `atualizado_por`), `automacao_versoes` (todas), `automacao_grupos`, `horarios_comerciais`, `funis`, `etapas`, `tags`, `membros`, `conexoes`, `usuario_conexoes`, e a mídia do fluxo em `midias/{conta}/automacoes/`.
- Sem `automacoes.ver`: `automacoes` ativas e não excluídas, `automacao_grupos`, `horarios_comerciais` e o resto da fundação; não lê rascunho nem versões.
- Nada faltava para o editor; a migration só acrescenta a tabela de grupos e as colunas novas.

### Contrato das rotas novas e alteradas (todas exigem `automacoes.editar`; sem ela → 403)

| Método | Rota | Corpo | Resposta | Erros |
|---|---|---|---|---|
| POST | `/api/automacao-grupos` | `{ nome }` (1..60, aparado) | 201 com o grupo `{ id, conta_id, nome, criado_em }` | 422 `corpo_invalido`; 409 `grupo_duplicado` "Já existe um grupo com esse nome." |
| PATCH | `/api/automacao-grupos/:id` | `{ nome }` | 200 com o grupo | 404 (outra conta ou inexistente); 409 `grupo_duplicado`; 422 |
| DELETE | `/api/automacao-grupos/:id` | | 204; os fluxos ficam sem grupo | 404 |
| POST | `/api/automacoes` | `{ nome, gatilho, grupoId? }` (uuid ou null) | 201 como antes (com `grupo_id`) | 422 `grupo_invalido` "Grupo não encontrado nesta conta." (outra conta ou inexistente) |
| PATCH | `/api/automacoes/:id` | `{ nome?, grafo?, reentrada?, saida?, grupoId?: uuid \| null, baseAtualizadoEm?: ISO com fuso, forcar?: boolean }` | 200 `{ ...automacao, rascunho, atualizadoEm }` (`atualizadoEm` = `rascunho.atualizado_em`, a base para o próximo salvamento) | 404; 422 `grafo_invalido`/`grupo_invalido`/`corpo_invalido`; **409 `rascunho_alterado`** com `{ erro, atualizadoEm, atualizadoPor: { usuarioId, nome \| null } \| null }` |
| POST | `/api/automacoes/:id/publicar` | `{ baseAtualizadoEm? }` | 200 `{ ...automacao, versaoId, rascunho, atualizadoEm }` (o rascunho como a publicação deixou: grafo normalizado, `atualizado_em = publicado_em`) | como antes, mais **409 `rascunho_alterado`** (mesmo corpo do PATCH) |

- Com `baseAtualizadoEm`, a checagem vale para o pedido todo: no 409 nada é gravado, nem nome nem grupo. Sem `baseAtualizadoEm`, o PATCH salva como antes (compatível).
- Mover de grupo (`grupoId`) e renomear não mexem no rascunho nem no `atualizado_em` dele.
- Nome e grupo continuam num `update` separado depois do rascunho (não fazem parte da comparação atômica).
