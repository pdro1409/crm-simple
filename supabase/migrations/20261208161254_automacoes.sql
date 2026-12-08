-- Automações do funil: fluxos (rascunho e versões publicadas), outbox de eventos, execuções,
-- histórico de passos, rodízio, ritmo de envio por conexão e horário comercial.
-- Regra de acesso igual à da fundação: authenticated só lê (RLS); toda escrita passa pela API/worker
-- (service role) através das funções abaixo ou de escrita direta da service role.
--
-- Formato do grafo (rascunho e versão), definido aqui e seguido pela API e pelo worker:
--   {
--     "nos":     [{ "id": "n1", "tipo": "gatilho" | "enviar_mensagem" | ..., "config": {...}, "posicao": { "x": 0, "y": 0 } }],
--     "arestas": [{ "id": "a1", "origem": "n1", "saida": "padrao" | "sim" | "nao" | "respondeu" | "nao_respondeu", "destino": "n2" }]
--   }
-- O nó inicial de uma execução é o destino da aresta "padrao" que sai do nó "gatilho".
--
-- Ordem de travas (igual à fundação, estendida): travar_lead (advisory) → leads → conversas
-- → automacao_execucoes → automacao_rodizio_ponteiros. Funções que só mexem na execução
-- (avançar, parar) pegam apenas a trava da execução; avançar para "esperar resposta" pega antes a
-- trava do lead (para ordenar a espera com as mensagens que chegam).

-- Transação explícita (padrão de 20261208160000_permissoes_conexao.sql): set local e lock table valem para o
-- arquivo inteiro, seja qual for o aplicador. Não espera indefinidamente por travas de tabelas em uso.
begin;
set local lock_timeout = '5s';
-- Travas antes de qualquer DDL, na ordem da aplicação (leads antes de conversas), como na migration de permissões:
--  * access exclusive nas tabelas que ganham trigger (mensagens, lead_movimentos, lead_tags) ou são alvo de FK
--    (leads, conversas, mensagens);
--  * share row exclusive (o modo que create trigger e add foreign key pedem) nas outras tabelas alvo de FK
--    (contas, conexoes, etapas). Esse modo não conflita com leitura nem com a checagem de FK (key share) que o
--    webhook e a API fazem nelas depois de travar o lead; com access exclusive, um webhook que já leu a conexão
--    e espera o lead fecharia um ciclo com esta migration.
-- auth.users (FK de publicado_por e disparado_por) e storage.objects (policy) ficam com a trava que o próprio
-- comando pede, sob o mesmo lock_timeout.
lock table public.leads, public.conversas, public.mensagens, public.lead_movimentos, public.lead_tags in access exclusive mode;
lock table public.contas, public.conexoes, public.etapas in share row exclusive mode;

-- ---------------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------------
create type public.automacao_status as enum ('rascunho', 'ativa', 'pausada');
create type public.automacao_reentrada as enum ('apos_terminar', 'uma_vez', 'reiniciar');
create type public.automacao_gatilho_tipo as enum ('lead_entrou_etapa', 'lead_novo', 'mensagem_recebida', 'tag_aplicada', 'manual');
create type public.automacao_execucao_status as enum ('ativa', 'esperando', 'concluida', 'erro', 'cancelada');
create type public.automacao_passo_status as enum ('iniciado', 'ok', 'erro', 'pulado', 'adiado');

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------
create table public.automacoes (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.contas (id) on delete cascade,
  nome text not null check (length(trim(nome)) between 1 and 120),
  status public.automacao_status not null default 'rascunho',
  versao_publicada_id uuid,
  precisa_revisao boolean not null default false,
  excluido_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (id, conta_id),
  -- Ativar exige uma versão publicada.
  constraint automacoes_ativa_publicada check (status <> 'ativa' or versao_publicada_id is not null)
);
create index automacoes_conta_idx on public.automacoes (conta_id, criado_em);

-- Rascunho: pode estar inválido. Só admin vê.
create table public.automacao_rascunhos (
  automacao_id uuid primary key,
  conta_id uuid not null,
  grafo jsonb not null default '{"nos": [], "arestas": []}'::jsonb,
  gatilho_tipo public.automacao_gatilho_tipo not null,
  reentrada public.automacao_reentrada not null default 'apos_terminar',
  saida jsonb not null default '{"etapaFinal": true, "saiuEtapaGatilho": true, "humanoRespondeu": false}'::jsonb,
  atualizado_em timestamptz not null default now(),
  foreign key (automacao_id, conta_id) references public.automacoes (id, conta_id) on delete cascade
);

-- Versão publicada: imutável (trigger abaixo). Cada execução fica na versão em que começou.
create table public.automacao_versoes (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null,
  automacao_id uuid not null,
  numero integer not null check (numero >= 1),
  grafo jsonb not null,
  gatilho_tipo public.automacao_gatilho_tipo not null,
  gatilho_config jsonb not null default '{}'::jsonb,
  reentrada public.automacao_reentrada not null,
  saida jsonb not null,
  publicado_por uuid references auth.users (id) on delete set null,
  publicado_em timestamptz not null default now(),
  unique (automacao_id, numero),
  unique (id, automacao_id),
  foreign key (automacao_id, conta_id) references public.automacoes (id, conta_id) on delete cascade
);
create index automacao_versoes_publicado_por_idx on public.automacao_versoes (publicado_por) where publicado_por is not null;

alter table public.automacoes
  add constraint automacoes_versao_publicada_fk
  foreign key (versao_publicada_id, id) references public.automacao_versoes (id, automacao_id);
create index automacoes_versao_publicada_idx on public.automacoes (versao_publicada_id) where versao_publicada_id is not null;

-- Outbox: gravado na mesma transação da mudança (triggers e registrar_mensagem_recebida).
-- dados (chaves em snake_case):
--   lead_entrou_etapa: { movimento_id, etapa_id, de_etapa_id, motivo }
--   lead_novo:         { conexao_id }
--   mensagem_recebida: { mensagem_id, conversa_id, conexao_id }
--   tag_aplicada:      { tag_id }
--   manual:            { automacao_id, conversa_id?, usuario_id? }
create table public.automacao_eventos (
  id bigserial primary key,
  conta_id uuid not null,
  tipo public.automacao_gatilho_tipo not null,
  lead_id uuid not null,
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now(),
  processado_em timestamptz,
  -- Evento que falhou no consumo (fica processado com o código do erro; o detalhe vai para o log do banco).
  erro text,
  -- Falhas passageiras (deadlock, serialização, lock_timeout) no consumo: o evento volta na próxima volta;
  -- na 5ª vira erro.
  tentativas integer not null default 0 check (tentativas >= 0),
  foreign key (lead_id, conta_id) references public.leads (id, conta_id) on delete cascade
);
create index automacao_eventos_pendentes_idx on public.automacao_eventos (id) where processado_em is null;
create index automacao_eventos_processados_idx on public.automacao_eventos (processado_em) where processado_em is not null;
-- (lead_id, id): "esperar resposta" compara a ordem de chegada pelo id do evento mensagem_recebida.
create index automacao_eventos_lead_idx on public.automacao_eventos (lead_id, id);
create index automacao_eventos_conta_idx on public.automacao_eventos (conta_id);

create table public.automacao_execucoes (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null,
  automacao_id uuid not null,
  versao_id uuid not null,
  lead_id uuid not null,
  -- Conversa de contexto: por onde saem as mensagens e quem recebe o responsável.
  conversa_id uuid,
  conexao_id uuid,
  -- Evento que criou a execução (sem FK: eventos processados são apagados depois de 30 dias).
  evento_id bigint,
  disparado_por uuid references auth.users (id) on delete set null,
  status public.automacao_execucao_status not null default 'ativa',
  no_atual text,
  proximo_em timestamptz,
  esperando jsonb,
  etapa_referencia uuid references public.etapas (id) on delete set null,
  trava_token uuid,
  trava_ate timestamptz,
  tentativas integer not null default 0 check (tentativas >= 0),
  -- Código curto do último erro inesperado (o detalhe fica só no log do worker).
  ultimo_erro text,
  -- Fluxo pausado: mantida por pausar_automacao/ativar_automacao; tira a execução do índice da fila.
  pausada boolean not null default false,
  motivo_fim text,
  iniciado_em timestamptz not null default now(),
  finalizado_em timestamptz,
  atualizado_em timestamptz not null default now(),
  unique (id, conta_id),
  foreign key (automacao_id, conta_id) references public.automacoes (id, conta_id) on delete cascade,
  foreign key (versao_id, automacao_id) references public.automacao_versoes (id, automacao_id) on delete cascade,
  foreign key (lead_id, conta_id) references public.leads (id, conta_id) on delete cascade,
  foreign key (conversa_id, conta_id) references public.conversas (id, conta_id) on delete set null (conversa_id),
  foreign key (conexao_id, conta_id) references public.conexoes (id, conta_id) on delete set null (conexao_id)
);
-- Nunca duas execuções ativas do mesmo fluxo para o mesmo lead.
create unique index automacao_execucoes_ativa_unica on public.automacao_execucoes (automacao_id, lead_id)
  where status in ('ativa', 'esperando');
-- Fila do worker.
create index automacao_execucoes_fila_idx on public.automacao_execucoes (proximo_em)
  where status in ('ativa', 'esperando') and not pausada;
-- Limite por hora, reentrada uma_vez, bloco "Automações" do lead.
create index automacao_execucoes_lead_idx on public.automacao_execucoes (lead_id, iniciado_em desc);
create index automacao_execucoes_automacao_idx on public.automacao_execucoes (automacao_id, iniciado_em desc);
create index automacao_execucoes_versao_idx on public.automacao_execucoes (versao_id);
create index automacao_execucoes_conversa_idx on public.automacao_execucoes (conversa_id) where conversa_id is not null;
create index automacao_execucoes_conexao_idx on public.automacao_execucoes (conexao_id) where conexao_id is not null;
create index automacao_execucoes_etapa_idx on public.automacao_execucoes (etapa_referencia) where etapa_referencia is not null;
create index automacao_execucoes_disparado_por_idx on public.automacao_execucoes (disparado_por) where disparado_por is not null;

-- Histórico: uma linha por nó executado.
create table public.automacao_passos (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null,
  execucao_id uuid not null,
  automacao_id uuid not null,
  lead_id uuid not null,
  no_id text not null,
  no_tipo text not null,
  status public.automacao_passo_status not null,
  saida text,
  detalhe text,
  mensagem_id uuid references public.mensagens (id) on delete set null,
  -- Envio: instante em que o worker passou a mensagem ao provedor. Null num passo 'iniciado' = nunca tentou.
  provedor_em timestamptz,
  iniciado_em timestamptz not null default now(),
  finalizado_em timestamptz,
  foreign key (execucao_id, conta_id) references public.automacao_execucoes (id, conta_id) on delete cascade
);
create index automacao_passos_execucao_idx on public.automacao_passos (execucao_id, iniciado_em);
-- Contador por nó (monitoramento).
create index automacao_passos_no_idx on public.automacao_passos (automacao_id, no_id, status);
create index automacao_passos_lead_idx on public.automacao_passos (lead_id);
create index automacao_passos_mensagem_idx on public.automacao_passos (mensagem_id) where mensagem_id is not null;

create table public.automacao_gatilhos_ignorados (
  id bigserial primary key,
  conta_id uuid not null,
  automacao_id uuid not null,
  lead_id uuid not null,
  evento_id bigint,
  gatilho_tipo public.automacao_gatilho_tipo not null,
  -- 'execucao_ativa' | 'ja_executou' | 'limite_execucoes'
  motivo text not null,
  criado_em timestamptz not null default now(),
  foreign key (automacao_id, conta_id) references public.automacoes (id, conta_id) on delete cascade,
  foreign key (lead_id, conta_id) references public.leads (id, conta_id) on delete cascade
);
create index automacao_gatilhos_ignorados_automacao_idx on public.automacao_gatilhos_ignorados (automacao_id, criado_em desc);
-- Deduplicação (mesmo fluxo, lead e motivo dentro de 1 hora).
create index automacao_gatilhos_ignorados_lead_idx on public.automacao_gatilhos_ignorados (lead_id, automacao_id, criado_em desc);
-- Limpeza (mais de 30 dias).
create index automacao_gatilhos_ignorados_criado_idx on public.automacao_gatilhos_ignorados (criado_em);

-- Ponteiro do rodízio por nó: último usuário escolhido.
create table public.automacao_rodizio_ponteiros (
  automacao_id uuid not null,
  no_id text not null,
  conta_id uuid not null,
  ultimo_usuario_id uuid,
  atualizado_em timestamptz not null default now(),
  primary key (automacao_id, no_id),
  foreign key (automacao_id, conta_id) references public.automacoes (id, conta_id) on delete cascade
);

-- Ritmo: no máximo 1 envio automático a cada N ms por conexão.
create table public.conexao_ritmo_envio (
  conexao_id uuid primary key,
  conta_id uuid not null,
  proximo_envio_em timestamptz not null default now(),
  foreign key (conexao_id, conta_id) references public.conexoes (id, conta_id) on delete cascade
);

-- Horário comercial por conta, fuso fixo America/Sao_Paulo. dia_semana: 0 = domingo … 6 = sábado.
create table public.horarios_comerciais (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.contas (id) on delete cascade,
  dia_semana smallint not null check (dia_semana between 0 and 6),
  inicio time not null,
  fim time not null,
  check (inicio < fim)
);
create index horarios_comerciais_conta_idx on public.horarios_comerciais (conta_id, dia_semana, inicio);

-- ---------------------------------------------------------------------------
-- Versão imutável
-- ---------------------------------------------------------------------------
create or replace function public.automacao_versoes_imutavel()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  raise exception 'versao_imutavel' using errcode = '55000';
end;
$$;

-- publicado_por fica de fora: o FK "on delete set null" precisa zerá-lo quando o usuário é apagado do Auth.
create trigger automacao_versoes_imutavel
  before update of id, conta_id, automacao_id, numero, grafo, gatilho_tipo, gatilho_config, reentrada, saida, publicado_em
  on public.automacao_versoes
  for each row execute function public.automacao_versoes_imutavel();

-- ---------------------------------------------------------------------------
-- Outbox: triggers
-- ---------------------------------------------------------------------------
create or replace function public.automacao_evento_movimento()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.para_etapa_id is not null then
    insert into public.automacao_eventos (conta_id, tipo, lead_id, dados)
    values (new.conta_id, 'lead_entrou_etapa', new.lead_id, jsonb_build_object(
      'movimento_id', new.id,
      'etapa_id', new.para_etapa_id,
      'de_etapa_id', new.de_etapa_id,
      'motivo', new.motivo
    ));
  end if;
  return null;
end;
$$;

create trigger automacao_evento_movimento
  after insert on public.lead_movimentos
  for each row execute function public.automacao_evento_movimento();

create or replace function public.automacao_evento_mensagem()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.automacao_eventos (conta_id, tipo, lead_id, dados)
  select new.conta_id, 'mensagem_recebida', c.lead_id, jsonb_build_object(
    'mensagem_id', new.id,
    'conversa_id', c.id,
    'conexao_id', c.conexao_id
  )
  from public.conversas c
  where c.id = new.conversa_id;
  return null;
end;
$$;

create trigger automacao_evento_mensagem
  after insert on public.mensagens
  for each row when (new.origem = 'lead')
  execute function public.automacao_evento_mensagem();

create or replace function public.automacao_evento_tag()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.automacao_eventos (conta_id, tipo, lead_id, dados)
  values (new.conta_id, 'tag_aplicada', new.lead_id, jsonb_build_object('tag_id', new.tag_id));
  return null;
end;
$$;

create trigger automacao_evento_tag
  after insert on public.lead_tags
  for each row execute function public.automacao_evento_tag();

-- ---------------------------------------------------------------------------
-- Mensagens: origem 'automacao' (substitui funções da fundação)
-- ---------------------------------------------------------------------------

-- REGRA CENTRAL (mesma regra de entrada/reentrada da fundação). Mudanças:
--  * insere o evento 'lead_novo' (com a conexão) quando cria o lead;
--  * o eco fromMe casa também com mensagem pendente de origem 'automacao'.
create or replace function public.registrar_mensagem_recebida(
  p_conexao_id uuid,
  p_telefone text,
  p_nome text,
  p_externo_id text,
  p_from_me boolean,
  p_tipo public.mensagem_tipo,
  p_texto text,
  p_midia_path text default null,
  p_midia_mime text default null,
  p_midia_nome text default null,
  p_criado_em timestamptz default now()
)
returns table (mensagem_id uuid, conversa_id uuid, lead_id uuid, lead_criado boolean, reentrou boolean, duplicada boolean)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_conexao public.conexoes%rowtype;
  v_lead public.leads%rowtype;
  v_etapa_tipo public.etapa_tipo;
  v_entrada uuid;
  v_conversa uuid;
  v_msg uuid;
  v_previa text;
  v_lead_criado boolean := false;
  v_reentrou boolean := false;
  v_existe boolean;
  v_criado timestamptz;
begin
  -- O WhatsApp manda o horário em segundos. Para mensagem ao vivo, usa o instante do recebimento
  -- (com milissegundos), que preserva a ordem de chegada de mensagens do mesmo segundo.
  v_criado := case
    when p_criado_em is null then clock_timestamp()
    when abs(extract(epoch from (clock_timestamp() - p_criado_em))) < 120 then clock_timestamp()
    else p_criado_em
  end;
  select * into v_conexao from public.conexoes where id = p_conexao_id;
  if not found then
    raise exception 'conexao_inexistente' using errcode = 'P0002';
  end if;

  -- Serializa mensagens do mesmo telefone na conta (evita lead duplicado em webhooks concorrentes).
  perform public.travar_lead(v_conexao.conta_id, p_telefone);

  select * into v_lead from public.leads where conta_id = v_conexao.conta_id and telefone = p_telefone for update;
  v_existe := found;

  -- Idempotência: mensagem já registrada nesta conversa.
  if v_existe and p_externo_id is not null then
    select m.id, m.conversa_id into v_msg, v_conversa
      from public.mensagens m
      join public.conversas c on c.id = m.conversa_id
     where c.lead_id = v_lead.id and c.conexao_id = v_conexao.id and m.externo_id = p_externo_id;
    if v_msg is not null then
      return query select v_msg, v_conversa, v_lead.id, false, false, true;
      return;
    end if;
  end if;

  if not v_existe then
    if p_from_me then
      -- Mensagem do celular para alguém que ainda não é lead: descarta.
      return query select null::uuid, null::uuid, null::uuid, false, false, false;
      return;
    end if;
    v_entrada := public.etapa_entrada(v_conexao.funil_entrada_id);
    insert into public.leads (conta_id, telefone, nome, funil_id, etapa_id)
      values (v_conexao.conta_id, p_telefone, nullif(trim(p_nome), ''), v_conexao.funil_entrada_id, v_entrada)
      returning * into v_lead;
    insert into public.lead_movimentos (conta_id, lead_id, de_etapa_id, para_etapa_id, de_etapa_nome, para_etapa_nome, motivo)
      select v_lead.conta_id, v_lead.id, null, e.id, null, e.nome, 'entrada'
        from public.etapas e where e.id = v_entrada;
    insert into public.automacao_eventos (conta_id, tipo, lead_id, dados)
      values (v_lead.conta_id, 'lead_novo', v_lead.id, jsonb_build_object('conexao_id', v_conexao.id));
    v_lead_criado := true;
  elsif not p_from_me then
    select tipo into v_etapa_tipo from public.etapas where id = v_lead.etapa_id;
    if v_etapa_tipo in ('ganho', 'perdido') then
      v_entrada := public.etapa_entrada(v_conexao.funil_entrada_id);
      v_reentrou := public.mover_lead(v_conexao.conta_id, v_lead.id, v_entrada, 'reentrada_automatica', null);
    end if;
    if v_lead.nome is null and nullif(trim(p_nome), '') is not null then
      update public.leads set nome = trim(p_nome) where id = v_lead.id;
    end if;
  end if;

  insert into public.conversas (conta_id, lead_id, conexao_id)
    values (v_conexao.conta_id, v_lead.id, v_conexao.id)
    on conflict (lead_id, conexao_id) do nothing;
  select id into v_conversa from public.conversas where lead_id = v_lead.id and conexao_id = v_conexao.id;

  -- Eco de envio do CRM ou de automação cuja confirmação se perdeu (timeout do provedor): casa com a
  -- mensagem pendente/falha sem externo_id, do mesmo tipo e texto, dos últimos 10 minutos.
  if p_from_me and p_externo_id is not null then
    update public.mensagens m
       set externo_id = p_externo_id, status = 'enviada', erro = null
     where m.id = (
       select m2.id from public.mensagens m2
        where m2.conversa_id = v_conversa
          and m2.origem in ('crm', 'automacao')
          and m2.externo_id is null
          and m2.status in ('pendente', 'falhou')
          and m2.tipo = p_tipo
          and (p_tipo <> 'texto' or m2.texto is not distinct from p_texto)
          and m2.criado_em > now() - interval '10 minutes'
        order by m2.criado_em asc
        limit 1
     )
    returning m.id into v_msg;
    if v_msg is not null then
      return query select v_msg, v_conversa, v_lead.id, false, false, true;
      return;
    end if;
  end if;

  insert into public.mensagens
    (conta_id, conversa_id, direcao, origem, tipo, texto, midia_path, midia_mime, midia_nome, status, externo_id, criado_em)
  values
    (v_conexao.conta_id, v_conversa,
     case when p_from_me then 'saida' else 'entrada' end::public.mensagem_direcao,
     case when p_from_me then 'celular' else 'lead' end::public.mensagem_origem,
     p_tipo, p_texto, p_midia_path, p_midia_mime, p_midia_nome,
     case when p_from_me then 'enviada' else 'recebida' end::public.mensagem_status,
     p_externo_id, v_criado)
  returning id into v_msg;

  v_previa := public.previa_mensagem(p_tipo, p_texto);

  update public.conversas
     set ultima_mensagem_em = greatest(coalesce(ultima_mensagem_em, v_criado), v_criado),
         ultima_mensagem_previa = case when ultima_mensagem_em is null or v_criado >= ultima_mensagem_em then v_previa else ultima_mensagem_previa end,
         nao_lidas = nao_lidas + case when p_from_me then 0 else 1 end
   where id = v_conversa;

  update public.leads
     set ultima_mensagem_em = greatest(coalesce(ultima_mensagem_em, v_criado), v_criado)
   where id = v_lead.id;

  return query select v_msg, v_conversa, v_lead.id, v_lead_criado, v_reentrou, false;
end;
$$;

-- Registra mensagem enviada (status pendente) e atualiza prévias.
--  * p_origem 'crm' (padrão): atribui o responsável se a conversa não tem um e zera nao_lidas.
--  * p_origem 'automacao': não mexe no responsável nem em nao_lidas; p_usuario_id pode ser nulo.
-- Trava na mesma ordem de registrar_mensagem_recebida (advisory → lead → conversa) para não haver deadlock.
drop function public.registrar_mensagem_enviada(uuid, uuid, uuid, public.mensagem_tipo, text, text, text, text);

create or replace function public.registrar_mensagem_enviada(
  p_conta_id uuid,
  p_conversa_id uuid,
  p_usuario_id uuid,
  p_tipo public.mensagem_tipo,
  p_texto text,
  p_midia_path text default null,
  p_midia_mime text default null,
  p_midia_nome text default null,
  p_origem public.mensagem_origem default 'crm'
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_conversa public.conversas%rowtype;
  v_telefone text;
  v_msg uuid;
  v_previa text;
  v_automacao boolean;
begin
  if p_origem is null or p_origem not in ('crm', 'automacao') then
    raise exception 'origem_invalida' using errcode = '22023';
  end if;
  v_automacao := p_origem = 'automacao';

  select l.telefone into v_telefone
    from public.conversas c join public.leads l on l.id = c.lead_id
   where c.id = p_conversa_id and c.conta_id = p_conta_id;
  if not found then
    raise exception 'conversa_inexistente' using errcode = 'P0002';
  end if;

  perform public.travar_lead(p_conta_id, v_telefone);
  perform 1 from public.leads where conta_id = p_conta_id and telefone = v_telefone for update;
  select * into v_conversa from public.conversas where id = p_conversa_id for update;

  insert into public.mensagens
    (conta_id, conversa_id, direcao, origem, tipo, texto, midia_path, midia_mime, midia_nome, status, enviado_por)
  values
    (v_conversa.conta_id, v_conversa.id, 'saida', p_origem, p_tipo, p_texto, p_midia_path, p_midia_mime, p_midia_nome, 'pendente', p_usuario_id)
  returning id into v_msg;

  v_previa := public.previa_mensagem(p_tipo, p_texto);

  update public.conversas
     set ultima_mensagem_em = now(),
         ultima_mensagem_previa = v_previa,
         nao_lidas = case when v_automacao then nao_lidas else 0 end,
         responsavel_id = case when v_automacao then responsavel_id else coalesce(responsavel_id, p_usuario_id) end
   where id = v_conversa.id;

  update public.leads
     set ultima_mensagem_em = now()
   where id = v_conversa.lead_id;

  return v_msg;
end;
$$;

-- Confirma envio aceito pelo provedor (CRM ou automação). Igual à fundação, aceitando 'automacao'.
create or replace function public.confirmar_envio(p_conta_id uuid, p_mensagem_id uuid, p_externo_id text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_msg public.mensagens%rowtype;
  v_telefone text;
begin
  select l.telefone into v_telefone
    from public.mensagens m
    join public.conversas c on c.id = m.conversa_id
    join public.leads l on l.id = c.lead_id
   where m.id = p_mensagem_id and m.conta_id = p_conta_id;
  if not found then
    raise exception 'mensagem_inexistente' using errcode = 'P0002';
  end if;
  perform public.travar_lead(p_conta_id, v_telefone);

  select * into v_msg from public.mensagens where id = p_mensagem_id for update;
  if v_msg.origem not in ('crm', 'automacao') then
    raise exception 'mensagem_invalida' using errcode = '22023';
  end if;

  delete from public.mensagens
   where conversa_id = v_msg.conversa_id and externo_id = p_externo_id and id <> v_msg.id and origem = 'celular';

  update public.mensagens
     set externo_id = p_externo_id,
         erro = null,
         status = case when status in ('pendente', 'falhou') then 'enviada'::public.mensagem_status else status end
   where id = v_msg.id;
end;
$$;

-- Marca envio como falho (CRM ou automação).
create or replace function public.falhar_envio(p_conta_id uuid, p_mensagem_id uuid, p_erro text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.mensagens
     set status = 'falhou', erro = left(p_erro, 500)
   where id = p_mensagem_id and conta_id = p_conta_id and origem in ('crm', 'automacao') and status in ('pendente', 'falhou');
  if not found then
    raise exception 'mensagem_inexistente' using errcode = 'P0002';
  end if;
end;
$$;

-- Status vindo do webhook. Igual à fundação; o erro do WhatsApp também vale para mensagem de automação.
create or replace function public.atualizar_status_mensagem(p_conexao_id uuid, p_externo_id text, p_status public.mensagem_status)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_qtd integer;
  v_conta uuid;
begin
  select conta_id into v_conta from public.conexoes where id = p_conexao_id;
  if v_conta is null then
    return 0;
  end if;
  update public.mensagens m
     set status = p_status
    from public.conversas c
   where m.conta_id = v_conta
     and m.externo_id = p_externo_id
     and c.id = m.conversa_id
     and c.conexao_id = p_conexao_id
     and m.direcao = 'saida'
     and (
       -- erro do WhatsApp só vale enquanto não houve entrega
       (p_status = 'falhou' and m.origem in ('crm', 'automacao') and m.status in ('pendente', 'enviada'))
       or
       case m.status when 'pendente' then 0 when 'falhou' then 0 when 'enviada' then 1 when 'entregue' then 2 when 'lida' then 3 else 0 end
       <
       case p_status when 'enviada' then 1 when 'entregue' then 2 when 'lida' then 3 else 0 end
     );
  get diagnostics v_qtd = row_count;
  return v_qtd;
end;
$$;

-- ---------------------------------------------------------------------------
-- Helpers do motor
-- ---------------------------------------------------------------------------

-- Nó inicial: destino da aresta 'padrao' que sai do nó gatilho. Null = fluxo sem ações.
create or replace function public.automacao_no_inicial(p_grafo jsonb)
returns text
language sql immutable set search_path = ''
as $$
  select a ->> 'destino'
    from jsonb_array_elements(case when jsonb_typeof(p_grafo -> 'arestas') = 'array' then p_grafo -> 'arestas' else '[]'::jsonb end) a
   where a ->> 'origem' = (
           select n ->> 'id'
             from jsonb_array_elements(case when jsonb_typeof(p_grafo -> 'nos') = 'array' then p_grafo -> 'nos' else '[]'::jsonb end) n
            where n ->> 'tipo' = 'gatilho'
            limit 1
         )
     and coalesce(a ->> 'saida', 'padrao') = 'padrao'
     and a ->> 'destino' is not null
   limit 1;
$$;

-- O evento casa com o gatilho (tipo + filtros de gatilho_config, em camelCase como no grafo)?
create or replace function public.automacao_gatilho_casa(
  p_tipo public.automacao_gatilho_tipo,
  p_config jsonb,
  p_dados jsonb,
  p_texto text,
  p_automacao_id uuid
)
returns boolean
language sql immutable set search_path = ''
as $$
  select coalesce(case p_tipo
    when 'lead_entrou_etapa' then
      p_config ->> 'etapaId' = p_dados ->> 'etapa_id'
      and (
        jsonb_typeof(p_config -> 'motivos') is distinct from 'array'
        or jsonb_array_length(p_config -> 'motivos') = 0
        or (p_config -> 'motivos') ? (p_dados ->> 'motivo')
      )
    when 'lead_novo' then
      nullif(p_config ->> 'conexaoId', '') is null or p_config ->> 'conexaoId' = p_dados ->> 'conexao_id'
    when 'mensagem_recebida' then
      (nullif(p_config ->> 'conexaoId', '') is null or p_config ->> 'conexaoId' = p_dados ->> 'conexao_id')
      and (
        nullif(trim(p_config ->> 'palavraChave'), '') is null
        or strpos(lower(coalesce(p_texto, '')), lower(trim(p_config ->> 'palavraChave'))) > 0
      )
    when 'tag_aplicada' then
      p_config ->> 'tagId' = p_dados ->> 'tag_id'
    when 'manual' then
      p_dados ->> 'automacao_id' = p_automacao_id::text
    else false
  end, false);
$$;

-- Confere o lease do worker e trava a execução. Erro 'lease_perdido' (55000) quando o token não
-- confere, o lease venceu ou a execução já terminou (parada, reiniciada, excluída).
create or replace function public.automacao_conferir_lease(p_execucao_id uuid, p_trava_token uuid)
returns public.automacao_execucoes
language plpgsql security definer set search_path = ''
as $$
declare
  v_exec public.automacao_execucoes%rowtype;
begin
  select * into v_exec from public.automacao_execucoes where id = p_execucao_id for update;
  if not found
     or p_trava_token is null
     or v_exec.trava_token is distinct from p_trava_token
     or v_exec.trava_ate is null
     or v_exec.trava_ate < now()
     or v_exec.status not in ('ativa', 'esperando') then
    raise exception 'lease_perdido' using errcode = '55000';
  end if;
  return v_exec;
end;
$$;

-- Pega a trava advisory do lead da execução (primeira trava da ordem). Devolve a execução sem travá-la.
create or replace function public.automacao_travar_lead_da_execucao(p_conta_id uuid, p_execucao_id uuid)
returns public.automacao_execucoes
language plpgsql security definer set search_path = ''
as $$
declare
  v_exec public.automacao_execucoes%rowtype;
  v_telefone text;
begin
  select x.* into v_exec from public.automacao_execucoes x where x.id = p_execucao_id and x.conta_id = p_conta_id;
  if not found then
    raise exception 'execucao_inexistente' using errcode = 'P0002';
  end if;
  select l.telefone into v_telefone from public.leads l where l.id = v_exec.lead_id;
  perform public.travar_lead(p_conta_id, v_telefone);
  perform 1 from public.leads where id = v_exec.lead_id for update;
  return v_exec;
end;
$$;

-- ---------------------------------------------------------------------------
-- Motor: eventos → execuções
-- ---------------------------------------------------------------------------

-- Consome até p_limite eventos pendentes. Para cada um: acorda esperas de resposta (mensagem_recebida),
-- casa com os fluxos ativos pela versão publicada, aplica reentrada e o limite de 20 execuções
-- criadas por lead por hora (somando fluxos), registra os ignorados, cria as execuções e marca o
-- evento como processado. Devolve quantos eventos processou (com ou sem erro; os adiados não contam).
-- Falha passageira num evento (40P01 deadlock, 40001 serialização, 55P03 lock_timeout): o evento não é marcado
-- e volta na próxima volta (tentativas + 1; na 5ª fica processado com o erro). Os eventos seguintes do mesmo
-- lead neste lote também ficam para a próxima volta, para não passarem na frente dele.
-- Travas por evento: travar_lead → execuções do lead (for no key update) → fluxo (for key share, como a
-- checagem de FK). Pausar/ativar/excluir/publicar travam o fluxo com for no key update, que não conflita com
-- key share, e depois as execuções na ordem do telefone do lead: sem ciclo com este consumidor.
create or replace function public.automacoes_consumir_eventos(p_limite integer default 100)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_ev record;
  v_auto record;
  v_lead public.leads%rowtype;
  v_texto text;
  v_ativa uuid;
  v_motivo text;
  v_conversa uuid;
  v_conexao uuid;
  v_no text;
  v_etapa_ref uuid;
  v_disparado_por uuid;
  v_qtd integer := 0;
  v_estado text;
  v_msg text;
  v_adiados uuid[] := '{}';
  v_auto_status public.automacao_status;
  v_auto_excluido timestamptz;
begin
  for v_ev in
    with lote as (
      select e.id
        from public.automacao_eventos e
       where e.processado_em is null
       order by e.id
       limit greatest(coalesce(p_limite, 0), 0)
       for update skip locked
    )
    select e.*, l.telefone
      from lote
      join public.automacao_eventos e on e.id = lote.id
      join public.leads l on l.id = e.lead_id
     -- Trava os leads sempre na mesma ordem (evita deadlock entre consumidores); por lead, na ordem dos eventos.
     order by e.conta_id, l.telefone, e.id
  loop
    -- Um evento anterior do mesmo lead ficou para a próxima volta: este também fica (ordem por lead).
    if v_ev.lead_id = any(v_adiados) then
      continue;
    end if;
    -- Cada evento é isolado: um evento que falha (dado inesperado, objeto apagado no meio) fica processado
    -- com o código do erro e não trava a fila. O bloco desfaz só o que este evento fez.
    begin
      perform public.travar_lead(v_ev.conta_id, v_ev.telefone);
      select * into v_lead from public.leads where id = v_ev.lead_id;

      v_texto := null;
      if v_ev.tipo = 'mensagem_recebida' then
        select m.texto into v_texto from public.mensagens m where m.id = (v_ev.dados ->> 'mensagem_id')::uuid;
        -- Acorda as execuções do lead paradas num "esperar resposta" que começou antes deste evento chegar
        -- (ordem de chegada pelo id do evento, não pelo horário da mensagem no WhatsApp).
        update public.automacao_execucoes x
           set proximo_em = now(), atualizado_em = now()
         where x.lead_id = v_ev.lead_id
           and x.status = 'esperando'
           and x.esperando ->> 'tipo' = 'resposta'
           and v_ev.id > coalesce((x.esperando ->> 'desde_evento')::bigint, 0)
           and x.proximo_em > now();
      end if;

      for v_auto in
        select a.id as automacao_id, v.id as versao_id, v.grafo, v.reentrada, v.gatilho_tipo
          from public.automacoes a
          join public.automacao_versoes v on v.id = a.versao_publicada_id
         where a.conta_id = v_ev.conta_id
           and a.status = 'ativa'
           and a.excluido_em is null
           and v.gatilho_tipo = v_ev.tipo
           and public.automacao_gatilho_casa(v.gatilho_tipo, v.gatilho_config, v_ev.dados, v_texto, a.id)
         order by a.criado_em, a.id
      loop
        -- Status atual do fluxo, relido sob key share (a mesma trava da FK da execução; não espera
        -- pausar/ativar, que usam for no key update): o fluxo pausado depois da leitura do laço gera a execução
        -- já congelada; o excluído não gera nada.
        select a.status, a.excluido_em into v_auto_status, v_auto_excluido
          from public.automacoes a where a.id = v_auto.automacao_id
          for key share;
        if v_auto_excluido is not null or v_auto_status = 'rascunho' then
          continue;
        end if;

        select x.id into v_ativa
          from public.automacao_execucoes x
         where x.automacao_id = v_auto.automacao_id and x.lead_id = v_ev.lead_id and x.status in ('ativa', 'esperando')
         for no key update;

        v_motivo := null;
        if v_auto.reentrada = 'apos_terminar' and v_ativa is not null then
          v_motivo := 'execucao_ativa';
        elsif v_auto.reentrada = 'uma_vez' and exists (
          select 1 from public.automacao_execucoes x
           where x.automacao_id = v_auto.automacao_id and x.lead_id = v_ev.lead_id
        ) then
          v_motivo := 'ja_executou';
        elsif (
          select count(*) from public.automacao_execucoes x
           where x.lead_id = v_ev.lead_id and x.iniciado_em > now() - interval '1 hour'
        ) >= 20 then
          v_motivo := 'limite_execucoes';
        end if;

        if v_motivo is not null then
          -- Um registro por (fluxo, lead, motivo) por hora: um lead que escreve muito não enche a tabela.
          insert into public.automacao_gatilhos_ignorados (conta_id, automacao_id, lead_id, evento_id, gatilho_tipo, motivo)
          select v_ev.conta_id, v_auto.automacao_id, v_ev.lead_id, v_ev.id, v_ev.tipo, v_motivo
           where not exists (
             select 1 from public.automacao_gatilhos_ignorados gi
              where gi.lead_id = v_ev.lead_id
                and gi.automacao_id = v_auto.automacao_id
                and gi.motivo = v_motivo
                and gi.criado_em > now() - interval '1 hour'
           );
          continue;
        end if;

        -- reiniciar: cancela a ativa (um worker com lease recebe lease_perdido no próximo passo).
        if v_ativa is not null then
          update public.automacao_execucoes
             set status = 'cancelada', motivo_fim = 'reiniciada', finalizado_em = now(), atualizado_em = now(),
                 proximo_em = null, esperando = null, trava_token = null, trava_ate = null
           where id = v_ativa;
        end if;

        -- Conversa de contexto: a do evento; senão a da conexão do evento; senão a mais recente do lead.
        v_conversa := null;
        v_conexao := null;
        if v_ev.dados ? 'conversa_id' and nullif(v_ev.dados ->> 'conversa_id', '') is not null then
          select c.id, c.conexao_id into v_conversa, v_conexao
            from public.conversas c
           where c.id = (v_ev.dados ->> 'conversa_id')::uuid and c.lead_id = v_ev.lead_id;
        end if;
        if v_conversa is null and nullif(v_ev.dados ->> 'conexao_id', '') is not null then
          select c.id, c.conexao_id into v_conversa, v_conexao
            from public.conversas c
           where c.lead_id = v_ev.lead_id and c.conexao_id = (v_ev.dados ->> 'conexao_id')::uuid;
        end if;
        if v_conversa is null then
          select c.id, c.conexao_id into v_conversa, v_conexao
            from public.conversas c
           where c.lead_id = v_ev.lead_id
           order by c.ultima_mensagem_em desc nulls last, c.criado_em desc
           limit 1;
        end if;

        -- Etapa de referência: a etapa em que o lead entrou (gatilho lead_entrou_etapa) ou a atual.
        -- Só se a etapa ainda existe (pode ter sido apagada entre o evento e o consumo).
        v_etapa_ref := case
          when v_ev.tipo = 'lead_entrou_etapa' then (v_ev.dados ->> 'etapa_id')::uuid
          else v_lead.etapa_id
        end;
        if v_etapa_ref is not null and not exists (select 1 from public.etapas e where e.id = v_etapa_ref) then
          v_etapa_ref := null;
        end if;
        -- Quem disparou: só se o usuário ainda existe no Auth.
        v_disparado_por := nullif(v_ev.dados ->> 'usuario_id', '')::uuid;
        if v_disparado_por is not null and not exists (select 1 from auth.users u where u.id = v_disparado_por) then
          v_disparado_por := null;
        end if;

        v_no := public.automacao_no_inicial(v_auto.grafo);
        insert into public.automacao_execucoes
          (conta_id, automacao_id, versao_id, lead_id, conversa_id, conexao_id, evento_id, disparado_por,
           status, no_atual, proximo_em, etapa_referencia, motivo_fim, finalizado_em, pausada)
        values
          (v_ev.conta_id, v_auto.automacao_id, v_auto.versao_id, v_ev.lead_id, v_conversa, v_conexao, v_ev.id,
           v_disparado_por,
           case when v_no is null then 'concluida' else 'ativa' end::public.automacao_execucao_status,
           v_no,
           case when v_no is null then null else now() end,
           v_etapa_ref,
           case when v_no is null then 'sem_acoes' end,
           case when v_no is null then now() end,
           v_no is not null and v_auto_status = 'pausada');
      end loop;

      update public.automacao_eventos set processado_em = now() where id = v_ev.id;
    exception when others then
      get stacked diagnostics v_estado = returned_sqlstate, v_msg = message_text;
      if v_estado in ('40P01', '40001', '55P03') and v_ev.tentativas + 1 < 5 then
        -- Passageira: tenta de novo na próxima volta (o evento segue travado por este lote até o commit).
        raise warning 'automacao: evento % adiado (tentativa %): % %', v_ev.id, v_ev.tentativas + 1, v_estado, v_msg;
        update public.automacao_eventos set tentativas = tentativas + 1 where id = v_ev.id;
        v_adiados := v_adiados || v_ev.lead_id;
        continue;
      end if;
      raise warning 'automacao: evento % falhou no consumo: % %', v_ev.id, v_estado, v_msg;
      update public.automacao_eventos
         set processado_em = now(), erro = left(v_estado || ':' || coalesce(v_msg, ''), 200),
             tentativas = tentativas + case when v_estado in ('40P01', '40001', '55P03') then 1 else 0 end
       where id = v_ev.id;
    end;
    v_qtd := v_qtd + 1;
  end loop;

  return v_qtd;
end;
$$;

-- Reivindica até p_limite execuções vencidas (proximo_em <= now()) de fluxos 'ativa' e não excluídos,
-- sem lease válido, com um trava_token novo. Devolve o necessário para o worker rodar os nós.
-- passo_iniciado_*: passo 'iniciado' do nó atual (retomada depois de queda; envio não reenvia).
-- agora_banco: now() do banco nesta reivindicação. O worker decide vencimento de espera e idade do envio sem
-- confirmação por ele (nunca pelo relógio do processo).
create or replace function public.automacoes_reivindicar(
  p_limite integer default 50,
  p_lease_segundos integer default 120,
  p_por_conta integer default 10
)
returns table (
  id uuid,
  conta_id uuid,
  automacao_id uuid,
  versao_id uuid,
  lead_id uuid,
  conversa_id uuid,
  conexao_id uuid,
  status public.automacao_execucao_status,
  no_atual text,
  esperando jsonb,
  etapa_referencia uuid,
  iniciado_em timestamptz,
  tentativas integer,
  trava_token uuid,
  trava_ate timestamptz,
  grafo jsonb,
  saida jsonb,
  gatilho_tipo public.automacao_gatilho_tipo,
  passo_iniciado_id uuid,
  passo_iniciado_mensagem_id uuid,
  passo_iniciado_provedor_em timestamptz,
  passo_final_status public.automacao_passo_status,
  passo_final_saida text,
  agora_banco timestamptz
)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if coalesce(p_lease_segundos, 0) <= 0 then
    raise exception 'lease_invalido' using errcode = '22023';
  end if;

  return query
  with candidatas as (
    -- Justiça entre contas: no máximo p_por_conta execuções de cada conta por volta, as mais antigas primeiro.
    -- Pula a execução parada num envio cuja conexão ainda não está na vez do ritmo (volta quando estiver).
    select c.id, c.proximo_em
      from (
        select x.id, x.proximo_em,
               row_number() over (partition by x.conta_id order by x.proximo_em, x.id) as n
          from public.automacao_execucoes x
          join public.automacoes a on a.id = x.automacao_id
          join public.automacao_versoes v on v.id = x.versao_id
         where x.status in ('ativa', 'esperando')
           and not x.pausada
           and x.proximo_em <= now()
           and (x.trava_ate is null or x.trava_ate < now())
           and a.status = 'ativa'
           and a.excluido_em is null
           and not exists (
             select 1 from public.conexao_ritmo_envio r
              where r.conexao_id = x.conexao_id
                and r.proximo_envio_em > now()
                and x.status = 'ativa'
                and exists (
                  select 1 from jsonb_array_elements(v.grafo -> 'nos') n
                   where n ->> 'id' = x.no_atual and n ->> 'tipo' = 'enviar_mensagem'
                )
           )
      ) c
     where c.n <= greatest(coalesce(p_por_conta, 1), 1)
     order by c.proximo_em
     limit greatest(coalesce(p_limite, 0), 0)
  ),
  alvo as (
    select x.id
      from public.automacao_execucoes x
      join candidatas c on c.id = x.id
     -- Rechecagem sob a trava da linha (outro worker pode ter reivindicado, ou o fluxo pode ter sido pausado,
     -- entre a leitura e a trava).
     where x.status in ('ativa', 'esperando')
       and not x.pausada
       and x.proximo_em <= now()
       and (x.trava_ate is null or x.trava_ate < now())
     for update of x skip locked
  ),
  upd as (
    update public.automacao_execucoes x
       set trava_token = gen_random_uuid(),
           trava_ate = now() + make_interval(secs => p_lease_segundos),
           atualizado_em = now()
      from alvo
     where x.id = alvo.id
    returning x.*
  )
  select u.id, u.conta_id, u.automacao_id, u.versao_id, u.lead_id, u.conversa_id, u.conexao_id,
         u.status, u.no_atual, u.esperando, u.etapa_referencia, u.iniciado_em, u.tentativas,
         u.trava_token, u.trava_ate, v.grafo, v.saida, v.gatilho_tipo,
         p.id, p.mensagem_id, p.provedor_em, f.status, f.saida, now()
    from upd u
    join public.automacao_versoes v on v.id = u.versao_id
    -- Passo 'iniciado' do nó atual (retomada de envio depois de queda: não reenvia).
    left join lateral (
      select ps.id, ps.mensagem_id, ps.provedor_em
        from public.automacao_passos ps
       where ps.execucao_id = u.id and ps.no_id = u.no_atual and ps.status = 'iniciado'
       order by ps.iniciado_em desc
       limit 1
    ) p on true
    -- Passo final (com saída) do nó atual: o nó já rodou; o worker segue pela saída gravada sem rodá-lo
    -- de novo. Defesa extra: o motor fecha o passo e avança na mesma transação.
    left join lateral (
      select ps.status, ps.saida
        from public.automacao_passos ps
       where ps.execucao_id = u.id and ps.no_id = u.no_atual
         and ps.status not in ('iniciado', 'adiado') and ps.saida is not null
       order by ps.iniciado_em desc
       limit 1
    ) f on true
   order by u.proximo_em;
end;
$$;

-- Condições de saída do fluxo (opção "saida" da versão). Devolve o motivo ou null.
--   'etapa_final'        etapaFinal (padrão ligada): lead em etapa ganho/perdido. Não vale quando o gatilho é
--                        lead_entrou_etapa numa etapa ganho/perdido (ex.: pós-venda ao entrar em Ganho).
--   'saiu_etapa_gatilho' saiuEtapaGatilho (padrão ligada, só gatilho lead_entrou_etapa): leads.etapa_id <> etapa_referencia
--   'humano_respondeu'   humanoRespondeu (padrão desligada): saída 'celular' ou 'crm' com enviado_por, depois de iniciado_em
--   'tag'                tagId: o lead tem a tag
-- Não altera nada: quem cancela é o worker (automacao_avancar com status 'cancelada' e o motivo).
create or replace function public.automacao_checar_saida(p_execucao_id uuid)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_exec public.automacao_execucoes%rowtype;
  v_saida jsonb;
  v_gatilho public.automacao_gatilho_tipo;
  v_gatilho_config jsonb;
  v_etapa uuid;
  v_etapa_tipo public.etapa_tipo;
  v_gatilho_final boolean := false;
begin
  select * into v_exec from public.automacao_execucoes where id = p_execucao_id;
  if not found then
    raise exception 'execucao_inexistente' using errcode = 'P0002';
  end if;
  select coalesce(v.saida, '{}'::jsonb), v.gatilho_tipo, v.gatilho_config into v_saida, v_gatilho, v_gatilho_config
    from public.automacao_versoes v where v.id = v_exec.versao_id;
  -- Gatilho "entrou numa etapa final": o fluxo existe justamente para o lead em ganho/perdido.
  if v_gatilho = 'lead_entrou_etapa' then
    select e.tipo in ('ganho', 'perdido') into v_gatilho_final
      from public.etapas e
     where e.id::text = v_gatilho_config ->> 'etapaId';
    v_gatilho_final := coalesce(v_gatilho_final, false);
  end if;
  select l.etapa_id, e.tipo into v_etapa, v_etapa_tipo
    from public.leads l join public.etapas e on e.id = l.etapa_id
   where l.id = v_exec.lead_id;

  if coalesce((v_saida ->> 'etapaFinal')::boolean, true) and not v_gatilho_final and v_etapa_tipo in ('ganho', 'perdido') then
    return 'etapa_final';
  end if;

  if v_gatilho = 'lead_entrou_etapa'
     and coalesce((v_saida ->> 'saiuEtapaGatilho')::boolean, true)
     and v_exec.etapa_referencia is not null
     and v_etapa is distinct from v_exec.etapa_referencia then
    return 'saiu_etapa_gatilho';
  end if;

  if coalesce((v_saida ->> 'humanoRespondeu')::boolean, false) and exists (
    select 1
      from public.conversas c
      join public.mensagens m on m.conversa_id = c.id
     where c.lead_id = v_exec.lead_id
       and m.direcao = 'saida'
       and (m.origem = 'celular' or (m.origem = 'crm' and m.enviado_por is not null))
       and m.criado_em > v_exec.iniciado_em
  ) then
    return 'humano_respondeu';
  end if;

  if nullif(v_saida ->> 'tagId', '') is not null and exists (
    select 1 from public.lead_tags lt
     where lt.lead_id = v_exec.lead_id and lt.tag_id::text = v_saida ->> 'tagId'
  ) then
    return 'tag';
  end if;

  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Motor: passos e avanço (conferem o lease)
-- ---------------------------------------------------------------------------

-- Abre ou fecha um passo do histórico.
--  * p_passo_id null: cria o passo (status 'iniciado' ou já final) e devolve o id.
--  * p_passo_id preenchido: fecha esse passo 'iniciado' da execução com o status final.
-- Status final ('ok','erro','pulado','adiado') grava finalizado_em.
create or replace function public.automacao_registrar_passo(
  p_execucao_id uuid,
  p_trava_token uuid,
  p_no_id text,
  p_no_tipo text,
  p_status public.automacao_passo_status,
  p_saida text default null,
  p_detalhe text default null,
  p_mensagem_id uuid default null,
  p_passo_id uuid default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_exec public.automacao_execucoes%rowtype;
  v_passo uuid;
begin
  v_exec := public.automacao_conferir_lease(p_execucao_id, p_trava_token);

  if p_passo_id is null then
    if p_no_id is null or p_no_tipo is null or p_status is null then
      raise exception 'passo_invalido' using errcode = '22023';
    end if;
    insert into public.automacao_passos
      (conta_id, execucao_id, automacao_id, lead_id, no_id, no_tipo, status, saida, detalhe, mensagem_id, finalizado_em)
    values
      (v_exec.conta_id, v_exec.id, v_exec.automacao_id, v_exec.lead_id, p_no_id, p_no_tipo, p_status, p_saida,
       left(p_detalhe, 1000), p_mensagem_id, case when p_status = 'iniciado' then null else now() end)
    returning id into v_passo;
    return v_passo;
  end if;

  if p_status is null or p_status = 'iniciado' then
    raise exception 'passo_invalido' using errcode = '22023';
  end if;
  update public.automacao_passos
     set status = p_status,
         saida = p_saida,
         detalhe = left(p_detalhe, 1000),
         mensagem_id = coalesce(p_mensagem_id, mensagem_id),
         finalizado_em = now()
   where id = p_passo_id and execucao_id = v_exec.id and status = 'iniciado'
  returning id into v_passo;
  if v_passo is null then
    raise exception 'passo_inexistente' using errcode = 'P0002';
  end if;
  return v_passo;
end;
$$;

-- Fecha o nó atual e move a execução, numa transação só (o nó nunca roda duas vezes por queda entre as duas coisas).
--  * p_passo_status preenchido: grava o passo do nó que terminou. Com p_passo_id, fecha esse passo 'iniciado'
--    (envio); sem ele, cria um passo final para p_passo_no_id/p_passo_no_tipo.
--  * p_status 'ativa' | 'esperando': no_atual = p_proximo_no (obrigatório), proximo_em = coalesce(p_proximo_em, now()),
--    esperando = p_esperando (só em 'esperando'), tentativas = 0. O lease é mantido e renovado por p_lease_segundos
--    (o worker segue rodando nós) só quando o status é 'ativa', proximo_em <= now() e p_soltar_lease = false;
--    senão é solto.
--    Em 'esperando', p_esperando traz { tipo, duracao_ms } (tempo, resposta) ou { tipo, ate } (horário comercial,
--    com o ate vindo de proxima_abertura). O banco grava esperando = { tipo, desde, ate[, desde_evento] } com o
--    próprio relógio: desde = now(), ate = now() + duracao_ms; proximo_em = coalesce(p_proximo_em, ate).
--    Em "resposta", esperando.desde_evento é o id do último evento do lead já gravado. Responder = existir evento
--    mensagem_recebida do lead com id maior (ordem de chegada; o horário da mensagem no WhatsApp pode ser
--    antigo). Se já existe, proximo_em = now().
--    Espera que continua no mesmo nó mantém desde, desde_evento e ate (o horário comercial pode trocar o ate).
--  * p_status 'concluida' | 'erro' | 'cancelada': encerra (motivo_fim, finalizado_em) e solta o lease.
--  * p_etapa_referencia preenchida atualiza etapa_referencia.
create or replace function public.automacao_avancar(
  p_execucao_id uuid,
  p_trava_token uuid,
  p_proximo_no text,
  p_proximo_em timestamptz default null,
  p_esperando jsonb default null,
  p_status public.automacao_execucao_status default 'ativa',
  p_motivo_fim text default null,
  p_etapa_referencia uuid default null,
  p_soltar_lease boolean default false,
  p_lease_segundos integer default 120,
  p_passo_no_id text default null,
  p_passo_no_tipo text default null,
  p_passo_status public.automacao_passo_status default null,
  p_passo_saida text default null,
  p_passo_detalhe text default null,
  p_passo_mensagem_id uuid default null,
  p_passo_id uuid default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_exec public.automacao_execucoes%rowtype;
  v_em timestamptz;
  v_soltar boolean;
  v_esperando jsonb;
  v_pedido jsonb;
  v_continua boolean;
  v_conta uuid;
  v_passo uuid;
begin
  -- "Esperar resposta" compara a ordem de chegada pelo id do evento mensagem_recebida. A trava do lead
  -- (a mesma de registrar_mensagem_recebida) garante que toda mensagem ou já está gravada (id <= marco)
  -- ou entra depois deste commit (id > marco).
  if p_status = 'esperando' and p_esperando ->> 'tipo' = 'resposta' then
    select x.conta_id into v_conta from public.automacao_execucoes x where x.id = p_execucao_id;
    if v_conta is not null then
      perform public.automacao_travar_lead_da_execucao(v_conta, p_execucao_id);
    end if;
  end if;

  v_exec := public.automacao_conferir_lease(p_execucao_id, p_trava_token);

  -- Passo do nó que terminou, na mesma transação do avanço (sem janela para rodar o nó de novo).
  if p_passo_status is not null then
    if p_passo_status = 'iniciado' then
      raise exception 'passo_invalido' using errcode = '22023';
    end if;
    if p_passo_id is not null then
      update public.automacao_passos
         set status = p_passo_status,
             saida = p_passo_saida,
             detalhe = left(p_passo_detalhe, 1000),
             mensagem_id = coalesce(p_passo_mensagem_id, mensagem_id),
             finalizado_em = now()
       where id = p_passo_id and execucao_id = v_exec.id and status = 'iniciado'
      returning id into v_passo;
      if v_passo is null then
        raise exception 'passo_inexistente' using errcode = 'P0002';
      end if;
    else
      if p_passo_no_id is null or p_passo_no_tipo is null then
        raise exception 'passo_invalido' using errcode = '22023';
      end if;
      insert into public.automacao_passos
        (conta_id, execucao_id, automacao_id, lead_id, no_id, no_tipo, status, saida, detalhe, mensagem_id, finalizado_em)
      values
        (v_exec.conta_id, v_exec.id, v_exec.automacao_id, v_exec.lead_id, p_passo_no_id, p_passo_no_tipo, p_passo_status,
         p_passo_saida, left(p_passo_detalhe, 1000), p_passo_mensagem_id, now());
    end if;
  end if;

  if p_status in ('concluida', 'erro', 'cancelada') then
    update public.automacao_execucoes
       set status = p_status,
           no_atual = coalesce(p_proximo_no, no_atual),
           proximo_em = null,
           esperando = null,
           motivo_fim = left(p_motivo_fim, 500),
           etapa_referencia = coalesce(p_etapa_referencia, etapa_referencia),
           finalizado_em = now(),
           trava_token = null,
           trava_ate = null,
           atualizado_em = now()
     where id = v_exec.id;
    return;
  end if;

  if p_status is null or p_proximo_no is null then
    raise exception 'avanco_invalido' using errcode = '22023';
  end if;
  if coalesce(p_lease_segundos, 0) <= 0 then
    raise exception 'lease_invalido' using errcode = '22023';
  end if;

  v_em := p_proximo_em;
  v_esperando := null;
  if p_status = 'esperando' then
    v_pedido := coalesce(p_esperando, '{}'::jsonb);
    if v_pedido ->> 'tipo' is null
       or (v_pedido ? 'duracao_ms' and (jsonb_typeof(v_pedido -> 'duracao_ms') <> 'number'
                                        or (v_pedido ->> 'duracao_ms')::numeric < 0)) then
      raise exception 'espera_invalida' using errcode = '22023';
    end if;
    -- Espera que continua (mesmo nó e tipo): mantém o que o banco gravou no início. Espera nova: o início
    -- e o fim saem do relógio do banco e, em "resposta", o marco é o último evento do lead já gravado.
    v_continua := v_exec.status = 'esperando'
      and v_exec.no_atual = p_proximo_no
      and v_exec.esperando ->> 'tipo' = v_pedido ->> 'tipo'
      and v_exec.esperando ? 'desde'
      and v_exec.esperando ? 'ate';
    if v_continua then
      v_esperando := v_exec.esperando || jsonb_strip_nulls(jsonb_build_object('ate', v_pedido -> 'ate'));
    else
      v_esperando := jsonb_build_object('tipo', v_pedido ->> 'tipo', 'desde', now());
      if v_pedido ? 'duracao_ms' then
        v_esperando := v_esperando || jsonb_build_object(
          'ate', now() + make_interval(secs => (v_pedido ->> 'duracao_ms')::numeric / 1000.0));
      elsif v_pedido ? 'ate' then
        v_esperando := v_esperando || jsonb_build_object('ate', (v_pedido ->> 'ate')::timestamptz);
      else
        raise exception 'espera_invalida' using errcode = '22023';
      end if;
      if v_esperando ->> 'tipo' = 'resposta' then
        v_esperando := v_esperando || jsonb_build_object('desde_evento', (
          select coalesce(max(e.id), 0) from public.automacao_eventos e where e.lead_id = v_exec.lead_id));
      end if;
    end if;
    v_em := coalesce(v_em, (v_esperando ->> 'ate')::timestamptz);
    -- Resposta que chegou depois do marco (enquanto o worker decidia): acorda já.
    if v_esperando ->> 'tipo' = 'resposta' and exists (
      select 1 from public.automacao_eventos e
       where e.lead_id = v_exec.lead_id
         and e.tipo = 'mensagem_recebida'
         and e.id > coalesce((v_esperando ->> 'desde_evento')::bigint, 0)
    ) then
      v_em := now();
    end if;
  end if;
  v_em := coalesce(v_em, now());
  v_soltar := coalesce(p_soltar_lease, false) or p_status <> 'ativa' or v_em > now();

  update public.automacao_execucoes
     set status = p_status,
         no_atual = p_proximo_no,
         proximo_em = v_em,
         esperando = v_esperando,
         etapa_referencia = coalesce(p_etapa_referencia, etapa_referencia),
         tentativas = 0,
         ultimo_erro = null,
         trava_token = case when v_soltar then null else trava_token end,
         -- Lease mantido: renovado a cada nó (uma volta longa não perde o lease no meio).
         trava_ate = case when v_soltar then null else now() + make_interval(secs => p_lease_segundos) end,
         atualizado_em = now()
   where id = v_exec.id;
end;
$$;

-- Devolve a execução à fila sem contar tentativa (worker parando antes de começá-la).
create or replace function public.automacao_devolver_lease(p_execucao_id uuid, p_trava_token uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_exec public.automacao_execucoes%rowtype;
begin
  v_exec := public.automacao_conferir_lease(p_execucao_id, p_trava_token);
  update public.automacao_execucoes
     set trava_token = null, trava_ate = null, atualizado_em = now()
   where id = v_exec.id;
end;
$$;

-- Erro inesperado (banco/rede): solta o lease com espera crescente (30 s, 1 min, 2 min, 4 min).
-- Na 5ª tentativa a execução termina em 'erro' (motivo 'falha_repetida'). Devolve o status resultante.
-- p_erro é um código curto (ex.: 'banco:40001', 'provedor:rede'); o detalhe fica só no log do worker,
-- porque ultimo_erro é visível ao atendente.
create or replace function public.automacao_soltar_lease(p_execucao_id uuid, p_trava_token uuid, p_erro text default null)
returns public.automacao_execucao_status
language plpgsql security definer set search_path = ''
as $$
declare
  v_exec public.automacao_execucoes%rowtype;
  v_tentativas integer;
begin
  v_exec := public.automacao_conferir_lease(p_execucao_id, p_trava_token);
  v_tentativas := v_exec.tentativas + 1;

  if v_tentativas >= 5 then
    update public.automacao_execucoes
       set status = 'erro', motivo_fim = 'falha_repetida', ultimo_erro = left(p_erro, 100),
           tentativas = v_tentativas, proximo_em = null, esperando = null, finalizado_em = now(),
           trava_token = null, trava_ate = null, atualizado_em = now()
     where id = v_exec.id;
    return 'erro';
  end if;

  update public.automacao_execucoes
     set tentativas = v_tentativas,
         ultimo_erro = left(p_erro, 100),
         proximo_em = now() + make_interval(secs => 30 * power(2, v_tentativas - 1)),
         trava_token = null,
         trava_ate = null,
         atualizado_em = now()
   where id = v_exec.id;
  return v_exec.status;
end;
$$;

-- Nó enviar_mensagem, parte 1 (atômica): confere o teto por lead, grava a mensagem 'automacao' pendente na
-- conversa de contexto e o passo 'iniciado' com o mensagem_id, antes de chamar o provedor. Confere o lease.
-- Devolve status 'iniciado' (com passo e mensagem) ou 'pulado' (teto de 24 h atingido; nada gravado).
-- Depois: automacao_marcar_envio, provedor, confirmar_envio/falhar_envio e automacao_avancar(p_passo_id => ...).
create or replace function public.automacao_iniciar_envio(
  p_conta_id uuid,
  p_execucao_id uuid,
  p_trava_token uuid,
  p_no_id text,
  p_tipo public.mensagem_tipo,
  p_texto text,
  p_midia_path text default null,
  p_midia_mime text default null,
  p_midia_nome text default null,
  p_teto_24h integer default 10
)
returns table (status text, passo_id uuid, mensagem_id uuid)
language plpgsql security definer set search_path = ''
as $$
declare
  v_exec public.automacao_execucoes%rowtype;
  v_msg uuid;
  v_passo uuid;
begin
  v_exec := public.automacao_travar_lead_da_execucao(p_conta_id, p_execucao_id);
  if v_exec.conversa_id is not null then
    perform 1 from public.conversas where id = v_exec.conversa_id for update;
  end if;
  v_exec := public.automacao_conferir_lease(p_execucao_id, p_trava_token);
  if v_exec.conversa_id is null then
    raise exception 'sem_conversa' using errcode = '55000';
  end if;

  -- Teto por lead conferido sob a trava do lead: dois fluxos do mesmo lead não passam juntos do teto.
  -- Nada é gravado; o worker fecha o nó como 'pulado'.
  if public.automacao_envios_24h(v_exec.lead_id) >= coalesce(p_teto_24h, 10) then
    return query select 'pulado'::text, null::uuid, null::uuid;
    return;
  end if;

  v_msg := public.registrar_mensagem_enviada(
    p_conta_id, v_exec.conversa_id, null, p_tipo, p_texto, p_midia_path, p_midia_mime, p_midia_nome, 'automacao');

  insert into public.automacao_passos
    (conta_id, execucao_id, automacao_id, lead_id, no_id, no_tipo, status, mensagem_id)
  values
    (v_exec.conta_id, v_exec.id, v_exec.automacao_id, v_exec.lead_id, p_no_id, 'enviar_mensagem', 'iniciado', v_msg)
  returning id into v_passo;

  return query select 'iniciado'::text, v_passo, v_msg;
end;
$$;

-- Nó enviar_mensagem, parte 2: marca no passo 'iniciado' que a mensagem vai ao provedor agora. Na retomada,
-- passo 'iniciado' sem esta marca = a mensagem nunca saiu (o worker caiu ou perdeu a resposta antes).
create or replace function public.automacao_marcar_envio(p_execucao_id uuid, p_trava_token uuid, p_passo_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_exec public.automacao_execucoes%rowtype;
begin
  v_exec := public.automacao_conferir_lease(p_execucao_id, p_trava_token);
  update public.automacao_passos
     set provedor_em = now()
   where id = p_passo_id and execucao_id = v_exec.id and status = 'iniciado';
  if not found then
    raise exception 'passo_inexistente' using errcode = 'P0002';
  end if;
end;
$$;

-- Nó mover_etapa (atômico): move o lead (motivo 'automacao') e atualiza etapa_referencia, para o
-- movimento da própria execução não disparar a saída "saiu da etapa do gatilho".
-- Grava o passo e avança para p_proximo_no (null = conclui) na mesma transação.
-- Devolve true se moveu, false se o lead já estava na etapa. Erros: etapa_invalida (22023), lease_perdido.
create or replace function public.automacao_mover_etapa(
  p_conta_id uuid,
  p_execucao_id uuid,
  p_trava_token uuid,
  p_no_id text,
  p_etapa_id uuid,
  p_proximo_no text default null,
  p_lease_segundos integer default 120
)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_exec public.automacao_execucoes%rowtype;
  v_moveu boolean;
begin
  v_exec := public.automacao_travar_lead_da_execucao(p_conta_id, p_execucao_id);
  v_exec := public.automacao_conferir_lease(p_execucao_id, p_trava_token);
  v_moveu := public.mover_lead(p_conta_id, v_exec.lead_id, p_etapa_id, 'automacao', null);
  perform public.automacao_avancar(
    p_execucao_id => p_execucao_id, p_trava_token => p_trava_token, p_proximo_no => p_proximo_no,
    p_status => case when p_proximo_no is null then 'concluida' else 'ativa' end::public.automacao_execucao_status,
    p_etapa_referencia => p_etapa_id, p_lease_segundos => p_lease_segundos,
    p_passo_no_id => p_no_id, p_passo_no_tipo => 'mover_etapa', p_passo_status => 'ok', p_passo_saida => 'padrao',
    p_passo_detalhe => case when v_moveu then null else 'ja_estava_na_etapa' end);
  return v_moveu;
end;
$$;

-- Nó rodizio: round-robin sequencial por nó sob trava do ponteiro.
-- Pula quem não é membro da conta e quem não tem acesso à conexão da conversa (admin sempre tem).
-- Resultado: ('ok', usuario, null) | ('pulado', null, 'conversa_com_responsavel') |
--            ('erro', null, 'sem_conversa' | 'lista_vazia' | 'nenhum_elegivel').
-- Grava o passo e avança para p_proximo_no (null = conclui) na mesma transação do ponteiro.
create or replace function public.automacao_rodizio(
  p_conta_id uuid,
  p_execucao_id uuid,
  p_trava_token uuid,
  p_no_id text,
  p_usuario_ids uuid[],
  p_so_sem_responsavel boolean default true,
  p_proximo_no text default null,
  p_lease_segundos integer default 120
)
returns table (status public.automacao_passo_status, usuario_id uuid, detalhe text)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_variable
declare
  v_exec public.automacao_execucoes%rowtype;
  v_conversa public.conversas%rowtype;
  v_ultimo uuid;
  v_n integer;
  v_ini integer;
  v_cand uuid;
  v_escolhido uuid;
  v_status public.automacao_passo_status;
  v_detalhe text;
begin
  v_exec := public.automacao_travar_lead_da_execucao(p_conta_id, p_execucao_id);
  if v_exec.conversa_id is not null then
    select * into v_conversa from public.conversas c where c.id = v_exec.conversa_id for update;
  end if;
  v_exec := public.automacao_conferir_lease(p_execucao_id, p_trava_token);
  v_n := coalesce(array_length(p_usuario_ids, 1), 0);

  if v_exec.conversa_id is null then
    v_status := 'erro'; v_detalhe := 'sem_conversa';
  elsif p_so_sem_responsavel and v_conversa.responsavel_id is not null then
    v_status := 'pulado'; v_detalhe := 'conversa_com_responsavel';
  elsif v_n = 0 then
    v_status := 'erro'; v_detalhe := 'lista_vazia';
  else
    insert into public.automacao_rodizio_ponteiros (automacao_id, no_id, conta_id)
    values (v_exec.automacao_id, p_no_id, v_exec.conta_id)
    on conflict do nothing;
    select rp.ultimo_usuario_id into v_ultimo
      from public.automacao_rodizio_ponteiros rp
     where rp.automacao_id = v_exec.automacao_id and rp.no_id = p_no_id
     for update;

    v_ini := coalesce(array_position(p_usuario_ids, v_ultimo), 0);
    for i in 1..v_n loop
      v_cand := p_usuario_ids[((v_ini + i - 1) % v_n) + 1];
      if exists (
        select 1 from public.membros m
         where m.conta_id = v_exec.conta_id
           and m.usuario_id = v_cand
           and (
             m.papel = 'admin'
             or exists (
               select 1 from public.usuario_conexoes uc
                where uc.usuario_id = v_cand and uc.conexao_id = v_conversa.conexao_id
             )
           )
      ) then
        v_escolhido := v_cand;
        exit;
      end if;
    end loop;

    if v_escolhido is null then
      v_status := 'erro'; v_detalhe := 'nenhum_elegivel';
    else
      update public.conversas c set responsavel_id = v_escolhido where c.id = v_conversa.id;
      update public.automacao_rodizio_ponteiros rp
         set ultimo_usuario_id = v_escolhido, atualizado_em = now()
       where rp.automacao_id = v_exec.automacao_id and rp.no_id = p_no_id;
      v_status := 'ok';
    end if;
  end if;

  -- Ponteiro, responsável, passo e avanço na mesma transação: uma queda não faz o rodízio andar duas vezes.
  perform public.automacao_avancar(
    p_execucao_id => p_execucao_id, p_trava_token => p_trava_token, p_proximo_no => p_proximo_no,
    p_status => case when p_proximo_no is null then 'concluida' else 'ativa' end::public.automacao_execucao_status,
    p_lease_segundos => p_lease_segundos,
    p_passo_no_id => p_no_id, p_passo_no_tipo => 'rodizio', p_passo_status => v_status, p_passo_saida => 'padrao',
    p_passo_detalhe => coalesce(v_detalhe, v_escolhido::text));
  return query select v_status, v_escolhido, v_detalhe;
end;
$$;

-- Nó definir_responsavel. Mesma regra de elegibilidade da transferência manual.
-- Resultado: ('ok', usuario, null) | ('pulado', null, 'conversa_com_responsavel') |
--            ('erro', null, 'sem_conversa' | 'membro_inexistente' | 'sem_acesso_conexao').
-- 'membro_inexistente' é referência quebrada: o worker marca precisa_revisao.
-- Grava o passo e avança para p_proximo_no (null = conclui) na mesma transação.
create or replace function public.automacao_definir_responsavel(
  p_conta_id uuid,
  p_execucao_id uuid,
  p_trava_token uuid,
  p_no_id text,
  p_usuario_id uuid,
  p_so_sem_responsavel boolean default false,
  p_proximo_no text default null,
  p_lease_segundos integer default 120
)
returns table (status public.automacao_passo_status, usuario_id uuid, detalhe text)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_variable
declare
  v_exec public.automacao_execucoes%rowtype;
  v_conversa public.conversas%rowtype;
  v_papel public.papel_membro;
  v_status public.automacao_passo_status;
  v_detalhe text;
  v_usuario uuid;
begin
  v_exec := public.automacao_travar_lead_da_execucao(p_conta_id, p_execucao_id);
  if v_exec.conversa_id is not null then
    select * into v_conversa from public.conversas c where c.id = v_exec.conversa_id for update;
  end if;
  v_exec := public.automacao_conferir_lease(p_execucao_id, p_trava_token);
  select m.papel into v_papel from public.membros m where m.conta_id = v_exec.conta_id and m.usuario_id = p_usuario_id;

  if v_exec.conversa_id is null then
    v_status := 'erro'; v_detalhe := 'sem_conversa';
  elsif p_so_sem_responsavel and v_conversa.responsavel_id is not null then
    v_status := 'pulado'; v_detalhe := 'conversa_com_responsavel';
  elsif v_papel is null then
    v_status := 'erro'; v_detalhe := 'membro_inexistente';
  elsif v_papel <> 'admin' and not exists (
    select 1 from public.usuario_conexoes uc where uc.usuario_id = p_usuario_id and uc.conexao_id = v_conversa.conexao_id
  ) then
    v_status := 'erro'; v_detalhe := 'sem_acesso_conexao';
  else
    update public.conversas c set responsavel_id = p_usuario_id where c.id = v_conversa.id;
    v_status := 'ok';
    v_usuario := p_usuario_id;
  end if;

  perform public.automacao_avancar(
    p_execucao_id => p_execucao_id, p_trava_token => p_trava_token, p_proximo_no => p_proximo_no,
    p_status => case when p_proximo_no is null then 'concluida' else 'ativa' end::public.automacao_execucao_status,
    p_lease_segundos => p_lease_segundos,
    p_passo_no_id => p_no_id, p_passo_no_tipo => 'definir_responsavel', p_passo_status => v_status,
    p_passo_saida => 'padrao', p_passo_detalhe => coalesce(v_detalhe, v_usuario::text));
  return query select v_status, v_usuario, v_detalhe;
end;
$$;

-- Nós aplicar_tag e remover_tag (atômicos, como mover_etapa): conferem o lease sob a trava do lead, mexem na
-- tag, gravam o passo e avançam. Devolvem true se aplicou/removeu, false se o lead já tinha/não tinha a tag.
-- Erro: tag_inexistente (22023), referência quebrada (nada é gravado; o worker fecha o nó com erro).
create or replace function public.automacao_aplicar_tag(
  p_conta_id uuid,
  p_execucao_id uuid,
  p_trava_token uuid,
  p_no_id text,
  p_tag_id uuid,
  p_proximo_no text default null,
  p_lease_segundos integer default 120
)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_exec public.automacao_execucoes%rowtype;
  v_aplicou boolean;
begin
  v_exec := public.automacao_travar_lead_da_execucao(p_conta_id, p_execucao_id);
  v_exec := public.automacao_conferir_lease(p_execucao_id, p_trava_token);
  if not exists (select 1 from public.tags t where t.id = p_tag_id and t.conta_id = p_conta_id) then
    raise exception 'tag_inexistente' using errcode = '22023';
  end if;
  insert into public.lead_tags (conta_id, lead_id, tag_id)
  values (p_conta_id, v_exec.lead_id, p_tag_id)
  on conflict (lead_id, tag_id) do nothing;
  v_aplicou := found;
  perform public.automacao_avancar(
    p_execucao_id => p_execucao_id, p_trava_token => p_trava_token, p_proximo_no => p_proximo_no,
    p_status => case when p_proximo_no is null then 'concluida' else 'ativa' end::public.automacao_execucao_status,
    p_lease_segundos => p_lease_segundos,
    p_passo_no_id => p_no_id, p_passo_no_tipo => 'aplicar_tag', p_passo_status => 'ok', p_passo_saida => 'padrao',
    p_passo_detalhe => case when v_aplicou then null else 'lead_ja_tinha_a_tag' end);
  return v_aplicou;
end;
$$;

create or replace function public.automacao_remover_tag(
  p_conta_id uuid,
  p_execucao_id uuid,
  p_trava_token uuid,
  p_no_id text,
  p_tag_id uuid,
  p_proximo_no text default null,
  p_lease_segundos integer default 120
)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_exec public.automacao_execucoes%rowtype;
  v_removeu boolean;
begin
  v_exec := public.automacao_travar_lead_da_execucao(p_conta_id, p_execucao_id);
  v_exec := public.automacao_conferir_lease(p_execucao_id, p_trava_token);
  if not exists (select 1 from public.tags t where t.id = p_tag_id and t.conta_id = p_conta_id) then
    raise exception 'tag_inexistente' using errcode = '22023';
  end if;
  delete from public.lead_tags
   where conta_id = p_conta_id and lead_id = v_exec.lead_id and tag_id = p_tag_id;
  v_removeu := found;
  perform public.automacao_avancar(
    p_execucao_id => p_execucao_id, p_trava_token => p_trava_token, p_proximo_no => p_proximo_no,
    p_status => case when p_proximo_no is null then 'concluida' else 'ativa' end::public.automacao_execucao_status,
    p_lease_segundos => p_lease_segundos,
    p_passo_no_id => p_no_id, p_passo_no_tipo => 'remover_tag', p_passo_status => 'ok', p_passo_saida => 'padrao',
    p_passo_detalhe => case when v_removeu then null else 'lead_nao_tinha_a_tag' end);
  return v_removeu;
end;
$$;

-- Ritmo por conexão. Null = pode enviar agora (e a vaga já fica reservada por p_intervalo_ms);
-- senão devolve o instante a partir do qual tentar de novo (o nó é reagendado sem registrar passo).
create or replace function public.automacao_reservar_envio(p_conexao_id uuid, p_intervalo_ms integer default 2000)
returns timestamptz
language plpgsql security definer set search_path = ''
as $$
declare
  v_proximo timestamptz;
  v_agora timestamptz := clock_timestamp();
begin
  insert into public.conexao_ritmo_envio (conexao_id, conta_id, proximo_envio_em)
  select c.id, c.conta_id, '-infinity'::timestamptz from public.conexoes c where c.id = p_conexao_id
  on conflict (conexao_id) do nothing;

  select r.proximo_envio_em into v_proximo from public.conexao_ritmo_envio r where r.conexao_id = p_conexao_id for update;
  if not found then
    raise exception 'conexao_inexistente' using errcode = 'P0002';
  end if;
  if v_proximo > v_agora then
    return v_proximo;
  end if;

  update public.conexao_ritmo_envio
     set proximo_envio_em = v_agora + make_interval(secs => greatest(coalesce(p_intervalo_ms, 0), 0) / 1000.0)
   where conexao_id = p_conexao_id;
  return null;
end;
$$;

-- Mensagens de automação enviadas ao lead nas últimas 24 h (teto: 10, somando fluxos).
create or replace function public.automacao_envios_24h(p_lead_id uuid)
returns integer
language sql stable security definer set search_path = ''
as $$
  select count(*)::integer
    from public.conversas c
    join public.mensagens m on m.conversa_id = c.id
   where c.lead_id = p_lead_id
     and m.origem = 'automacao'
     and m.criado_em > now() - interval '24 hours';
$$;

-- ---------------------------------------------------------------------------
-- Horário comercial (America/Sao_Paulo; conta sem faixas = sempre aberto)
-- ---------------------------------------------------------------------------
create or replace function public.horario_comercial_aberto(p_conta_id uuid, p_instante timestamptz default now())
returns boolean
language sql stable security definer set search_path = ''
as $$
  select not exists (select 1 from public.horarios_comerciais h where h.conta_id = p_conta_id)
      or exists (
        select 1
          from public.horarios_comerciais h,
               lateral (select p_instante at time zone 'America/Sao_Paulo' as l) t
         where h.conta_id = p_conta_id
           and h.dia_semana = extract(dow from t.l)::smallint
           and t.l::time >= h.inicio
           and (t.l::time < h.fim or h.fim = '24:00'::time)
      );
$$;

-- Próxima abertura: o próprio instante se já está aberto; senão o início da próxima faixa, até 14 dias
-- à frente (null se não houver).
create or replace function public.proxima_abertura(p_conta_id uuid, p_instante timestamptz default now())
returns timestamptz
language sql stable security definer set search_path = ''
as $$
  select case
    when public.horario_comercial_aberto(p_conta_id, p_instante) then p_instante
    else (
      select min((d.dia + h.inicio) at time zone 'America/Sao_Paulo')
        from generate_series(0, 14) as g(n)
        cross join lateral (select (p_instante at time zone 'America/Sao_Paulo')::date + g.n as dia) d
        join public.horarios_comerciais h
          on h.conta_id = p_conta_id and h.dia_semana = extract(dow from d.dia)::smallint
       where ((d.dia + h.inicio) at time zone 'America/Sao_Paulo') > p_instante
         and ((d.dia + h.inicio) at time zone 'America/Sao_Paulo') <= p_instante + interval '14 days'
    )
  end;
$$;

-- Substitui as faixas da conta. p_faixas: [{ "diaSemana": 0..6, "inicio": "HH:MM", "fim": "HH:MM" | "24:00" }].
-- Erros (22023): faixas_invalidas (formato, dia, inicio >= fim, mais de 100), faixas_sobrepostas.
create or replace function public.salvar_horario_comercial(p_conta_id uuid, p_faixas jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_faixa jsonb;
  v_dia integer;
  v_inicio text;
  v_fim text;
begin
  if not exists (select 1 from public.contas where id = p_conta_id) then
    raise exception 'conta_inexistente' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_faixas) is distinct from 'array' or jsonb_array_length(p_faixas) > 100 then
    raise exception 'faixas_invalidas' using errcode = '22023';
  end if;

  -- Serializa PUTs concorrentes da mesma conta.
  perform pg_advisory_xact_lock(hashtextextended('horario_comercial:' || p_conta_id::text, 0));

  delete from public.horarios_comerciais where conta_id = p_conta_id;

  for v_faixa in select * from jsonb_array_elements(p_faixas) loop
    if jsonb_typeof(v_faixa -> 'diaSemana') is distinct from 'number' then
      raise exception 'faixas_invalidas' using errcode = '22023';
    end if;
    v_inicio := v_faixa ->> 'inicio';
    v_fim := v_faixa ->> 'fim';
    if (v_faixa ->> 'diaSemana') !~ '^[0-6]$'
       or v_inicio is null or v_inicio !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
       or v_fim is null or v_fim !~ '^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$'
       or v_inicio::time >= v_fim::time and v_fim <> '24:00' then
      raise exception 'faixas_invalidas' using errcode = '22023';
    end if;
    v_dia := (v_faixa ->> 'diaSemana')::integer;
    insert into public.horarios_comerciais (conta_id, dia_semana, inicio, fim)
    values (p_conta_id, v_dia, v_inicio::time, v_fim::time);
  end loop;

  if exists (
    select 1
      from public.horarios_comerciais a
      join public.horarios_comerciais b
        on b.conta_id = a.conta_id and b.dia_semana = a.dia_semana and b.id <> a.id
     where a.conta_id = p_conta_id
       and a.inicio < b.fim and b.inicio < a.fim
  ) then
    raise exception 'faixas_sobrepostas' using errcode = '22023';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Ciclo de vida (chamado pela API)
-- ---------------------------------------------------------------------------

-- Disparo manual: grava o evento 'manual' (o consumidor cria a execução, respeitando reentrada e limite).
-- Quem pode ver o lead é conferido pela API. Devolve o id do evento.
-- Erros: automacao_inexistente/lead_inexistente (P0002), automacao_inativa (55000),
--        execucao_ativa (55000: o lead já tem execução ativa deste fluxo ou um disparo ainda não consumido),
--        gatilho_nao_manual/conversa_invalida (22023).
create or replace function public.disparar_automacao(
  p_conta_id uuid,
  p_automacao_id uuid,
  p_lead_id uuid,
  p_conversa_id uuid default null,
  p_usuario_id uuid default null
)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_auto public.automacoes%rowtype;
  v_gatilho public.automacao_gatilho_tipo;
  v_evento bigint;
begin
  select * into v_auto from public.automacoes
   where id = p_automacao_id and conta_id = p_conta_id and excluido_em is null;
  if not found then
    raise exception 'automacao_inexistente' using errcode = 'P0002';
  end if;
  if v_auto.status <> 'ativa' then
    raise exception 'automacao_inativa' using errcode = '55000';
  end if;
  select gatilho_tipo into v_gatilho from public.automacao_versoes where id = v_auto.versao_publicada_id;
  if v_gatilho is distinct from 'manual' then
    raise exception 'gatilho_nao_manual' using errcode = '22023';
  end if;
  if not exists (select 1 from public.leads where id = p_lead_id and conta_id = p_conta_id) then
    raise exception 'lead_inexistente' using errcode = 'P0002';
  end if;
  if p_conversa_id is not null and not exists (
    select 1 from public.conversas where id = p_conversa_id and lead_id = p_lead_id and conta_id = p_conta_id
  ) then
    raise exception 'conversa_invalida' using errcode = '22023';
  end if;
  -- Trava do lead: dois disparos simultâneos não passam juntos pela checagem abaixo.
  perform public.travar_lead(p_conta_id, (select l.telefone from public.leads l where l.id = p_lead_id));
  if exists (
    select 1 from public.automacao_execucoes x
     where x.automacao_id = p_automacao_id and x.lead_id = p_lead_id and x.status in ('ativa', 'esperando')
  ) or exists (
    select 1 from public.automacao_eventos e
     where e.lead_id = p_lead_id and e.processado_em is null and e.tipo = 'manual'
       and e.dados ->> 'automacao_id' = p_automacao_id::text
  ) then
    raise exception 'execucao_ativa' using errcode = '55000';
  end if;

  insert into public.automacao_eventos (conta_id, tipo, lead_id, dados)
  values (p_conta_id, 'manual', p_lead_id, jsonb_strip_nulls(jsonb_build_object(
    'automacao_id', p_automacao_id,
    'conversa_id', p_conversa_id,
    'usuario_id', p_usuario_id
  )))
  returning id into v_evento;
  return v_evento;
end;
$$;

-- Para uma execução (status 'cancelada', motivo p_motivo, ex.: "parada por Fulano").
-- Devolve false se ela já tinha terminado. Erro: execucao_inexistente (P0002).
create or replace function public.parar_execucao(p_conta_id uuid, p_execucao_id uuid, p_motivo text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_exec public.automacao_execucoes%rowtype;
begin
  select * into v_exec from public.automacao_execucoes
   where id = p_execucao_id and conta_id = p_conta_id
   for no key update;
  if not found then
    raise exception 'execucao_inexistente' using errcode = 'P0002';
  end if;
  if v_exec.status not in ('ativa', 'esperando') then
    return false;
  end if;
  update public.automacao_execucoes
     set status = 'cancelada', motivo_fim = left(coalesce(p_motivo, 'parada'), 500), finalizado_em = now(),
         proximo_em = null, esperando = null, trava_token = null, trava_ate = null, atualizado_em = now()
   where id = v_exec.id;
  return true;
end;
$$;

-- Publica: cria a versão N+1 (imutável), aponta versao_publicada_id, rascunho → ativa (pausada continua
-- pausada), zera precisa_revisao e alinha o rascunho com o que foi publicado. A validação do grafo
-- (DAG, alcance, configs, até 200 nós) é da API. Devolve o id da versão.
-- Erros: automacao_inexistente (P0002), grafo_invalido (22023).
create or replace function public.publicar_automacao(
  p_conta_id uuid,
  p_automacao_id uuid,
  p_grafo jsonb,
  p_gatilho_tipo public.automacao_gatilho_tipo,
  p_gatilho_config jsonb,
  p_reentrada public.automacao_reentrada,
  p_saida jsonb,
  p_usuario_id uuid
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_auto public.automacoes%rowtype;
  v_numero integer;
  v_versao uuid;
begin
  select * into v_auto from public.automacoes
   where id = p_automacao_id and conta_id = p_conta_id and excluido_em is null
   for no key update;
  if not found then
    raise exception 'automacao_inexistente' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_grafo -> 'nos') is distinct from 'array'
     or jsonb_typeof(p_grafo -> 'arestas') is distinct from 'array'
     or p_gatilho_tipo is null or p_reentrada is null
     or jsonb_typeof(coalesce(p_saida, '{}'::jsonb)) <> 'object'
     or jsonb_typeof(coalesce(p_gatilho_config, '{}'::jsonb)) <> 'object' then
    raise exception 'grafo_invalido' using errcode = '22023';
  end if;

  select coalesce(max(numero), 0) + 1 into v_numero from public.automacao_versoes where automacao_id = v_auto.id;

  insert into public.automacao_versoes
    (conta_id, automacao_id, numero, grafo, gatilho_tipo, gatilho_config, reentrada, saida, publicado_por)
  values
    (v_auto.conta_id, v_auto.id, v_numero, p_grafo, p_gatilho_tipo, coalesce(p_gatilho_config, '{}'::jsonb),
     p_reentrada, coalesce(p_saida, '{}'::jsonb), p_usuario_id)
  returning id into v_versao;

  update public.automacoes
     set versao_publicada_id = v_versao,
         status = case when status = 'rascunho' then 'ativa'::public.automacao_status else status end,
         precisa_revisao = false,
         atualizado_em = now()
   where id = v_auto.id;

  insert into public.automacao_rascunhos (automacao_id, conta_id, grafo, gatilho_tipo, reentrada, saida, atualizado_em)
  values (v_auto.id, v_auto.conta_id, p_grafo, p_gatilho_tipo, p_reentrada, coalesce(p_saida, '{}'::jsonb), now())
  on conflict (automacao_id) do update
    set grafo = excluded.grafo, gatilho_tipo = excluded.gatilho_tipo, reentrada = excluded.reentrada,
        saida = excluded.saida, atualizado_em = excluded.atualizado_em;

  return v_versao;
end;
$$;

-- Travas de pausar/ativar/excluir/publicar: o fluxo com for no key update (não conflita com a key share da FK
-- das execuções e passos que o consumidor e o worker gravam) e, antes do update em massa, as execuções na
-- ordem do consumidor (telefone do lead), com for no key update.

-- Pausar: o fluxo para de criar execuções e as em andamento ficam congeladas (fora do índice da fila).
-- Erros: automacao_inexistente (P0002), automacao_nao_publicada (55000 → 409). Devolve o fluxo.
create or replace function public.pausar_automacao(p_conta_id uuid, p_automacao_id uuid)
returns public.automacoes
language plpgsql security definer set search_path = ''
as $$
declare
  v_auto public.automacoes%rowtype;
begin
  select * into v_auto from public.automacoes
   where id = p_automacao_id and conta_id = p_conta_id and excluido_em is null
   for no key update;
  if not found then
    raise exception 'automacao_inexistente' using errcode = 'P0002';
  end if;
  if v_auto.status = 'rascunho' then
    raise exception 'automacao_nao_publicada' using errcode = '55000';
  end if;
  update public.automacoes set status = 'pausada', atualizado_em = now() where id = v_auto.id
  returning * into v_auto;
  -- Execuções travadas antes do update em massa, na ordem do consumidor (telefone do lead).
  perform 1
     from public.automacao_execucoes x
     join public.leads l on l.id = x.lead_id
    where x.automacao_id = v_auto.id and x.status in ('ativa', 'esperando')
    order by l.telefone, x.id
      for no key update of x;
  update public.automacao_execucoes
     set pausada = true, atualizado_em = now()
   where automacao_id = v_auto.id and status in ('ativa', 'esperando') and not pausada;
  return v_auto;
end;
$$;

-- Ativar: exige versão publicada; as execuções congeladas voltam para a fila.
-- Erros: automacao_inexistente (P0002), automacao_nao_publicada (55000 → 409). Devolve o fluxo.
create or replace function public.ativar_automacao(p_conta_id uuid, p_automacao_id uuid)
returns public.automacoes
language plpgsql security definer set search_path = ''
as $$
declare
  v_auto public.automacoes%rowtype;
begin
  select * into v_auto from public.automacoes
   where id = p_automacao_id and conta_id = p_conta_id and excluido_em is null
   for no key update;
  if not found then
    raise exception 'automacao_inexistente' using errcode = 'P0002';
  end if;
  if v_auto.versao_publicada_id is null then
    raise exception 'automacao_nao_publicada' using errcode = '55000';
  end if;
  update public.automacoes set status = 'ativa', atualizado_em = now() where id = v_auto.id
  returning * into v_auto;
  -- Execuções travadas antes do update em massa, na ordem do consumidor (telefone do lead).
  perform 1
     from public.automacao_execucoes x
     join public.leads l on l.id = x.lead_id
    where x.automacao_id = v_auto.id and x.status in ('ativa', 'esperando')
    order by l.telefone, x.id
      for no key update of x;
  update public.automacao_execucoes
     set pausada = false, atualizado_em = now()
   where automacao_id = v_auto.id and status in ('ativa', 'esperando') and pausada;
  return v_auto;
end;
$$;

-- Exclusão lógica: só com o fluxo pausado ou nunca publicado. Cancela as execuções ativas
-- (motivo 'automacao_excluida'). Erros: automacao_inexistente (P0002), automacao_ativa (55000 → 409).
create or replace function public.excluir_automacao(p_conta_id uuid, p_automacao_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_auto public.automacoes%rowtype;
begin
  select * into v_auto from public.automacoes
   where id = p_automacao_id and conta_id = p_conta_id and excluido_em is null
   for no key update;
  if not found then
    raise exception 'automacao_inexistente' using errcode = 'P0002';
  end if;
  if v_auto.status = 'ativa' then
    raise exception 'automacao_ativa' using errcode = '55000';
  end if;

  update public.automacoes set excluido_em = now(), atualizado_em = now() where id = v_auto.id;
  -- Execuções travadas antes do update em massa, na ordem do consumidor (telefone do lead).
  perform 1
     from public.automacao_execucoes x
     join public.leads l on l.id = x.lead_id
    where x.automacao_id = v_auto.id and x.status in ('ativa', 'esperando')
    order by l.telefone, x.id
      for no key update of x;
  update public.automacao_execucoes
     set status = 'cancelada', motivo_fim = 'automacao_excluida', finalizado_em = now(), pausada = false,
         proximo_em = null, esperando = null, trava_token = null, trava_ate = null, atualizado_em = now()
   where automacao_id = v_auto.id and status in ('ativa', 'esperando');
end;
$$;

-- Referência quebrada encontrada pelo worker (etapa, tag, membro ou conexão que não existe mais).
create or replace function public.marcar_precisa_revisao(p_conta_id uuid, p_automacao_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.automacoes
     set precisa_revisao = true, atualizado_em = now()
   where id = p_automacao_id and conta_id = p_conta_id and not precisa_revisao;
end;
$$;

-- Limpeza do worker: apaga eventos processados e gatilhos ignorados com mais de 30 dias.
-- Devolve quantas linhas apagou no total.
create or replace function public.automacoes_limpar_eventos()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_eventos integer;
  v_ignorados integer;
begin
  delete from public.automacao_eventos
   where processado_em is not null and processado_em < now() - interval '30 days';
  get diagnostics v_eventos = row_count;
  delete from public.automacao_gatilhos_ignorados
   where criado_em < now() - interval '30 days';
  get diagnostics v_ignorados = row_count;
  return v_eventos + v_ignorados;
end;
$$;

-- ---------------------------------------------------------------------------
-- Permissões (mesmo padrão da fundação)
-- ---------------------------------------------------------------------------
revoke all on
  public.automacoes, public.automacao_rascunhos, public.automacao_versoes, public.automacao_eventos,
  public.automacao_execucoes, public.automacao_passos, public.automacao_gatilhos_ignorados,
  public.automacao_rodizio_ponteiros, public.conexao_ritmo_envio, public.horarios_comerciais
from anon, authenticated;
revoke all on sequence public.automacao_eventos_id_seq, public.automacao_gatilhos_ignorados_id_seq
from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

grant select on
  public.automacoes, public.automacao_rascunhos, public.automacao_versoes,
  public.automacao_passos, public.automacao_gatilhos_ignorados, public.horarios_comerciais
to authenticated;
-- Execuções: por coluna, sem o lease (trava_token, trava_ate). O front lista as colunas (select * falha com 42501).
grant select (
  id, conta_id, automacao_id, versao_id, lead_id, conversa_id, conexao_id, evento_id, disparado_por, status,
  no_atual, proximo_em, esperando, etapa_referencia, tentativas, ultimo_erro, pausada, motivo_fim, iniciado_em,
  finalizado_em, atualizado_em
) on public.automacao_execucoes to authenticated;

grant execute on function
  public.minha_conta(), public.sou_admin(), public.pode_ver_conversa(uuid), public.pode_ver_lead(uuid)
to authenticated;

grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;
grant usage, select, update on all sequences in schema public to service_role;

-- ---------------------------------------------------------------------------
-- RLS (somente leitura)
-- ---------------------------------------------------------------------------
alter table public.automacoes enable row level security;
alter table public.automacao_rascunhos enable row level security;
alter table public.automacao_versoes enable row level security;
alter table public.automacao_eventos enable row level security;
alter table public.automacao_execucoes enable row level security;
alter table public.automacao_passos enable row level security;
alter table public.automacao_gatilhos_ignorados enable row level security;
alter table public.automacao_rodizio_ponteiros enable row level security;
alter table public.conexao_ritmo_envio enable row level security;
alter table public.horarios_comerciais enable row level security;

-- Admin vê tudo da conta; atendente vê só os fluxos ativos e não excluídos.
create policy automacoes_select on public.automacoes for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and ((select public.sou_admin()) or (status = 'ativa' and excluido_em is null))
  );
create policy automacao_rascunhos_select on public.automacao_rascunhos for select to authenticated
  using (conta_id = (select public.minha_conta()) and (select public.sou_admin()));
create policy automacao_versoes_select on public.automacao_versoes for select to authenticated
  using (conta_id = (select public.minha_conta()) and (select public.sou_admin()));
create policy automacao_gatilhos_ignorados_select on public.automacao_gatilhos_ignorados for select to authenticated
  using (conta_id = (select public.minha_conta()) and (select public.sou_admin()));
-- Mesma regra de pode_ver_lead, inline (conversas já passa pela RLS), como em lead_tags.
create policy automacao_execucoes_select on public.automacao_execucoes for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and ((select public.sou_admin()) or lead_id in (select c.lead_id from public.conversas c))
  );
create policy automacao_passos_select on public.automacao_passos for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and ((select public.sou_admin()) or lead_id in (select c.lead_id from public.conversas c))
  );
create policy horarios_comerciais_select on public.horarios_comerciais for select to authenticated
  using (conta_id = (select public.minha_conta()));
-- automacao_eventos, automacao_rodizio_ponteiros e conexao_ritmo_envio: RLS ligada e nenhuma policy.

-- ---------------------------------------------------------------------------
-- Storage: mídias dos fluxos em midias/{conta}/automacoes/{arquivo}. Só o admin lê (pré-visualização
-- no editor). A mensagem enviada aponta para uma cópia em {conta}/{conversa}/, que segue a policy
-- midias_select da fundação; por isso o atendente não precisa ler a pasta automacoes.
-- ---------------------------------------------------------------------------
create policy midias_automacoes_select on storage.objects for select to authenticated
  using (
    bucket_id = 'midias'
    and (storage.foldername(name))[1] = (select public.minha_conta())::text
    and (storage.foldername(name))[2] = 'automacoes'
    and (select public.sou_admin())
  );

-- ---------------------------------------------------------------------------
-- Realtime
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.automacao_execucoes;

commit;
