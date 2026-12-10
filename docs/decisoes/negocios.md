# Plano — Negócios

Frente `trocar-cards-por-negocios`. O card do funil deixa de ser o lead e passa a ser um **negócio**: um lead pode ter vários negócios (abertos ou fechados), cada um com etapa, título, valor e arquivos. Entra também o **Dashboard** (atendimento, atendentes e negócios).

## Decisões de produto

1. **Negócio** é a entidade do funil. Um lead pode ter **vários negócios abertos ao mesmo tempo**, inclusive dois abertos no mesmo funil (só por criação manual).
   Aberto = etapa `normal`; fechado = etapa `ganho` ou `perdido`.
2. **Entrada e reentrada** (só em `registrar_mensagem_recebida`, mensagem do lead, não `from_me`):
   - lead novo → lead + negócio na etapa de entrada do funil da conexão (`entrada`);
   - lead existente **sem negócio aberto no funil de entrada da conexão** → negócio novo na etapa de entrada (`reentrada_automatica` se o lead já teve negócio fechado nesse funil, senão `entrada`);
   - lead com negócio aberto nesse funil → nada (mesmo tendo outros em outros funis).
   Negócio ganho/perdido **nunca é reaberto** automaticamente: fica como histórico.
3. **Automações**:
   - Gatilho de etapa (enum continua `lead_entrou_etapa`; rótulo "Negócio entrou na etapa") é **do negócio**: o evento e a execução guardam `negocio_id`.
     A reentrada do fluxo (`apos_terminar`, `uma_vez`, `reiniciar`) nesse gatilho conta **por negócio**; nos outros gatilhos, por lead (como hoje).
   - Saídas `etapaFinal` e `saiuEtapaGatilho` olham a etapa do negócio da execução; sem negócio, não se aplicam.
   - Nó "mover etapa": (1) execução com negócio e destino no mesmo funil → move esse negócio; (2) senão, o negócio aberto do lead no funil do destino (o mais recente);
     (3) sem negócio aberto nesse funil → cria um já na etapa de destino (`criado_por` null). A execução passa a apontar para o negócio movido/criado.
   - Gatilhos lead novo, mensagem recebida, tag aplicada e manual continuam do lead (execução nasce sem negócio).
4. **Valor**: `numeric(14,2)`, opcional, ≥ 0, BRL. O lead mostra **Ganho**, **Em aberto** e **Perdido** (somas calculadas na leitura) e a lista dos seus negócios (perdidos incluídos).
5. **Campos do negócio**: lead, funil, etapa, título (opcional, 1–120; vazio → card mostra o nome do lead), valor, `fechado_em`, `ganho_por`, `criado_por`, `criado_em`, `atualizado_em`.
   - `fechado_em` = instante em que entrou em ganho/perdido; limpo ao voltar para etapa normal.
   - `ganho_por` = no movimento para ganho, o usuário que moveu; se automático, o responsável da conversa mais recente do lead. Limpo ao sair de ganho.
   - Responsável continua sendo o da conversa. Sem motivo de perda e sem previsão de fechamento.
   - **Reabrir à mão** (arrastar de ganho/perdido para etapa normal) é permitido.
6. **Arquivos do negócio**: tabela `negocio_arquivos` + bucket privado `negocios`. PDF, imagens (jpg, png, webp), Word, Excel, texto; até 20 MB. Nome editável; baixar, renomear, apagar.
   **"Salvar no negócio"** na mensagem com mídia (documento/imagem) copia o arquivo para um negócio aberto do lead (pergunta qual se houver mais de um).
   Excluir negócio ou lead apaga os arquivos.
7. **Permissões** (catálogo de cargos):

   | Chave | Libera |
   |---|---|
   | `funil.mover` (existente) | Mover negócio de etapa ou de funil |
   | `negocios.editar` (nova, grupo Funil) | Criar negócio à mão, editar título e valor, enviar/renomear/apagar arquivos, "Salvar no negócio" |
   | `negocios.excluir` (nova, grupo Funil) | Excluir negócio (confirmação; apaga arquivos) |
   | `dashboard.ver` (nova, grupo Dashboard) | Tela do Dashboard (dados da conta inteira) |

   - Vê o negócio quem vê o lead (mesma regra de `leads`); arquivos seguem o negócio. A frente `acesso-por-funil` vai restringir por funil depois.
   - Migração: todo cargo com `leads.editar` **e** `funil.ver` ganha `negocios.editar`. `funil.ver` é o "ver" do grupo Funil e pré-requisito das outras chaves do grupo: sem ele o cargo ficaria num estado que a API recusa ao salvar (cargo com `leads.editar` e sem `funil.ver` não ganha a chave). `negocios.excluir` e `dashboard.ver` não vão para ninguém (o Administrador tem por acesso total).
   - `criar_cargos_padrao`: Supervisor e Atendente ganham `negocios.editar`.
8. **Dashboard** (`dashboard.ver`; tela inicial do Administrador; primeiro item do menu):
   - Filtro de período (Hoje, 7 dias, Este mês [padrão], Mês passado, Personalizado) e de funil. Fuso `America/Sao_Paulo`.
     O filtro de funil vale para os números de negócio; os de atendimento são da conta inteira (dica na tela).
   - Não é tempo real: carrega ao abrir e ao trocar filtro (e botão atualizar).
   - Blocos:
     1. Números: leads novos (`leads.criado_em`), atendimentos (conversas com ≥ 1 mensagem de entrada no período), negócios ganhos (qtd e R$, por `fechado_em`),
        ticket médio (média do valor dos ganhos com valor), conversão (ganhos ÷ (ganhos + perdidos) fechados no período), valor em aberto agora.
     2. Ranking de atendentes (membros da conta): mensagens enviadas (`origem = 'crm'` e `enviado_por`), conversas atendidas (conversas distintas em que enviou ≥ 1 mensagem),
        negócios ganhos (qtd e R$, por `ganho_por`), mediana do tempo de primeira resposta.
     3. Tempo de primeira resposta: para cada mensagem de entrada que abre uma espera (a primeira de entrada depois da última saída da conversa, ou a primeira da conversa),
        tempo até a próxima saída **humana** (`crm` com `enviado_por`, ou `celular`). Mediana geral; por atendente só as respostas pelo CRM (`enviado_por`).
        Esperas sem resposta não entram. Considera esperas iniciadas no período.
     4. Por dia: mensagens recebidas, enviadas (toda saída) e atendimentos.
     5. Funil agora (funil selecionado; padrão o primeiro): por etapa normal, quantidade e R$ dos negócios abertos.
   - Fora: comparação com período anterior, CSV, metas.
9. **Telas**:
   - **Funil**: o quadro mostra negócios. "+ Novo negócio" no topo e no "+" da coluna (seletor de lead por nome/telefone, título, valor).
     Cabeçalho da coluna: quantidade e soma em R$. Filtro de situação **Todos** (padrão, todas as colunas como hoje) / **Abertos** (só etapas normais) / **Ganhos** / **Perdidos** (só as colunas desse tipo).
     Card: título (ou nome do lead), valor, foto, tags do lead, prévia da conversa. Menu do card: abrir conversa, excluir negócio (`negocios.excluir`).
     Clicar no card abre o **painel do negócio** (lateral; tela cheia no celular): título e valor editáveis, etapa (mover), lead (link para ficha), arquivos (arrastar para enviar), histórico de movimentos, "Abrir conversa".
   - **Ficha do lead** (Leads e painel das Mensagens): bloco **Negócios** com Ganho / Em aberto / Perdido, lista (funil, etapa, título, valor, situação) que abre o painel do negócio, e "+ Novo negócio".
     O seletor de funil/etapa do lead nas Mensagens sai (vira o bloco Negócios).
   - **Leads (tabela)**: colunas **Ganho** e **Em aberto** (ordenáveis); saem as colunas de funil e etapa. Filtro de funil = "tem negócio aberto nesse funil"; filtro de etapa = "tem negócio nessa etapa", aberto ou não (ver Decisões de implementação).
   - **Mensagens**: "Salvar no negócio" no menu da mensagem com mídia.
   - **Dashboard**: blocos empilham numa coluna no celular.
   - Visual pelo padrão do CRM (skill `design-maquinia-crm`) e estados de `docs/estados-telas.md`.

## Banco

Três migrations de expansão (PR 1) e uma de contração (depois do deploy, fora desta frente). Rodam depois das do redesign do funil
(`20261209172819_redesign_funis.sql`, `20261209172820_redesign_funis_indices.sql`); a principal não recria nenhuma função que o redesign
alterou (`criar_funil`, `duplicar_funil`, `reordenar_*`, `etapas_cor_padrao`), e `duplicar_funil` continua copiando só as etapas (sem negócios).

- `20261209230000_negocios.sql` (tabelas, funções, RLS, dados, catálogo)
- `20261209230001_negocios_storage.sql` (bucket e policy de `storage.objects`, transação própria, como em cargos)
- `20261209230002_negocios_indice_mensagens.sql` (índice `mensagens (conta_id, criado_em)` do dashboard; transação curta com `lock_timeout`)

### Tabelas

- `negocios (id, conta_id, lead_id, funil_id, etapa_id, titulo, valor, fechado_em, ganho_por → auth.users on delete set null, criado_por → auth.users on delete set null, ultima_mensagem_em, criado_em, atualizado_em)`
  - FK `(lead_id, conta_id)` → `leads (id, conta_id)` `on delete cascade`; `(funil_id, conta_id)` → `funis`; `(etapa_id, funil_id)` → `etapas (id, funil_id)`; `unique (id, conta_id)`.
  - `titulo` null ou 1–120 depois de trim; `valor` null ou ≥ 0.
  - `ultima_mensagem_em` = cópia de `leads.ultima_mensagem_em` (ordenar coluna do quadro sem join); trigger em `leads` mantém.
  - Índices: `(etapa_id, ultima_mensagem_em desc nulls last)`, `(etapa_id, criado_em desc)` (ordem por criação e intervalo do quadro, como o `leads_etapa_criado_idx` do redesign), `(lead_id)`, `(conta_id, fechado_em)`, `(funil_id)`.
- `negocio_arquivos (id, conta_id, negocio_id, nome, path unique, mime, tamanho, enviado_por → auth.users on delete set null, criado_em)`; FK `(negocio_id, conta_id)` → `negocios` `on delete cascade`; nome 1–200.
- `lead_movimentos.negocio_id` → `negocios (id)` `on delete cascade` (movimentos de negócio excluído somem); índice parcial.
- `automacao_eventos.negocio_id`, `automacao_execucoes.negocio_id` → `negocios (id)` `on delete set null`; índice parcial nas execuções.

### Funções

- `mover_negocio(p_conta_id, p_negocio_id, p_etapa_id, p_motivo, p_usuario_id)` → boolean. Destino de qualquer funil da conta. Trava o lead (mesma ordem das outras funções).
  Grava movimento com `negocio_id`; atualiza `fechado_em`/`ganho_por`/`atualizado_em`. Entre etapas finais mantém `fechado_em`; de ganho para ganho mantém `ganho_por`.
- `criar_negocio(p_conta_id, p_lead_id, p_etapa_id, p_titulo, p_valor, p_motivo, p_usuario_id)` → id. Grava movimento de entrada (`de` null).
- `excluir_negocio(p_conta_id, p_negocio_id)` → paths dos arquivos (a API limpa o Storage). Cancela execuções ativas/esperando do negócio (`motivo_fim = 'negocio_excluido'`).
- `excluir_lead` passa a devolver também os paths dos arquivos dos negócios.
- `mover_lead` (compatibilidade, API antiga): move o negócio aberto mais recente do lead (ou o mais recente se não houver aberto). Sai na contração.
- `excluir_etapa`: move os **negócios** da etapa. `reordenar_etapas`/`validar_funil`: sem mudança.
- `registrar_mensagem_recebida`: regra 2 acima. `reentrou` = criou negócio por reentrada.
- Automações: `automacao_evento_movimento` (leva `negocio_id`), `automacoes_consumir_eventos` (negócio + reentrada por negócio no gatilho de etapa; `etapa_referencia` = etapa do evento, ou null nos outros gatilhos),
  `automacao_checar_saida` (etapa do negócio), `automacao_mover_etapa` (regras 3; se outra execução ativa do mesmo fluxo já aponta para o negócio movido, a execução mantém negócio e `etapa_referencia`, e o passo registra `negocio_em_outra_execucao`).
- Internas, sem `execute` nem para `service_role`: `inserir_negocio`, `responsavel_atual_do_lead` (chamadas só por funções `security definer`).
- Dashboard: `dashboard(p_conta_id, p_inicio, p_fim, p_funil_id)` → jsonb com os blocos (só `service_role`).
- Totais do lead: view `lead_totais (lead_id, conta_id, ganho, em_aberto, perdido)` com `security_invoker = true`. Parte de `leads` com `left join` nos negócios e `coalesce(…, 0)`: todo lead visível tem uma linha (zeros sem negócio), e a RLS de `leads` decide quais linhas existem.
  Relacionamento calculado `lead_totais(leads)` (`setof lead_totais rows 1`, SQL inlinável, sem `set search_path`, como `aniversario_md`): a view não tem FK para `leads`, então o PostgREST só liga as duas por essa função. A lista de Leads usa `leads?select=…,totais:lead_totais(…)&order=totais(ganho).desc`.

### Compatibilidade (expandir/contrair)

- `leads.funil_id`/`etapa_id` passam a aceitar null e ficam **sincronizados por trigger** com o negócio "principal" (aberto mais recente; senão o mais recente). Lead sem negócio fica com as duas colunas null (a FK legada não barra excluir o funil ou a etapa).
  O código novo não lê nem grava essas colunas.
- Constraint trigger adiada em `leads` (insert): se ao fim da transação o lead não tem negócio e tem `etapa_id`, cria um (caminho da API antiga).
- Contração (migration futura, depois do deploy): remove as colunas, a sincronização, o trigger de compatibilidade e `mover_lead`.

### Migração dos dados

Cada lead vira um negócio no funil/etapa atual, valor e título vazios, `criado_em` = `leads.criado_em`, `ultima_mensagem_em` copiada.
Lead em ganho/perdido: `fechado_em` = data do último movimento para essa etapa (senão `criado_em`); `ganho_por` = `usuario_id` desse movimento (se ganho).
`lead_movimentos` de tipo movimento → `negocio_id` do negócio do lead. Execuções do gatilho de etapa (`lead_entrou_etapa`, todas, para a reentrada `uma_vez` seguir por negócio) e eventos não processados → negócio do lead; execuções dos outros gatilhos ficam sem negócio (decisão 3).

### RLS e Realtime

- `negocios`, `negocio_arquivos`: `select` para conta e (`sou_admin()` ou `pode_ver_lead(lead_id)`).
- Storage `negocios`: `select` para `authenticated` com conta no 1º segmento e negócio visível. Escrita só pela API.
- Realtime: `negocios` e `negocio_arquivos` entram na publicação.

### Antes do merge — conferência em produção (só leitura)

```sql
select f.nome as funil, e.nome as etapa, e.tipo, count(l.id) as negocios
  from public.leads l
  join public.etapas e on e.id = l.etapa_id
  join public.funis f on f.id = l.funil_id
 group by 1, 2, 3, e.posicao
 order by 1, e.posicao;
```

## API

| Rota | Exige |
|---|---|
| `POST /api/negocios` `{ leadId, etapaId, titulo?, valor? }` | `negocios.editar` + lead visível |
| `PATCH /api/negocios/:id` `{ titulo?, valor? }` | `negocios.editar` + lead visível |
| `POST /api/negocios/:id/mover` `{ etapaId }` | `funil.mover` + lead visível |
| `DELETE /api/negocios/:id` | `negocios.excluir` + lead visível |
| `POST /api/negocios/:id/arquivos` (multipart, 20 MB, tipos da decisão 6) | `negocios.editar` + lead visível |
| `POST /api/negocios/:id/arquivos/da-mensagem` `{ mensagemId }` | `negocios.editar` + `mensagens.ver` + conversa da mensagem visível e do mesmo lead + mídia de tipo aceito |
| `PATCH /api/negocio-arquivos/:id` `{ nome }`, `DELETE /api/negocio-arquivos/:id` | `negocios.editar` + lead visível |
| `GET /api/dashboard?inicio&fim&funilId` | `dashboard.ver` |

`POST /api/leads/:id/mover` sai (o front novo usa a rota do negócio). Download pelo front com URL assinada (RLS do Storage).

## Decisões de implementação

- **Filtros da lista de Leads**: funil = tem negócio **aberto** nesse funil; etapa = tem negócio **nessa etapa, aberto ou fechado** (escolher uma etapa de ganho ou perdido tem que achar os leads dela). Com etapa, o filtro de funil é ignorado.
- **"Aberto"** no front = `fechado_em` nulo (mesmo que etapa `normal`, porque `fechado_em` só existe em ganho/perdido). Vale para o filtro de funil em Leads e para o "Salvar no negócio".
- **Ordenar Leads por Ganho ou Em aberto**: a consulta parte de `leads` e ordena pelo embed para-um `totais` (relacionamento calculado acima). Lead sem negócio entra com zeros: a ordenação não esconde ninguém.
- **Soma da coluna do quadro**: calculada pelo front (lê só `valor` dos negócios da coluna com os mesmos filtros, em páginas de 1000, e soma em centavos); sem agregação no PostgREST. O Realtime só recalcula a soma quando ela pode mudar: INSERT/DELETE de negócio, UPDATE em que `valor` ou `etapa_id` difere do que está no cache das colunas (o payload não traz o registro antigo; negócio fora do cache recalcula por segurança), mudança de tag. UPDATE só da última mensagem recarrega as colunas e só as somas filtradas por "sem interação"; mudança no lead, só as somas com busca.
- **Valor com 2 casas** (API): `Math.round(v * 100) / 100 === v`. Uma tolerância fixa em `v * 100` recusava valores grandes válidos (ex.: 10000000123.03).
- **Nome dos arquivos do negócio**: a extensão do nome exibido/baixado segue o mime guardado. Se não bate, troca a extensão (ponto + 1 a 4 caracteres com letra: `contrato.html` com PDF → `contrato.pdf`) ou acrescenta (`foto` com PNG → `foto.png`; `contrato.final` → `contrato.final.pdf`). Vale no upload, no "Salvar no negócio" e ao renomear. `jpeg` e `jpg` valem para `image/jpeg`.
- **Dashboard (defesa)**: limite próprio de 10 por minuto por usuário (`dashboardPorMinuto`, 429 `muitas_requisicoes`); a função `dashboard` tem `set statement_timeout = '15s'` (o PostgREST aplica na transação do RPC) e recusa período acima de 366 dias também no SQL (`22023 periodo_longo`).
- **Painel do negócio**: "Abrir conversa" abre a conversa visível mais recente do lead (`ultima_mensagem_em`). Negócio excluído enquanto o painel está aberto (Realtime DELETE, sem filtro) vira "Negócio não encontrado" com Fechar.

## Integração com o redesign do funil (`docs/decisoes/redesign-funis.md`)

O redesign é dono da tela (Pipelines, Quadro/Tabela/Gráfico, ordenação, intervalo, cores, etapas no quadro, visual); esta frente trocou a fonte de lead para negócio:

- **Quadro**: colunas de `negocios` com o lead embutido (`lead:leads!inner(...)`); filtros sobre o lead (tag, responsável, conexão, busca) continuam por embed `!inner` dentro dele. Cabeçalho da coluna com a soma em R$ (à esquerda) e "N negócios"; "+" e "Novo negócio" no cabeçalho do funil. Card no visual do redesign com título (ou nome do lead), valor e dados do lead; sem prévia (o redesign tirou). Clique abre o painel do negócio. Arrastar para um funil da barra Pipelines move para a primeira etapa dele pela rota do negócio.
- **Ordenação global**: contato = `negocios.ultima_mensagem_em`; criação = `negocios.criado_em`; nome = nome do lead, por `order=lead(nome)` (embed para-um, desempate por id). O mover otimista compara pelo nome do lead.
- **Intervalo**: `negocios.criado_em` (o rótulo passou a "Data de criação do negócio").
- **Filtro de situação**: entrou no Sheet de Filtros (os atalhos rápidos saíram no redesign), em Andamento; vale para Quadro e Gráfico (esconde etapas, sem mudar a consulta) e para a Tabela (filtra a consulta pelas etapas daquele tipo; o "N de M" conta só elas).
- **Tabela**: negócios (não leads): negócio (título e lead), valor, etapa, situação, tags, responsável, última mensagem, criado em; clicar abre o painel do negócio (não a ficha); ⋯ "Excluir negócio". A tela de Leads segue de leads, com Ganho/Em aberto.
- **Gráfico**: negócios por etapa (contagem `head` em `negocios`) com a soma em R$ de cada etapa (mesma consulta/cache da soma da coluna) e a taxa de passagem do redesign.
- **Editar funil, excluir etapa e excluir funil**: contagens e mensagens falam de negócios.
- **Lista de conversas (perfil-conversas)**: o chip de etapa e o filtro por etapa da lista de conversas leem `leads.etapa_id`, que segue o negócio principal do lead. Na contração, passam a ler o negócio (ou saem).
- **Índices de `leads` do redesign** (`leads_etapa_criado_idx`, `leads_etapa_nome_idx`): o quadro não consulta mais `leads` por etapa; ficam sem uso até a contração (que remove `leads.etapa_id`). Não foram removidos.
- **Fora (listado no redesign para negócios, não aprovado aqui)**: número #, produto, atividades, campos adicionais, selo Pessoa/Empresa.

## Fora desta frente

Contração; motivo de perda; previsão de fechamento; responsável por negócio; comparação de períodos, CSV e metas; restrição por funil (`acesso-por-funil`).
