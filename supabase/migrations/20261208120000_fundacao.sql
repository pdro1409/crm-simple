-- Fundação do CRM: contas, membros, funis, conexões, leads, conversas, mensagens, tags.
-- Regra de acesso: authenticated só lê (select com RLS). Escritas passam pela API (service role).

-- ---------------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------------
create type public.papel_membro as enum ('admin', 'atendente');
create type public.etapa_tipo as enum ('normal', 'ganho', 'perdido');
create type public.conexao_status as enum ('conectado', 'aguardando_qr', 'desconectado');
create type public.mensagem_direcao as enum ('entrada', 'saida');
create type public.mensagem_origem as enum ('lead', 'crm', 'celular');
create type public.mensagem_tipo as enum ('texto', 'imagem', 'audio', 'video', 'documento', 'nao_suportada');
create type public.mensagem_status as enum ('recebida', 'pendente', 'enviada', 'entregue', 'lida', 'falhou');
create type public.movimento_motivo as enum ('entrada', 'reentrada_automatica', 'manual');

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------
create table public.contas (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(trim(nome)) between 1 and 120),
  criado_em timestamptz not null default now()
);

create table public.membros (
  conta_id uuid not null references public.contas (id) on delete cascade,
  usuario_id uuid not null references auth.users (id) on delete cascade,
  papel public.papel_membro not null default 'atendente',
  nome text not null check (length(trim(nome)) between 1 and 120),
  email text not null,
  criado_em timestamptz not null default now(),
  primary key (conta_id, usuario_id),
  -- v1: um usuário pertence a uma única conta
  constraint membros_usuario_unico unique (usuario_id)
);

create table public.funis (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.contas (id) on delete cascade,
  nome text not null check (length(trim(nome)) between 1 and 80),
  criado_em timestamptz not null default now(),
  unique (id, conta_id)
);
create index funis_conta_idx on public.funis (conta_id);

create table public.etapas (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.contas (id) on delete cascade,
  funil_id uuid not null,
  nome text not null check (length(trim(nome)) between 1 and 60),
  posicao integer not null,
  tipo public.etapa_tipo not null default 'normal',
  criado_em timestamptz not null default now(),
  foreign key (funil_id, conta_id) references public.funis (id, conta_id) on delete cascade,
  unique (id, funil_id),
  unique (funil_id, posicao) deferrable initially deferred
);
create index etapas_funil_idx on public.etapas (funil_id, posicao);

create table public.conexoes (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.contas (id) on delete cascade,
  nome text not null check (length(trim(nome)) between 1 and 80),
  evolution_url text not null,
  instancia text not null,
  token_final4 text not null default '',
  funil_entrada_id uuid not null,
  status public.conexao_status not null default 'desconectado',
  numero text,
  status_atualizado_em timestamptz,
  criado_em timestamptz not null default now(),
  foreign key (funil_entrada_id, conta_id) references public.funis (id, conta_id) on delete restrict,
  unique (id, conta_id)
);
create index conexoes_conta_idx on public.conexoes (conta_id);
-- Uma instância só pode estar ligada a uma conexão (o webhook é um só por instância).
create unique index conexoes_instancia_unica on public.conexoes (lower(evolution_url), instancia);

-- Segredos: sem policy para authenticated; só a service role lê.
create table public.conexao_segredos (
  conexao_id uuid primary key,
  conta_id uuid not null,
  token_cifrado text not null,
  webhook_token_hash text not null,
  foreign key (conexao_id, conta_id) references public.conexoes (id, conta_id) on delete cascade
);

create table public.usuario_conexoes (
  conta_id uuid not null,
  usuario_id uuid not null,
  conexao_id uuid not null,
  primary key (usuario_id, conexao_id),
  foreign key (conta_id, usuario_id) references public.membros (conta_id, usuario_id) on delete cascade,
  foreign key (conexao_id, conta_id) references public.conexoes (id, conta_id) on delete cascade
);
create index usuario_conexoes_conexao_idx on public.usuario_conexoes (conexao_id);

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.contas (id) on delete cascade,
  telefone text not null check (telefone ~ '^[0-9]{8,15}$'),
  nome text,
  funil_id uuid not null,
  etapa_id uuid not null,
  -- Só o horário. A prévia fica em conversas, que respeitam a visibilidade do atendente.
  ultima_mensagem_em timestamptz,
  criado_em timestamptz not null default now(),
  unique (conta_id, telefone),
  unique (id, conta_id),
  foreign key (funil_id, conta_id) references public.funis (id, conta_id),
  foreign key (etapa_id, funil_id) references public.etapas (id, funil_id)
);
create index leads_etapa_idx on public.leads (etapa_id, ultima_mensagem_em desc nulls last);
create index leads_funil_idx on public.leads (funil_id);

create table public.conversas (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.contas (id) on delete cascade,
  lead_id uuid not null,
  conexao_id uuid not null,
  responsavel_id uuid,
  nao_lidas integer not null default 0 check (nao_lidas >= 0),
  ultima_mensagem_em timestamptz,
  ultima_mensagem_previa text,
  criado_em timestamptz not null default now(),
  unique (lead_id, conexao_id),
  unique (id, conta_id),
  foreign key (lead_id, conta_id) references public.leads (id, conta_id) on delete cascade,
  foreign key (conexao_id, conta_id) references public.conexoes (id, conta_id) on delete restrict,
  foreign key (conta_id, responsavel_id) references public.membros (conta_id, usuario_id) on delete set null (responsavel_id)
);
create index conversas_conta_ultima_idx on public.conversas (conta_id, ultima_mensagem_em desc nulls last);
create index conversas_responsavel_idx on public.conversas (responsavel_id);
create index conversas_conexao_idx on public.conversas (conexao_id);

create table public.mensagens (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null,
  conversa_id uuid not null,
  direcao public.mensagem_direcao not null,
  origem public.mensagem_origem not null,
  tipo public.mensagem_tipo not null,
  texto text,
  midia_path text,
  midia_mime text,
  midia_nome text,
  status public.mensagem_status not null,
  externo_id text,
  enviado_por uuid references auth.users (id) on delete set null,
  erro text,
  -- última tentativa de envio (o reenvio de pendente só vale 2 min depois dela)
  tentado_em timestamptz not null default now(),
  criado_em timestamptz not null default now(),
  foreign key (conversa_id, conta_id) references public.conversas (id, conta_id) on delete cascade,
  unique (conversa_id, externo_id)
);
create index mensagens_conversa_idx on public.mensagens (conversa_id, criado_em desc);
create index mensagens_externo_idx on public.mensagens (conta_id, externo_id);
create index mensagens_enviado_por_idx on public.mensagens (enviado_por) where enviado_por is not null;

create table public.lead_movimentos (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null,
  lead_id uuid not null,
  de_etapa_id uuid references public.etapas (id) on delete set null,
  para_etapa_id uuid references public.etapas (id) on delete set null,
  de_etapa_nome text,
  para_etapa_nome text not null,
  motivo public.movimento_motivo not null,
  usuario_id uuid references auth.users (id) on delete set null,
  criado_em timestamptz not null default now(),
  foreign key (lead_id, conta_id) references public.leads (id, conta_id) on delete cascade
);
create index lead_movimentos_lead_idx on public.lead_movimentos (lead_id, criado_em desc);
create index lead_movimentos_de_etapa_idx on public.lead_movimentos (de_etapa_id) where de_etapa_id is not null;
create index lead_movimentos_para_etapa_idx on public.lead_movimentos (para_etapa_id) where para_etapa_id is not null;
create index lead_movimentos_usuario_idx on public.lead_movimentos (usuario_id) where usuario_id is not null;

create table public.tags (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.contas (id) on delete cascade,
  nome text not null check (length(trim(nome)) between 1 and 40),
  cor text not null check (cor in ('cinza', 'vermelho', 'laranja', 'amarelo', 'verde', 'azul', 'roxo', 'rosa')),
  criado_em timestamptz not null default now(),
  unique (id, conta_id)
);
create unique index tags_nome_unico on public.tags (conta_id, lower(trim(nome)));

create table public.lead_tags (
  conta_id uuid not null,
  lead_id uuid not null,
  tag_id uuid not null,
  criado_em timestamptz not null default now(),
  primary key (lead_id, tag_id),
  foreign key (lead_id, conta_id) references public.leads (id, conta_id) on delete cascade,
  foreign key (tag_id, conta_id) references public.tags (id, conta_id) on delete cascade
);
create index lead_tags_tag_idx on public.lead_tags (tag_id);

-- ---------------------------------------------------------------------------
-- Helpers de acesso (security definer, usados pela RLS)
-- ---------------------------------------------------------------------------
create or replace function public.minha_conta()
returns uuid
language sql stable security definer set search_path = ''
as $$
  select m.conta_id from public.membros m where m.usuario_id = (select auth.uid());
$$;

create or replace function public.sou_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.membros m
    where m.usuario_id = (select auth.uid()) and m.papel = 'admin'
  );
$$;

create or replace function public.pode_ver_conversa(p_conversa_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.conversas c
    join public.membros m on m.conta_id = c.conta_id and m.usuario_id = (select auth.uid())
    where c.id = p_conversa_id
      and (
        m.papel = 'admin'
        or c.responsavel_id = m.usuario_id
        or (
          c.responsavel_id is null
          and exists (
            select 1 from public.usuario_conexoes uc
            where uc.usuario_id = m.usuario_id and uc.conexao_id = c.conexao_id
          )
        )
      )
  );
$$;

create or replace function public.pode_ver_lead(p_lead_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.leads l
    join public.membros m on m.conta_id = l.conta_id and m.usuario_id = (select auth.uid())
    where l.id = p_lead_id
      and (
        m.papel = 'admin'
        or exists (
          select 1 from public.conversas c
          where c.lead_id = l.id
            and (
              c.responsavel_id = m.usuario_id
              or (
                c.responsavel_id is null
                and exists (
                  select 1 from public.usuario_conexoes uc
                  where uc.usuario_id = m.usuario_id and uc.conexao_id = c.conexao_id
                )
              )
            )
        )
      )
  );
$$;

-- ---------------------------------------------------------------------------
-- Regras de negócio (chamadas só pela API com service role)
-- ---------------------------------------------------------------------------

-- Cria conta + admin + funil padrão.
create or replace function public.criar_conta(p_usuario_id uuid, p_email text, p_nome_conta text, p_nome text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_conta uuid;
begin
  insert into public.contas (nome) values (trim(p_nome_conta)) returning id into v_conta;
  insert into public.membros (conta_id, usuario_id, papel, nome, email)
    values (v_conta, p_usuario_id, 'admin', trim(p_nome), p_email);
  perform public.criar_funil(v_conta, 'Atendimento');
  return v_conta;
end;
$$;

-- Cria funil com as etapas padrão.
create or replace function public.criar_funil(p_conta_id uuid, p_nome text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_funil uuid;
begin
  insert into public.funis (conta_id, nome) values (p_conta_id, trim(p_nome)) returning id into v_funil;
  insert into public.etapas (conta_id, funil_id, nome, posicao, tipo) values
    (p_conta_id, v_funil, 'Novo', 1, 'normal'),
    (p_conta_id, v_funil, 'Em atendimento', 2, 'normal'),
    (p_conta_id, v_funil, 'Ganho', 3, 'ganho'),
    (p_conta_id, v_funil, 'Perdido', 4, 'perdido');
  return v_funil;
end;
$$;

-- Etapa de entrada de um funil = menor posição.
create or replace function public.etapa_entrada(p_funil_id uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select e.id from public.etapas e where e.funil_id = p_funil_id order by e.posicao asc limit 1;
$$;

-- Move lead para uma etapa e registra o movimento. Não faz nada se já está lá.
create or replace function public.mover_lead(
  p_conta_id uuid,
  p_lead_id uuid,
  p_etapa_id uuid,
  p_motivo public.movimento_motivo,
  p_usuario_id uuid default null
)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_lead public.leads%rowtype;
  v_destino public.etapas%rowtype;
  v_origem_nome text;
begin
  select * into v_lead from public.leads where id = p_lead_id and conta_id = p_conta_id for update;
  if not found then
    raise exception 'lead_inexistente' using errcode = 'P0002';
  end if;

  select * into v_destino from public.etapas where id = p_etapa_id;
  if not found or v_destino.conta_id <> v_lead.conta_id then
    raise exception 'etapa_invalida' using errcode = '22023';
  end if;

  if v_lead.etapa_id = v_destino.id then
    return false;
  end if;

  select nome into v_origem_nome from public.etapas where id = v_lead.etapa_id;

  update public.leads
     set etapa_id = v_destino.id, funil_id = v_destino.funil_id
   where id = p_lead_id;

  insert into public.lead_movimentos
    (conta_id, lead_id, de_etapa_id, para_etapa_id, de_etapa_nome, para_etapa_nome, motivo, usuario_id)
  values
    (v_lead.conta_id, v_lead.id, v_lead.etapa_id, v_destino.id, v_origem_nome, v_destino.nome, p_motivo, p_usuario_id);

  return true;
end;
$$;

-- Prévia curta de uma mensagem para listas.
create or replace function public.previa_mensagem(p_tipo public.mensagem_tipo, p_texto text)
returns text
language sql immutable set search_path = ''
as $$
  select case p_tipo
    when 'texto' then left(coalesce(p_texto, ''), 140)
    when 'imagem' then coalesce('📷 ' || nullif(left(p_texto, 120), ''), '📷 Imagem')
    when 'audio' then '🎤 Áudio'
    when 'video' then coalesce('🎬 ' || nullif(left(p_texto, 120), ''), '🎬 Vídeo')
    when 'documento' then coalesce('📄 ' || nullif(left(p_texto, 120), ''), '📄 Documento')
    else coalesce(nullif(left(p_texto, 140), ''), 'Mensagem não suportada')
  end;
$$;

-- Trava (até o fim da transação) as escritas de um telefone na conta.
-- Toda função que escreve em lead/conversa/mensagem pega esta trava primeiro.
create or replace function public.travar_lead(p_conta_id uuid, p_telefone text)
returns void
language sql volatile security definer set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended(p_conta_id::text || ':' || p_telefone, 0));
$$;

-- REGRA CENTRAL. Registra mensagem vinda do webhook.
--  * p_from_me = false (lead escreveu):
--      - lead novo → criado na etapa de entrada do funil da conexão (motivo 'entrada');
--      - lead em etapa ganho/perdido → volta para a etapa de entrada da conexão ('reentrada_automatica');
--      - lead em etapa normal → fica onde está.
--  * p_from_me = true (enviada pelo celular): grava na conversa; não cria lead nem move.
--  Idempotente por (conversa, externo_id): repetição do webhook não duplica nem move de novo.
-- Retorna a mensagem (ou null quando descartada) e o que aconteceu.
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

  -- Eco de envio do CRM cuja confirmação se perdeu (timeout do provedor): casa com a mensagem
  -- pendente/falha sem externo_id, do mesmo tipo e texto, dos últimos 10 minutos.
  if p_from_me and p_externo_id is not null then
    update public.mensagens m
       set externo_id = p_externo_id, status = 'enviada', erro = null
     where m.id = (
       select m2.id from public.mensagens m2
        where m2.conversa_id = v_conversa
          and m2.origem = 'crm'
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

-- Registra mensagem enviada pelo CRM (status pendente) e atualiza prévias.
-- Atribui o responsável se a conversa não tem um.
-- Trava na mesma ordem de registrar_mensagem_recebida (advisory → lead → conversa) para não haver deadlock.
create or replace function public.registrar_mensagem_enviada(
  p_conta_id uuid,
  p_conversa_id uuid,
  p_usuario_id uuid,
  p_tipo public.mensagem_tipo,
  p_texto text,
  p_midia_path text default null,
  p_midia_mime text default null,
  p_midia_nome text default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_conversa public.conversas%rowtype;
  v_telefone text;
  v_msg uuid;
  v_previa text;
begin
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
    (v_conversa.conta_id, v_conversa.id, 'saida', 'crm', p_tipo, p_texto, p_midia_path, p_midia_mime, p_midia_nome, 'pendente', p_usuario_id)
  returning id into v_msg;

  v_previa := public.previa_mensagem(p_tipo, p_texto);

  update public.conversas
     set ultima_mensagem_em = now(),
         ultima_mensagem_previa = v_previa,
         nao_lidas = 0,
         responsavel_id = coalesce(responsavel_id, p_usuario_id)
   where id = v_conversa.id;

  update public.leads
     set ultima_mensagem_em = now()
   where id = v_conversa.lead_id;

  return v_msg;
end;
$$;

-- Confirma envio aceito pelo provedor: grava externo_id e status 'enviada'.
-- Se o eco fromMe do webhook chegou antes e criou uma cópia 'celular' com o mesmo externo_id,
-- a cópia é removida (a mensagem do CRM é a verdadeira).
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
  if v_msg.origem <> 'crm' then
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

-- Marca envio como falho.
create or replace function public.falhar_envio(p_conta_id uuid, p_mensagem_id uuid, p_erro text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.mensagens
     set status = 'falhou', erro = left(p_erro, 500)
   where id = p_mensagem_id and conta_id = p_conta_id and origem = 'crm' and status in ('pendente', 'falhou');
  if not found then
    raise exception 'mensagem_inexistente' using errcode = 'P0002';
  end if;
end;
$$;

-- Anexa a mídia a uma mensagem depois do upload. O caminho precisa começar com {conta}/{conversa}/.
create or replace function public.definir_midia(
  p_conta_id uuid, p_mensagem_id uuid, p_path text, p_mime text, p_nome text default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_msg public.mensagens%rowtype;
begin
  select * into v_msg from public.mensagens where id = p_mensagem_id and conta_id = p_conta_id for update;
  if not found then
    raise exception 'mensagem_inexistente' using errcode = 'P0002';
  end if;
  if p_path not like (v_msg.conta_id::text || '/' || v_msg.conversa_id::text || '/%') then
    raise exception 'caminho_invalido' using errcode = '22023';
  end if;
  update public.mensagens set midia_path = p_path, midia_mime = p_mime, midia_nome = p_nome where id = v_msg.id;
end;
$$;

-- Atualiza status vindo do webhook sem regredir (ex.: 'lida' não volta para 'entregue').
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
       (p_status = 'falhou' and m.origem = 'crm' and m.status in ('pendente', 'enviada'))
       or
       case m.status when 'pendente' then 0 when 'falhou' then 0 when 'enviada' then 1 when 'entregue' then 2 when 'lida' then 3 else 0 end
       <
       case p_status when 'enviada' then 1 when 'entregue' then 2 when 'lida' then 3 else 0 end
     );
  get diagnostics v_qtd = row_count;
  return v_qtd;
end;
$$;

-- Exclui etapa movendo seus leads para outra etapa do mesmo funil e renumera posições.
create or replace function public.excluir_etapa(p_conta_id uuid, p_etapa_id uuid, p_mover_para uuid, p_usuario_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_etapa public.etapas%rowtype;
  v_destino public.etapas%rowtype;
  v_lead uuid;
  v_restantes integer;
begin
  select * into v_etapa from public.etapas where id = p_etapa_id and conta_id = p_conta_id for update;
  if not found then
    raise exception 'etapa_inexistente' using errcode = 'P0002';
  end if;

  select count(*) into v_restantes from public.etapas where funil_id = v_etapa.funil_id and id <> v_etapa.id;
  if v_restantes = 0 then
    raise exception 'funil_sem_etapas' using errcode = '23514';
  end if;

  if exists (select 1 from public.leads where etapa_id = v_etapa.id) then
    if p_mover_para is null then
      raise exception 'etapa_com_leads' using errcode = '23503';
    end if;
    select * into v_destino from public.etapas where id = p_mover_para;
    if not found or v_destino.funil_id <> v_etapa.funil_id or v_destino.id = v_etapa.id then
      raise exception 'etapa_invalida' using errcode = '22023';
    end if;
    for v_lead in select id from public.leads where etapa_id = v_etapa.id loop
      perform public.mover_lead(p_conta_id, v_lead, v_destino.id, 'manual', p_usuario_id);
    end loop;
  end if;

  delete from public.etapas where id = v_etapa.id;

  update public.etapas e
     set posicao = r.nova
    from (select id, row_number() over (order by posicao) as nova from public.etapas where funil_id = v_etapa.funil_id) r
   where e.id = r.id and e.posicao <> r.nova;

  perform public.validar_funil(v_etapa.funil_id);
end;
$$;

-- Reordena etapas: p_ids precisa conter exatamente as etapas do funil.
create or replace function public.reordenar_etapas(p_conta_id uuid, p_funil_id uuid, p_ids uuid[])
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.funis where id = p_funil_id and conta_id = p_conta_id) then
    raise exception 'funil_inexistente' using errcode = 'P0002';
  end if;
  if (select count(*) from public.etapas where funil_id = p_funil_id) <> coalesce(array_length(p_ids, 1), 0)
     or exists (select 1 from public.etapas where funil_id = p_funil_id and not (id = any (p_ids)))
     or (select count(distinct x) from unnest(p_ids) x) <> array_length(p_ids, 1) then
    raise exception 'ordem_invalida' using errcode = '22023';
  end if;

  update public.etapas e
     set posicao = o.ordem
    from unnest(p_ids) with ordinality as o(id, ordem)
   where e.id = o.id and e.funil_id = p_funil_id;

  perform public.validar_funil(p_funil_id);
end;
$$;

-- Funil válido: a primeira etapa (entrada) é 'normal'.
create or replace function public.validar_funil(p_funil_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if (select e.tipo from public.etapas e where e.funil_id = p_funil_id order by e.posicao limit 1) <> 'normal' then
    raise exception 'entrada_precisa_ser_normal' using errcode = '23514';
  end if;
end;
$$;

-- Garante a regra em qualquer escrita em etapas (inclusive update direto de tipo pela API).
create or replace function public.etapas_validar_funil()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.validar_funil(coalesce(new.funil_id, old.funil_id));
  return null;
end;
$$;

create constraint trigger etapas_validar_funil
  after insert or update or delete on public.etapas
  deferrable initially deferred
  for each row execute function public.etapas_validar_funil();

-- ---------------------------------------------------------------------------
-- Permissões
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;
grant usage on schema public to authenticated;

grant select on
  public.contas, public.membros, public.funis, public.etapas, public.conexoes,
  public.usuario_conexoes, public.leads, public.conversas, public.mensagens,
  public.lead_movimentos, public.tags, public.lead_tags
to authenticated;

grant execute on function
  public.minha_conta(), public.sou_admin(), public.pode_ver_conversa(uuid), public.pode_ver_lead(uuid)
to authenticated;

grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;

alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;

-- ---------------------------------------------------------------------------
-- RLS (somente leitura)
-- ---------------------------------------------------------------------------
alter table public.contas enable row level security;
alter table public.membros enable row level security;
alter table public.funis enable row level security;
alter table public.etapas enable row level security;
alter table public.conexoes enable row level security;
alter table public.conexao_segredos enable row level security;
alter table public.usuario_conexoes enable row level security;
alter table public.leads enable row level security;
alter table public.conversas enable row level security;
alter table public.mensagens enable row level security;
alter table public.lead_movimentos enable row level security;
alter table public.tags enable row level security;
alter table public.lead_tags enable row level security;

create policy contas_select on public.contas for select to authenticated
  using (id = (select public.minha_conta()));
create policy membros_select on public.membros for select to authenticated
  using (conta_id = (select public.minha_conta()));
create policy funis_select on public.funis for select to authenticated
  using (conta_id = (select public.minha_conta()));
create policy etapas_select on public.etapas for select to authenticated
  using (conta_id = (select public.minha_conta()));
create policy conexoes_select on public.conexoes for select to authenticated
  using (conta_id = (select public.minha_conta()));
create policy usuario_conexoes_select on public.usuario_conexoes for select to authenticated
  using (conta_id = (select public.minha_conta()));
create policy tags_select on public.tags for select to authenticated
  using (conta_id = (select public.minha_conta()));
-- conexao_segredos: RLS ligada e nenhuma policy → invisível para authenticated.

-- Mesma regra de pode_ver_conversa/pode_ver_lead, escrita inline para o planner virar junção.
-- mensagens/leads/movimentos/tags consultam conversas, que já passam pela RLS acima.
create policy conversas_select on public.conversas for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and (
      (select public.sou_admin())
      or responsavel_id = (select auth.uid())
      or (
        responsavel_id is null
        and conexao_id in (select uc.conexao_id from public.usuario_conexoes uc where uc.usuario_id = (select auth.uid()))
      )
    )
  );
create policy mensagens_select on public.mensagens for select to authenticated
  using (conta_id = (select public.minha_conta()) and conversa_id in (select c.id from public.conversas c));
create policy leads_select on public.leads for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and ((select public.sou_admin()) or id in (select c.lead_id from public.conversas c))
  );
create policy lead_movimentos_select on public.lead_movimentos for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and ((select public.sou_admin()) or lead_id in (select c.lead_id from public.conversas c))
  );
create policy lead_tags_select on public.lead_tags for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and ((select public.sou_admin()) or lead_id in (select c.lead_id from public.conversas c))
  );

-- ---------------------------------------------------------------------------
-- Realtime
-- Limitação conhecida: eventos DELETE não passam pela RLS e chegam só com a chave primária
-- a qualquer assinante. Não usar replica identity full nessas tabelas; o front ignora ids que não conhece.
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table
  public.mensagens, public.conversas, public.leads, public.conexoes, public.lead_tags, public.lead_movimentos;

-- ---------------------------------------------------------------------------
-- Storage: bucket privado de mídias. Caminho: {conta_id}/{conversa_id}/{arquivo}
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('midias', 'midias', false, 52428800, array[
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'audio/ogg', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/webm', 'audio/amr',
  'video/mp4', 'video/3gpp', 'video/quicktime',
  'application/pdf', 'text/plain', 'text/csv', 'application/zip',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/octet-stream'
])
on conflict (id) do nothing;

create policy midias_select on storage.objects for select to authenticated
  using (
    bucket_id = 'midias'
    and (storage.foldername(name))[1] = (select public.minha_conta())::text
    and case
      when (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then public.pode_ver_conversa(((storage.foldername(name))[2])::uuid)
      else false
    end
  );
