-- Envio avançado: assinatura do atendente, reações com emoji, mensagens agendadas e resposta com citação.
-- Vem depois de 20261209000511_cargos.sql: as funções recriadas aqui (registrar_mensagem_enviada e
-- registrar_mensagem_recebida) partem das versões da migration de cargos (que gravam a prévia em conversa_previas
-- e não usam mais conversas.ultima_mensagem_previa) e só acrescentam a assinatura e a citação.
-- confirmar_envio, falhar_envio, atualizar_status_mensagem e os triggers de evento de automação não mudam.
-- RLS das tabelas novas segue a regra de mensagens da migration de cargos: conversa visível e mensagens.ver.
-- Locks antes de qualquer DDL, na ordem em que a aplicação trava (leads → conversas → mensagens;
-- contas e membros só são lidos ou referenciados por FK depois). auth.users entra por causa da FK de
-- mensagem_reacoes.usuario_id (share row exclusive basta para criar a FK e não bloqueia leituras).
-- As tabelas de automação e as de cargos (cargos, cargo_permissoes, conversa_previas) não entram: esta migration
-- não muda nenhuma delas (só corpos de função e policies as citam).
-- Se a aplicação abortar por lock_timeout ou deadlock, nada fica pela metade: basta reaplicar.
-- Transação explícita: set local e lock table valem para o arquivo inteiro, seja qual for o aplicador.
begin;
set local lock_timeout = '5s';
lock table public.leads, public.conversas, public.mensagens, public.contas, public.membros in access exclusive mode;
lock table auth.users in share row exclusive mode;

-- ---------------------------------------------------------------------------
-- Assinatura
--   contas.assinatura_padrao: o envio assina quando o pedido não diz (admin define).
--   membros.nome_assinatura:  nome usado na assinatura; vazio = membros.nome.
--   mensagens.assinatura:     nome que foi como prefixo "*{nome}:*\n". mensagens.texto fica sem o prefixo.
-- ---------------------------------------------------------------------------
alter table public.contas
  add column assinatura_padrao boolean not null default false;

alter table public.membros
  add column nome_assinatura text
    check (nome_assinatura is null or (length(trim(nome_assinatura)) between 1 and 60 and nome_assinatura !~ '[*\r\n]'));

alter table public.mensagens
  add column assinatura text check (assinatura is null or length(assinatura) between 1 and 120);

-- ---------------------------------------------------------------------------
-- Resposta com citação (como o "Responder" do WhatsApp)
--   mensagens.responde_a_id:      mensagem citada, quando ela está no CRM (mesma conversa).
--   mensagens.citacao_externo_id: id no WhatsApp da mensagem citada (stanzaId), mesmo sem a original no CRM.
--   mensagens.citacao_previa:     trecho da citada (até 140), para quando a original não está no CRM.
--   FK composta com conta_id (padrão do repo): a citada é sempre da mesma conta. Apagar a original
--   só limpa responde_a_id; a prévia continua.
-- ---------------------------------------------------------------------------
alter table public.mensagens
  add constraint mensagens_id_conta_id_key unique (id, conta_id),
  add column responde_a_id uuid,
  add column citacao_externo_id text check (citacao_externo_id is null or length(citacao_externo_id) between 1 and 200),
  add column citacao_previa text check (citacao_previa is null or char_length(citacao_previa) <= 140),
  add constraint mensagens_responde_a_fk foreign key (responde_a_id, conta_id)
    references public.mensagens (id, conta_id) on delete set null (responde_a_id);
create index mensagens_responde_a_idx on public.mensagens (responde_a_id) where responde_a_id is not null;

-- Trecho de até 140 caracteres de uma mensagem citada.
create or replace function public.previa_citacao(p_tipo public.mensagem_tipo, p_texto text, p_midia_nome text)
returns text
language sql immutable set search_path = ''
as $$
  select left(case p_tipo
    when 'texto' then coalesce(p_texto, '')
    when 'imagem' then '📷 ' || coalesce(nullif(p_texto, ''), 'Foto')
    when 'audio' then '🎤 Áudio'
    when 'video' then '🎬 ' || coalesce(nullif(p_texto, ''), 'Vídeo')
    when 'documento' then '📄 ' || coalesce(nullif(p_midia_nome, ''), nullif(p_texto, ''), 'Documento')
    else coalesce(nullif(p_texto, ''), 'Mensagem')
  end, 140);
$$;
revoke execute on function public.previa_citacao(public.mensagem_tipo, text, text) from public, anon, authenticated;
grant execute on function public.previa_citacao(public.mensagem_tipo, text, text) to service_role;

-- Envio (CRM ou automação) com a assinatura e a citação. Base: a versão de 20261209000511_cargos.sql (prévia em
-- conversa_previas), com p_assinatura e p_responde_a_id acrescentados no fim. A versão de 9 argumentos sai e
-- nenhum overload fica: chamadas posicionais com p_origem (automacao_iniciar_envio, 9 argumentos) e chamadas
-- nomeadas do PostgREST (a API, com ou sem p_origem/p_assinatura/p_responde_a_id) resolvem para a única função.
drop function public.registrar_mensagem_enviada(
  uuid, uuid, uuid, public.mensagem_tipo, text, text, text, text, public.mensagem_origem);

-- Registra mensagem enviada (status pendente) e atualiza a prévia e o horário da conversa.
--  * p_origem 'crm' (padrão): atribui o responsável se a conversa não tem um e zera nao_lidas.
--  * p_origem 'automacao': não mexe no responsável nem em nao_lidas; p_usuario_id pode ser nulo.
--  * p_assinatura: nome que vai como prefixo "*{nome}:*\n" no WhatsApp; mensagens.texto fica sem ele.
--  * p_responde_a_id: mensagem citada. Tem de ser da mesma conversa e ter externo_id (o WhatsApp cita
--    pelo id); senão, citacao_invalida (22023). Grava também citacao_externo_id e citacao_previa.
-- A prévia mora em conversa_previas (só quem tem mensagens.ver lê), como na migration de cargos.
-- Trava na mesma ordem de registrar_mensagem_recebida (advisory → lead → conversa) para não haver deadlock.
create or replace function public.registrar_mensagem_enviada(
  p_conta_id uuid,
  p_conversa_id uuid,
  p_usuario_id uuid,
  p_tipo public.mensagem_tipo,
  p_texto text,
  p_midia_path text default null,
  p_midia_mime text default null,
  p_midia_nome text default null,
  p_origem public.mensagem_origem default 'crm',
  p_assinatura text default null,
  p_responde_a_id uuid default null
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
  v_citada public.mensagens%rowtype;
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

  if p_responde_a_id is not null then
    select * into v_citada from public.mensagens m
     where m.id = p_responde_a_id and m.conversa_id = v_conversa.id and m.conta_id = v_conversa.conta_id
       and m.externo_id is not null;
    if not found then
      raise exception 'citacao_invalida' using errcode = '22023';
    end if;
  end if;

  insert into public.mensagens
    (conta_id, conversa_id, direcao, origem, tipo, texto, midia_path, midia_mime, midia_nome, status, enviado_por, assinatura,
     responde_a_id, citacao_externo_id, citacao_previa)
  values
    (v_conversa.conta_id, v_conversa.id, 'saida', p_origem, p_tipo, p_texto, p_midia_path, p_midia_mime, p_midia_nome,
     'pendente', p_usuario_id, nullif(trim(p_assinatura), ''),
     v_citada.id, v_citada.externo_id,
     case when v_citada.id is null then null else public.previa_citacao(v_citada.tipo, v_citada.texto, v_citada.midia_nome) end)
  returning id into v_msg;

  v_previa := public.previa_mensagem(p_tipo, p_texto);

  update public.conversas
     set ultima_mensagem_em = now(),
         nao_lidas = case when v_automacao then nao_lidas else 0 end,
         responsavel_id = case when v_automacao then responsavel_id else coalesce(responsavel_id, p_usuario_id) end
   where id = v_conversa.id;

  insert into public.conversa_previas (conversa_id, conta_id, previa, atualizado_em)
  values (v_conversa.id, v_conversa.conta_id, v_previa, now())
  on conflict (conversa_id) do update set previa = excluded.previa, atualizado_em = excluded.atualizado_em;

  update public.leads
     set ultima_mensagem_em = now()
   where id = v_conversa.lead_id;

  return v_msg;
end;
$$;

revoke execute on function public.registrar_mensagem_enviada(
  uuid, uuid, uuid, public.mensagem_tipo, text, text, text, text, public.mensagem_origem, text, uuid)
  from public, anon, authenticated;
grant execute on function public.registrar_mensagem_enviada(
  uuid, uuid, uuid, public.mensagem_tipo, text, text, text, text, public.mensagem_origem, text, uuid)
  to service_role;

-- Texto que o WhatsApp recebeu para uma mensagem assinada: "*{nome}:*" e, se houver texto, "\n{texto}".
create or replace function public.texto_assinado(p_assinatura text, p_texto text)
returns text
language sql immutable set search_path = ''
as $$
  select case
    when p_assinatura is null then p_texto
    when coalesce(p_texto, '') = '' then '*' || p_assinatura || ':*'
    else '*' || p_assinatura || ':*' || chr(10) || p_texto
  end;
$$;
revoke execute on function public.texto_assinado(text, text) from public, anon, authenticated;
grant execute on function public.texto_assinado(text, text) to service_role;

-- REGRA CENTRAL. Igual à de 20261209000511_cargos.sql (evento lead_novo, eco casando com 'crm' ou 'automacao',
-- prévia em conversa_previas só quando a mensagem é a mais recente), com duas mudanças.
-- 1) Citação: p_citacao_externo_id (contextInfo.stanzaId) e p_citacao_previa (trecho do quotedMessage),
--    com default null no fim. responde_a_id só resolve para mensagem da MESMA conversa (mesma conta, lead e
--    conexão). A versão de 11 argumentos sai: nenhum overload fica, e as chamadas antigas (posicionais ou
--    nomeadas) resolvem para esta.
-- 2) Conciliação do eco (fromMe) de envio que ficou sem confirmação: a mensagem assinada chega da Evolution com o
--    prefixo "*{nome}:*\n", e o banco guarda o texto sem ele. Mensagem sem assinatura casa pelo texto puro;
--    mensagem assinada só casa com o texto com o prefixo da própria assinatura (texto_assinado; o CRM sempre envia
--    o prefixo, então um eco sem ele é outra mensagem, escrita no celular, e entra como mensagem do celular).
drop function public.registrar_mensagem_recebida(
  uuid, text, text, text, boolean, public.mensagem_tipo, text, text, text, text, timestamptz);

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
  p_criado_em timestamptz default now(),
  p_citacao_externo_id text default null,
  p_citacao_previa text default null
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
  v_ultima timestamptz;
  v_citada uuid;
  v_citacao_id text := left(nullif(trim(p_citacao_externo_id), ''), 200);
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
  -- Texto: o eco de mensagem assinada vem com o prefixo da assinatura.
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
          and (
            p_tipo <> 'texto'
            or (m2.assinatura is null and m2.texto is not distinct from p_texto)
            or (m2.assinatura is not null and public.texto_assinado(m2.assinatura, m2.texto) = p_texto)
          )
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

  -- Citação: a original só é ligada se está nesta conversa (unique (conversa_id, externo_id)).
  if v_citacao_id is not null then
    select m.id into v_citada from public.mensagens m
     where m.conversa_id = v_conversa and m.externo_id = v_citacao_id;
  end if;

  insert into public.mensagens
    (conta_id, conversa_id, direcao, origem, tipo, texto, midia_path, midia_mime, midia_nome, status, externo_id, criado_em,
     responde_a_id, citacao_externo_id, citacao_previa)
  values
    (v_conexao.conta_id, v_conversa,
     case when p_from_me then 'saida' else 'entrada' end::public.mensagem_direcao,
     case when p_from_me then 'celular' else 'lead' end::public.mensagem_origem,
     p_tipo, p_texto, p_midia_path, p_midia_mime, p_midia_nome,
     case when p_from_me then 'enviada' else 'recebida' end::public.mensagem_status,
     p_externo_id, v_criado,
     v_citada, v_citacao_id,
     case when v_citacao_id is null then null else left(nullif(p_citacao_previa, ''), 140) end)
  returning id into v_msg;

  v_previa := public.previa_mensagem(p_tipo, p_texto);

  select c.ultima_mensagem_em into v_ultima from public.conversas c where c.id = v_conversa;
  update public.conversas
     set ultima_mensagem_em = greatest(coalesce(ultima_mensagem_em, v_criado), v_criado),
         nao_lidas = nao_lidas + case when p_from_me then 0 else 1 end
   where id = v_conversa;

  -- A prévia mora em conversa_previas (só quem tem mensagens.ver lê). Só a mensagem mais recente a troca.
  if v_ultima is null or v_criado >= v_ultima then
    insert into public.conversa_previas (conversa_id, conta_id, previa, atualizado_em)
    values (v_conversa, v_conexao.conta_id, v_previa, now())
    on conflict (conversa_id) do update set previa = excluded.previa, atualizado_em = excluded.atualizado_em;
  end if;

  update public.leads
     set ultima_mensagem_em = greatest(coalesce(ultima_mensagem_em, v_criado), v_criado)
   where id = v_lead.id;

  return query select v_msg, v_conversa, v_lead.id, v_lead_criado, v_reentrou, false;
end;
$$;

revoke execute on function public.registrar_mensagem_recebida(
  uuid, text, text, text, boolean, public.mensagem_tipo, text, text, text, text, timestamptz, text, text)
  from public, anon, authenticated;
grant execute on function public.registrar_mensagem_recebida(
  uuid, text, text, text, boolean, public.mensagem_tipo, text, text, text, text, timestamptz, text, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- Carimbo de atualizado_em das tabelas novas.
-- ---------------------------------------------------------------------------
create or replace function public.tocar_atualizado_em()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.atualizado_em := now();
  return new;
end;
$$;
revoke execute on function public.tocar_atualizado_em() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Reações
--   Uma reação por lado por mensagem: o WhatsApp guarda uma reação por número, e todos os usuários do
--   CRM reagem pelo mesmo número. autor = 'usuario' com usuario_id nulo = reação feita no celular.
--   Emoji vazio remove a reação. Reação não é mensagem: não mexe em nao_lidas, prévias, funil nem movimentos.
-- ---------------------------------------------------------------------------
create type public.reacao_autor as enum ('lead', 'usuario');

create table public.mensagem_reacoes (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null,
  mensagem_id uuid not null,
  conversa_id uuid not null,
  autor public.reacao_autor not null,
  usuario_id uuid references auth.users (id) on delete set null,
  emoji text not null check (char_length(emoji) between 1 and 32),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  foreign key (mensagem_id, conta_id) references public.mensagens (id, conta_id) on delete cascade,
  foreign key (conversa_id, conta_id) references public.conversas (id, conta_id) on delete cascade,
  constraint mensagem_reacoes_lead_sem_usuario check (autor = 'usuario' or usuario_id is null),
  constraint mensagem_reacoes_uma_por_autor unique (mensagem_id, autor)
);
create index mensagem_reacoes_conversa_idx on public.mensagem_reacoes (conversa_id);
create index mensagem_reacoes_usuario_idx on public.mensagem_reacoes (usuario_id) where usuario_id is not null;

create trigger mensagem_reacoes_atualizado_em
  before update on public.mensagem_reacoes
  for each row execute function public.tocar_atualizado_em();

-- Reação recebida pelo webhook (do lead, ou fromMe feita no celular).
-- Localiza a mensagem pelo externo_id na conversa do telefone nesta conexão. Não achou: 'nao_encontrada'.
-- Devolve 'gravada', 'removida' ou 'nao_encontrada'.
create or replace function public.registrar_reacao(
  p_conexao_id uuid,
  p_telefone text,
  p_alvo_externo_id text,
  p_from_me boolean,
  p_emoji text
)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_conta uuid;
  v_msg public.mensagens%rowtype;
  v_autor public.reacao_autor := case when p_from_me then 'usuario' else 'lead' end;
  v_emoji text := left(nullif(trim(coalesce(p_emoji, '')), ''), 32);
begin
  select x.conta_id into v_conta from public.conexoes x where x.id = p_conexao_id;
  if v_conta is null then
    raise exception 'conexao_inexistente' using errcode = 'P0002';
  end if;

  select m.* into v_msg
    from public.mensagens m
    join public.conversas c on c.id = m.conversa_id
    join public.leads l on l.id = c.lead_id
   where c.conexao_id = p_conexao_id
     and l.conta_id = v_conta
     and l.telefone = p_telefone
     and m.externo_id = p_alvo_externo_id;
  if not found then
    return 'nao_encontrada';
  end if;

  if v_emoji is null then
    delete from public.mensagem_reacoes r where r.mensagem_id = v_msg.id and r.autor = v_autor;
    return 'removida';
  end if;

  insert into public.mensagem_reacoes as r (conta_id, mensagem_id, conversa_id, autor, usuario_id, emoji)
  values (v_msg.conta_id, v_msg.id, v_msg.conversa_id, v_autor, null, v_emoji)
  on conflict (mensagem_id, autor) do update
    -- O eco da reação enviada pelo CRM mantém quem reagiu; emoji diferente veio do celular.
    set usuario_id = case when r.emoji = excluded.emoji then r.usuario_id else null end,
        emoji = excluded.emoji;
  return 'gravada';
end;
$$;

revoke execute on function public.registrar_reacao(uuid, text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.registrar_reacao(uuid, text, text, boolean, text) to service_role;

-- ---------------------------------------------------------------------------
-- Mensagens agendadas
--   pendente → enviando (reservada pelo agendador) → enviada | falhou; pendente → cancelada.
--   Na hora, o envio usa o mesmo caminho do envio normal, com quem agendou como remetente.
-- ---------------------------------------------------------------------------
create type public.agendada_status as enum ('pendente', 'enviando', 'enviada', 'cancelada', 'falhou');

create table public.mensagens_agendadas (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null,
  conversa_id uuid not null,
  usuario_id uuid not null,
  tipo public.mensagem_tipo not null check (tipo in ('texto', 'imagem', 'video', 'documento', 'audio')),
  texto text check (texto is null or char_length(texto) between 1 and 4096),
  midia_path text,
  midia_mime text,
  midia_nome text,
  assinar boolean not null default false,
  agendada_para timestamptz not null,
  status public.agendada_status not null default 'pendente',
  mensagem_id uuid,
  erro text,
  tentado_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  foreign key (conversa_id, conta_id) references public.conversas (id, conta_id) on delete cascade,
  foreign key (conta_id, usuario_id) references public.membros (conta_id, usuario_id) on delete cascade,
  -- Só zera mensagem_id: conta_id é not null e fica.
  foreign key (mensagem_id, conta_id) references public.mensagens (id, conta_id) on delete set null (mensagem_id),
  constraint mensagens_agendadas_conteudo check (
    case
      when tipo = 'texto' then texto is not null and midia_path is null
      when tipo = 'audio' then midia_path is not null and texto is null
      else midia_path is not null
    end
  )
);
create index mensagens_agendadas_vencidas_idx on public.mensagens_agendadas (agendada_para) where status = 'pendente';
create index mensagens_agendadas_enviando_idx on public.mensagens_agendadas (tentado_em) where status = 'enviando';
create index mensagens_agendadas_conversa_idx on public.mensagens_agendadas (conversa_id, agendada_para);
create index mensagens_agendadas_usuario_idx on public.mensagens_agendadas (conta_id, usuario_id);
create index mensagens_agendadas_mensagem_idx on public.mensagens_agendadas (mensagem_id) where mensagem_id is not null;

create trigger mensagens_agendadas_atualizado_em
  before update on public.mensagens_agendadas
  for each row execute function public.tocar_atualizado_em();

-- Reserva até p_limite agendadas vencidas (pendente → enviando) e devolve as linhas.
-- skip locked: dois processos nunca pegam a mesma linha. p_agora existe para o relógio dos testes.
-- p_conta_id restringe a uma conta (testes); o agendador chama sem filtro.
create or replace function public.reservar_agendadas(
  p_limite integer,
  p_agora timestamptz default now(),
  p_conta_id uuid default null
)
returns setof public.mensagens_agendadas
language plpgsql security definer set search_path = ''
as $$
begin
  return query
  with alvo as (
    select a.id from public.mensagens_agendadas a
     where a.status = 'pendente' and a.agendada_para <= p_agora
       and (p_conta_id is null or a.conta_id = p_conta_id)
     order by a.agendada_para
     limit greatest(coalesce(p_limite, 0), 0)
     for update skip locked
  )
  update public.mensagens_agendadas a
     set status = 'enviando', tentado_em = p_agora, erro = null
    from alvo
   where a.id = alvo.id
  returning a.*;
end;
$$;

-- Agendadas presas em 'enviando' há mais de p_minutos (processo caiu no meio) viram 'falhou'.
-- Não tenta de novo sozinho. Devolve as linhas marcadas. p_conta_id: igual a reservar_agendadas.
create or replace function public.recuperar_agendadas_presas(
  p_agora timestamptz default now(),
  p_minutos integer default 10,
  p_conta_id uuid default null
)
returns setof public.mensagens_agendadas
language plpgsql security definer set search_path = ''
as $$
begin
  return query
  update public.mensagens_agendadas a
     set status = 'falhou', erro = 'O envio agendado foi interrompido. Confira a conversa antes de enviar de novo.'
   where a.status = 'enviando'
     and a.tentado_em < p_agora - make_interval(mins => p_minutos)
     and (p_conta_id is null or a.conta_id = p_conta_id)
  returning a.*;
end;
$$;

revoke execute on function public.reservar_agendadas(integer, timestamptz, uuid) from public, anon, authenticated;
revoke execute on function public.recuperar_agendadas_presas(timestamptz, integer, uuid) from public, anon, authenticated;
grant execute on function public.reservar_agendadas(integer, timestamptz, uuid) to service_role;
grant execute on function public.recuperar_agendadas_presas(timestamptz, integer, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Permissões e RLS (somente leitura para authenticated)
-- ---------------------------------------------------------------------------
revoke all on public.mensagem_reacoes, public.mensagens_agendadas from anon, authenticated;
grant select on public.mensagem_reacoes, public.mensagens_agendadas to authenticated;
grant all on public.mensagem_reacoes, public.mensagens_agendadas to service_role;

alter table public.mensagem_reacoes enable row level security;
alter table public.mensagens_agendadas enable row level security;

-- Mesma regra de mensagens (20261209000511_cargos.sql): conversa visível (conversas passa pela RLS) e mensagens.ver.
-- Quem vê a conversa só pelo Funil ou por Leads não lê reações nem agendadas.
create policy mensagem_reacoes_select on public.mensagem_reacoes for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and (select public.tenho_permissao('mensagens.ver'))
    and conversa_id in (select c.id from public.conversas c)
  );
create policy mensagens_agendadas_select on public.mensagens_agendadas for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and (select public.tenho_permissao('mensagens.ver'))
    and conversa_id in (select c.id from public.conversas c)
  );

-- ---------------------------------------------------------------------------
-- Realtime. Mesma limitação das outras tabelas: DELETE chega só com a chave primária (id), sem RLS.
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.mensagem_reacoes, public.mensagens_agendadas;

commit;
