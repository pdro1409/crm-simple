# Plano — Cargos e permissões

Frente `cargos`. Substitui o papel fixo (`admin` / `atendente`) e as permissões por número por **cargos configuráveis**: o admin cria, edita, duplica e apaga cargos e escolhe quais telas e ações cada um tem.

## Decisões

1. **Cargo substitui papel.** `membros.cargo_id` → `cargos`. O enum `papel_membro` e a coluna `membros.papel` saem.
   O **Administrador** é um cargo de sistema (`sistema = true`, `acesso_total = true`), um por conta, que não se edita nem se apaga.
   `acesso_total` é o curto-circuito na RLS e na API (não depende de linhas em `cargo_permissoes`).
2. **Permissão = chave `tela.acao`.** O catálogo vive no código (`apps/api/src/permissoes.ts` e `apps/web/src/lib/permissoes.ts`, com teste de igualdade);
   o banco guarda `cargo_permissoes(cargo_id, chave)` com `check (chave in (...))`. Permissão nova entra com a feature, numa migration que atualiza o `check`.
   O `ver` de uma tela é pré-requisito das outras chaves do grupo (a API recusa salvar ação sem o `ver` do grupo). Sem permissão por campo.
3. **Número só dá acesso.** `usuario_conexoes` diz só quais números a pessoa atende. As colunas `ver_todas`, `iniciar_conversa` e `transferir` saem e viram as chaves
   `conversas.ver_todas`, `conversas.iniciar` e `conversas.transferir` do cargo. Efetivo = tem o número **e** o cargo tem a chave (ou `acesso_total`).
4. **Um cargo por usuário** (`membros.cargo_id not null`).
5. **Apagar cargo com gente** pede um cargo substituto; mover os membros e apagar é uma transação só (`excluir_cargo`). `membros.cargo_id` é `on delete restrict`.
6. **Só o Administrador gerencia Cargos e Usuários** (sem chave no catálogo). A conta nunca fica sem Administrador (API + trigger no banco).
7. **Cargos iniciais**: toda conta tem Administrador (sistema), Supervisor e Atendente (editáveis). Migração dos membros existentes:
   - `admin` → Administrador;
   - atendente: **união** das flags em todos os seus números. Tudo ligado → Supervisor; tudo desligado → Atendente;
     combinação parcial → cargo `Atendente + <capacidades>` (ex.: "Atendente + transferir"), um por combinação, com as chaves do Atendente mais as da combinação.
   - **Consequência aceita**: quem tinha a flag num número e não em outro passa a tê-la em todos os seus números.
8. **Onde cada regra vale**:
   - **RLS** (leitura): permissões que limitam dados, via `tenho_permissao(chave)` (curto-circuito em `acesso_total`).
   - **API** (escrita): todas as ações, com `exigir(chave)`; `exigirAdmin` passa a checar `acesso_total`.
   - **Front**: esconde menu, rotas e botões. Só UX.
   - A API lê cargo e permissões a cada request (sem cache): mudança vale na hora. O front reconsulta `/api/eu` no foco da janela, quando o Realtime avisa mudança no próprio cargo e quando a API devolve 403.
9. **Catálogo v1** — tabela abaixo. Assumir conversa sem responsável e marcar como lida continuam implícitos para quem vê a conversa.
10. **Excluir lead** (`leads.excluir`) entra nesta frente: apaga de vez o lead, conversas, mensagens, tags, movimentos, execuções de automação e as mídias no Storage. Mesma chave na tabela de Leads e no card do Funil, com confirmação.
11. **Telas**: Configurações › Cargos (nova, só Admin); Usuários com select de cargo (e convite com cargo); Conexões › "Usuários com acesso" só com checkboxes (sem Atendente/Supervisor/Personalizado); menu e rotas por `ver`.

### Catálogo v1

| Grupo | Chave | Libera |
|---|---|---|
| Mensagens | `mensagens.ver` | Tela de Mensagens (só os números da pessoa) |
| | `mensagens.enviar` | Responder (texto, mídia, reenviar) |
| | `conversas.ver_todas` | Ver conversas atribuídas a outros nos seus números |
| | `conversas.iniciar` | Iniciar conversa nova num número seu |
| | `conversas.transferir` | Transferir conversas de outros nos seus números (a própria sempre pode) |
| Funil | `funil.ver` | Tela do Funil |
| | `funil.mover` | Mover lead de etapa ou de funil |
| Leads | `leads.ver` | Tela de Leads |
| | `leads.editar` | Editar dados e tags do lead (inclui criar tag na hora de marcar) |
| | `leads.excluir` | Excluir lead (Leads e Funil) |
| Automações | `automacoes.ver` | Ver fluxos, rascunhos e versões |
| | `automacoes.editar` | Criar, editar, publicar, pausar, ativar, duplicar, apagar fluxos e o horário comercial |
| Configurações | `conexoes.gerenciar` | Seção Conexões, inclusive quem acessa cada número |
| | `funis.gerenciar` | Seção Funis |
| | `tags.gerenciar` | Seção Tags (editar e apagar) |

Grupos e pré-requisitos: Mensagens (`mensagens.ver`), Funil (`funil.ver`), Leads (`leads.ver`), Automações (`automacoes.ver`). Configurações não tem `ver`: cada chave é a própria seção.

Cargos padrão:
- **Supervisor** (atendimento): `mensagens.ver`, `mensagens.enviar`, `conversas.ver_todas`, `conversas.iniciar`, `conversas.transferir`, `funil.ver`, `funil.mover`, `leads.ver`, `leads.editar`, `automacoes.ver`. Sem `leads.excluir`, `automacoes.editar` nem as de Configurações. Na migração, quem tinha tudo ligado vira Supervisor com essas chaves.
- **Atendente**: `mensagens.ver`, `mensagens.enviar`, `funil.ver`, `funil.mover`, `leads.ver`, `leads.editar`.

## Banco — migrations `20261209000511_cargos.sql` e `20261209000512_cargos_storage.sql`

Tabelas:
- `cargos (id, conta_id, nome, sistema, acesso_total, criado_em, atualizado_em)`; `unique (id, conta_id)`; nome 1–60 e único por conta sem diferenciar maiúsculas;
  índice único parcial: um `sistema` por conta; `check (acesso_total = sistema)`.
- `cargo_permissoes (conta_id, cargo_id, chave)`, PK `(cargo_id, chave)`, FK `(cargo_id, conta_id)` → `cargos` `on delete cascade`, `check (chave in (...))`.
- `membros.cargo_id not null`, FK `(cargo_id, conta_id)` → `cargos (id, conta_id)` `on delete restrict`, índice.
- Expandir/contrair: `membros.papel`, tipo `papel_membro` e colunas `ver_todas`/`iniciar_conversa`/`transferir` de `usuario_conexoes` **ficam** nesta frente, sem uso pelo código novo (a API antiga lê essas colunas até o release novo subir). Saíram na contração `20261209091921_cargos_contracao.sql` (ver "Depois do deploy").

Funções:
- `criar_cargos_padrao(p_conta_id)` → id do Administrador. `criar_conta` passa a usá-la.
- `sou_admin()` mantém o nome e passa a ser "meu cargo tem `acesso_total`" (o Administrador é o admin). As policies que já a usam continuam valendo.
- `tenho_permissao(p_chave text)`: `stable security definer`; usada como `(select public.tenho_permissao('x'))`.
- `pode_ver_conversa` / `pode_ver_lead`: mesma regra da RLS abaixo.
- `salvar_cargo(p_conta_id, p_cargo_id, p_nome, p_chaves text[])` (cria quando `p_cargo_id` é null; recusa cargo de sistema; troca as chaves numa transação; atualiza `atualizado_em`).
- `excluir_cargo(p_conta_id, p_cargo_id, p_substituto_id)`: recusa sistema; com membros exige substituto da mesma conta e diferente; move e apaga.
- `excluir_lead(p_conta_id, p_lead_id, p_conversa_ids uuid[])`: mesma ordem de travas das outras funções (eventos do lead → advisory lock por conta+telefone → lead → conversas → execuções); `p_conversa_ids` são as conversas que a API viu e conferiu; se sob as travas o conjunto for outro, aborta sem apagar (`lead_conversas_mudaram`, 55000). Devolve `conversa_ids` e `foto_path` (para a API limpar o Storage). Pode dar 40P01 com o consumidor de automações: a API repete.
- Funções de automação que liam `papel` (`automacao_rodizio`, nó definir responsável) passam a ler `acesso_total` do cargo.
- Trigger: a conta não pode ficar sem membro no cargo de sistema (update de `cargo_id` ou delete de membro), exceto quando a própria conta está sendo apagada.
- Trigger: cargo de sistema não muda `sistema`/`acesso_total`/`nome` e não se apaga (exceto cascata da conta); não recebe linhas em `cargo_permissoes`.

Chave nova no catálogo: a migration da feature troca o check `cargo_permissoes_chave_valida`, atualiza a lista do Supervisor em `criar_cargos_padrao` e decide se os Supervisores existentes recebem a chave.

RLS:
- `cargos`, `cargo_permissoes`: `select` para a própria conta.
- `conversas`: conta e (admin, ou tem algum `ver` entre `mensagens.ver`/`funil.ver`/`leads.ver` e [responsável sou eu, ou o número é meu e (sem responsável ou `conversas.ver_todas`)]).
- `mensagens`: além da conversa visível, exige `mensagens.ver`.
- `leads`, `lead_movimentos`, `lead_tags`: admin, ou lead de conversa visível (que já exige algum `ver`).
  **Nota**: o painel do lead aparece dentro de Mensagens, então quem tem só `mensagens.ver` também lê o lead. `leads.ver` sozinho controla a tela, não o dado.
- Automações: `automacoes` (todas) / `automacao_rascunhos` / `automacao_versoes` / `automacao_gatilhos_ignorados` / Storage `automacoes`: `automacoes.ver` no lugar de `sou_admin()`.
  Atendente continua vendo os fluxos ativos (disparo manual no painel do lead). Execuções e passos: sem mudança.
- Realtime: só `cargos` entra na publicação (o front escuta o próprio cargo; `salvar_cargo` sempre atualiza `cargos.atualizado_em`). `membros` fica de fora: troca de cargo o front percebe no foco e no 403 da API.
- Prévia da última mensagem: sai de `conversas.ultima_mensagem_previa` (lida por quem vê a conversa só pelo Funil/Leads, inclusive no Realtime) para a tabela `conversa_previas (conversa_id pk → conversas on delete cascade, conta_id, previa, atualizado_em)`, com RLS = conversa visível e `mensagens.ver` (como `mensagens`) e na publicação do Realtime. A migration copia os dados e zera a coluna antiga; `registrar_mensagem_recebida` e `registrar_mensagem_enviada` passam a gravar só em `conversa_previas`. A coluna antiga sai na contração.
- Storage: as policies de `storage.objects` (`midias_select` com `mensagens.ver`, `midias_automacoes_select` com `automacoes.ver`) ficam na segunda migration, com transação própria.

### Antes do merge — conferência em produção (só leitura)

Conta quantos membros cairão em cada cargo (mesma agregação da migração dos dados). Rodar no SQL editor de produção antes do merge:

```sql
with flags as (
  select m.conta_id, m.usuario_id, m.papel,
         coalesce(bool_or(uc.ver_todas), false) as ver_todas,
         coalesce(bool_or(uc.iniciar_conversa), false) as iniciar,
         coalesce(bool_or(uc.transferir), false) as transferir
    from public.membros m
    left join public.usuario_conexoes uc on uc.conta_id = m.conta_id and uc.usuario_id = m.usuario_id
   group by m.conta_id, m.usuario_id, m.papel
)
select c.nome as conta,
       case
         when f.papel = 'admin' then 'Administrador'
         when f.ver_todas and f.iniciar and f.transferir then 'Supervisor'
         when not (f.ver_todas or f.iniciar or f.transferir) then 'Atendente'
         else 'Atendente'
           || case when f.ver_todas then ' + ver todas' else '' end
           || case when f.iniciar then ' + iniciar conversa' else '' end
           || case when f.transferir then ' + transferir' else '' end
       end as cargo,
       count(*) as membros
  from flags f
  join public.contas c on c.id = f.conta_id
 group by 1, 2
 order by 1, 2;
```

### Depois do deploy — contração

Feita em `20261209091921_cargos_contracao.sql`: além do SQL abaixo, recria `criar_conta` sem gravar `papel`. Precisa entrar depois do PR de automações (#5), cuja migration tem versão menor.

Só depois que API e web novos estiverem no ar (nada mais lê essas colunas). Mesmo padrão: transação, `lock_timeout`, travas antes do DDL.

```sql
begin;
set local lock_timeout = '5s';
lock table public.conversas, public.membros, public.usuario_conexoes in access exclusive mode;

-- Compatibilidade da janela de deploy (preenchia cargo_id a partir de papel).
drop trigger membros_cargo_por_papel on public.membros;
drop function public.membros_cargo_por_papel();

alter table public.membros drop column papel;
drop type public.papel_membro;
alter table public.usuario_conexoes
  drop column ver_todas,
  drop column iniciar_conversa,
  drop column transferir;
alter table public.conversas drop column ultima_mensagem_previa;

commit;
```

## API

- `src/permissoes.ts`: catálogo (`CHAVES`, grupos, pré-requisitos) e `validarChaves`.
- `auth.ts`: `Membro` passa a ter `cargoId`, `acessoTotal` e `permissoes: ReadonlySet<Chave>` (carregados no `autenticar`, uma consulta). `exigir(...chaves)` (qualquer uma basta) e `exigirAdmin` (acesso total). `pode(membro, chave)`.
- `acesso.ts`: `podeVerConversa`/`podeIniciar`/`podeTransferir`/`conversaVisivel`/`leadVisivel` com as chaves do cargo + `usuario_conexoes` (só acesso). Mesma regra da RLS.
- Rotas:

| Rota | Exige |
|---|---|
| `GET /api/eu` | membro → `{ usuarioId, contaId, nome, cargo: { id, nome, acessoTotal }, permissoes: Chave[] }` (admin: todas as chaves) |
| `GET /api/eu/permissoes` | membro → mesmo formato de hoje por número, calculado de número + cargo |
| `GET/POST /api/cargos`, `PATCH/DELETE /api/cargos/:id`, `POST /api/cargos/:id/duplicar` | admin |
| `PATCH /api/membros/:usuarioId` `{ cargoId }` | admin; não tira o último Administrador |
| `POST /api/convites` `{ email, nome, cargoId }` | admin |
| `PUT /api/conexoes/:id/usuarios` `{ usuarioIds }` | `conexoes.gerenciar` |
| demais `/api/conexoes` | `conexoes.gerenciar` |
| `PATCH /api/conexoes/:id` trocando `evolutionUrl` ou `instancia` | `conexoes.gerenciar` + `token` no corpo (422 `token_obrigatorio`); o token guardado nunca vai para um destino novo |
| `/api/funis`, `/api/etapas` | `funis.gerenciar` |
| `PATCH/DELETE /api/tags/:id` | `tags.gerenciar` |
| `POST /api/tags` | `tags.gerenciar` ou `leads.editar` |
| `PATCH /api/leads/:id`, `POST/DELETE /api/leads/:id/tags…` | `leads.editar` + lead visível |
| `GET /api/leads/:id/exclusao` | `leads.excluir` + lead visível → `{ podeExcluir, motivo, conversas }` (`conversas` é `null` quando não pode: não revela quantas estão ocultas) |
| `DELETE /api/leads/:id` | `leads.excluir` + lead visível + vê todas as conversas do lead (senão 403 `lead_com_conversas_ocultas`); conversa nova no meio → 409 `lead_conversas_mudaram` |
| `POST /api/leads/:id/mover` | `funil.mover` + lead visível |
| `POST /api/leads/:id/conversas` | `conversas.iniciar` + número da pessoa |
| `POST /api/conversas/:id/mensagens`, `/midia`, `/api/mensagens/:id/reenviar` | `mensagens.enviar` + conversa visível |
| `POST /api/conversas/:id/assumir`, `/lida` | conversa visível (que exige `mensagens.ver`) |
| `POST /api/conversas/:id/transferir` | `mensagens.ver` (sempre, inclusive o responsável) e (responsável ou `conversas.transferir` no número); destino com acesso total, ou com o número e `mensagens.ver` |
| `/api/automacoes` (escrita), `PUT /api/horario-comercial` | `automacoes.editar` |
| disparo manual | `mensagens.enviar` + lead visível |
| parar execução | como hoje (lead visível) |

## Web

- `src/lib/permissoes.ts` (catálogo + rótulos + grupos); `usePode(chave)`; `Eu` com `cargo` e `permissoes`.
- Menu (`navegacao.ts`) e seções (`secoes.ts`) por chave; `Cargos` e `Usuários` só com acesso total.
- Rotas: guarda por chave; sem permissão → primeira tela permitida, com aviso. Sem nenhuma tela → estado "seu cargo não dá acesso a nenhuma tela".
- Configurações › Cargos: lista (nome, nº de usuários, cadeado no Administrador), editor (nome + grupos com o `ver` como interruptor principal), duplicar, apagar com substituto.
- Usuários: coluna Cargo com select (desabilitado para o último Administrador); convite com cargo.
- Conexões › "Usuários com acesso": só checkboxes; nota "o que cada um pode fazer vem do cargo".
- Mensagens, Funil e Leads: botões por chave (enviar, iniciar, transferir, mover, editar, excluir lead).
- Sai `features/permissoes/perfis.ts` (perfis Atendente/Supervisor/Personalizado); `acoesResponsavel` passa a usar as permissões do cargo.

## Fora desta frente

- Tela de Automações (frente `automacoes-editor`, PR #5): já usa `automacoes.ver` / `automacoes.editar` nas rotas e na tela, e `mensagens.enviar` no disparo manual.
- Delegar gestão de cargos/usuários, permissão por campo, vários cargos por usuário, arquivar lead.
