-- Resposta automática fora do horário comercial.
--   * respostas_fora_horario: configuração por conta (interruptor e mensagem com {nome} e {proxima_abertura}).
--     Tabela própria em vez de colunas em contas: contas é lida por todo membro (RLS de 20261208120000_fundacao.sql),
--     e esta configuração só é lida por quem mexe em automações; a migration também não precisa travar contas em
--     access exclusive (alter table) e a tabela cresce sem tocar a linha da conta.
--   * respostas_fora_horario_envios: uma linha por (conta, conversa, período fechado). A chave primária é a trava de
--     "uma resposta por conversa em cada período fechado".
--   * Período fechado atual = [último fechamento (fim da última faixa antes de agora), proxima_abertura).
--   * A mensagem enviada tem origem 'fora_horario' (20261209113945_fora_horario_enum.sql). Prévia e ordem da lista
--     seguem a regra da mensagem de automação (prévia, ultima_mensagem_em da conversa e do lead); nao_lidas,
--     responsável, funil e automações não mudam (o trigger de evento só olha origem 'lead').
--   * confirmar_envio, falhar_envio, atualizar_status_mensagem e a conciliação do eco em registrar_mensagem_recebida
--     passam a aceitar 'fora_horario' (mesmas versões de antes, só com a origem nova). registrar_mensagem_enviada não
--     muda: a resposta é gravada por registrar_resposta_fora_horario, que faz a checagem e o insert sob a mesma trava.
-- Locks antes de qualquer DDL, na ordem da aplicação (conversas → mensagens; contas depois). share row exclusive basta
-- para criar as FKs e não bloqueia leituras nem escritas comuns por muito tempo. auth.users entra pela FK de
-- atualizado_por. Se abortar por lock_timeout ou deadlock, nada fica pela metade: basta reaplicar.
begin;
set local lock_timeout = '5s';
lock table public.conversas, public.mensagens, public.contas in share row exclusive mode;
lock table auth.users in share row exclusive mode;

-- ---------------------------------------------------------------------------
-- Configuração (uma linha por conta; sem linha = desligada, com o texto padrão)
-- ---------------------------------------------------------------------------
create table public.respostas_fora_horario (
  conta_id uuid primary key references public.contas (id) on delete cascade,
  ativo boolean not null default false,
  mensagem text not null
    default 'Olá, {nome}! Nosso horário de atendimento já encerrou. Voltamos {proxima_abertura} e respondemos assim que possível.'
    check (char_length(mensagem) <= 1000 and length(trim(mensagem)) >= 1),
  atualizado_por uuid references auth.users (id) on delete set null,
  atualizado_em timestamptz not null default now()
);
create index respostas_fora_horario_atualizado_por_idx on public.respostas_fora_horario (atualizado_por)
  where atualizado_por is not null;

create trigger respostas_fora_horario_atualizado_em
  before update on public.respostas_fora_horario
  for each row execute function public.tocar_atualizado_em();

-- ---------------------------------------------------------------------------
-- Controle: uma resposta por conversa em cada período fechado
-- ---------------------------------------------------------------------------
create table public.respostas_fora_horario_envios (
  conta_id uuid not null,
  conversa_id uuid not null,
  -- Início do período fechado (último fechamento).
  periodo_inicio timestamptz not null,
  -- Mensagem do lead que disparou a resposta e a resposta enviada.
  mensagem_recebida_id uuid,
  mensagem_id uuid,
  criado_em timestamptz not null default now(),
  primary key (conta_id, conversa_id, periodo_inicio),
  foreign key (conversa_id, conta_id) references public.conversas (id, conta_id) on delete cascade,
  foreign key (mensagem_recebida_id, conta_id) references public.mensagens (id, conta_id) on delete set null (mensagem_recebida_id),
  foreign key (mensagem_id, conta_id) references public.mensagens (id, conta_id) on delete set null (mensagem_id)
);
create index respostas_fora_horario_envios_conversa_idx on public.respostas_fora_horario_envios (conversa_id);
create index respostas_fora_horario_envios_recebida_idx on public.respostas_fora_horario_envios (mensagem_recebida_id)
  where mensagem_recebida_id is not null;
create index respostas_fora_horario_envios_mensagem_idx on public.respostas_fora_horario_envios (mensagem_id)
  where mensagem_id is not null;

-- ---------------------------------------------------------------------------
-- Período fechado
-- ---------------------------------------------------------------------------

-- Último fechamento: o fim mais recente de uma faixa que já passou (até 8 dias para trás; faixas são semanais).
-- Fim 24:00 vira 00:00 do dia seguinte. America/Sao_Paulo, como horario_comercial_aberto e proxima_abertura.
-- Null se a conta não tem faixas.
create or replace function public.ultimo_fechamento(p_conta_id uuid, p_instante timestamptz default now())
returns timestamptz
language sql stable security definer set search_path = ''
as $$
  select max(f.fim_em)
    from generate_series(-7, 0) as g(n)
    cross join lateral (select (p_instante at time zone 'America/Sao_Paulo')::date + g.n as dia) d
    join public.horarios_comerciais h
      on h.conta_id = p_conta_id and h.dia_semana = extract(dow from d.dia)::smallint
    cross join lateral (select (d.dia + h.fim) at time zone 'America/Sao_Paulo' as fim_em) f
   where f.fim_em <= p_instante;
$$;

-- Início do período fechado em que a conversa deve receber a resposta automática, ou null se não deve.
-- Responde só se: a opção está ligada; a conta tem ao menos uma faixa; está fechado em p_agora; p_mensagem_id é
-- mensagem do lead nesta conversa recebida dentro do período (webhook atrasado de antes do fechamento ou histórico
-- não respondem); ainda não houve resposta neste período; e nenhum atendente respondeu a conversa no período
-- (origem 'crm', pelo CRM, ou 'celular', pelo próprio WhatsApp). Mensagem de automação e a própria resposta
-- automática não contam como resposta de atendente.
create or replace function public.periodo_resposta_fora_horario(
  p_conta_id uuid,
  p_conversa_id uuid,
  p_mensagem_id uuid,
  p_agora timestamptz default now()
)
returns timestamptz
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_inicio timestamptz;
begin
  if not exists (select 1 from public.respostas_fora_horario r where r.conta_id = p_conta_id and r.ativo) then
    return null;
  end if;
  if not exists (select 1 from public.horarios_comerciais h where h.conta_id = p_conta_id) then
    return null;
  end if;
  if public.horario_comercial_aberto(p_conta_id, p_agora) then
    return null;
  end if;
  v_inicio := public.ultimo_fechamento(p_conta_id, p_agora);
  if v_inicio is null then
    return null;
  end if;
  if not exists (
    select 1 from public.mensagens m
     where m.id = p_mensagem_id and m.conta_id = p_conta_id and m.conversa_id = p_conversa_id
       and m.origem = 'lead' and m.direcao = 'entrada' and m.criado_em >= v_inicio
  ) then
    return null;
  end if;
  -- Já respondeu neste período: pela chave (mesmo início) ou por um envio feito depois do início atual. O segundo
  -- caso cobre a mudança de horário com a empresa fechada: resposta às 22h com o fim em 18h, o admin muda o fim para
  -- 17h e o início do período passa a ser 17h; a resposta das 22h continua valendo para esta noite.
  if exists (
    select 1 from public.respostas_fora_horario_envios e
     where e.conta_id = p_conta_id and e.conversa_id = p_conversa_id
       and (e.periodo_inicio = v_inicio or e.criado_em >= v_inicio)
  ) then
    return null;
  end if;
  if exists (
    select 1 from public.mensagens m
     where m.conversa_id = p_conversa_id and m.conta_id = p_conta_id
       and m.direcao = 'saida' and m.origem in ('crm', 'celular') and m.criado_em >= v_inicio
  ) then
    return null;
  end if;
  return v_inicio;
end;
$$;

-- Pré-checagem sem escrita (a API chama a cada mensagem do lead): nenhuma linha = não responde. Com linha, a API
-- monta o texto ({nome}, {proxima_abertura} em pt-BR) e chama registrar_resposta_fora_horario com o mesmo período.
create or replace function public.contexto_resposta_fora_horario(
  p_conta_id uuid,
  p_conversa_id uuid,
  p_mensagem_id uuid,
  p_agora timestamptz default now()
)
returns table (periodo_inicio timestamptz, proxima_abertura timestamptz, mensagem text, lead_nome text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_inicio timestamptz := public.periodo_resposta_fora_horario(p_conta_id, p_conversa_id, p_mensagem_id, p_agora);
begin
  if v_inicio is null then
    return;
  end if;
  return query
  select v_inicio, public.proxima_abertura(p_conta_id, p_agora), r.mensagem, l.nome
    from public.respostas_fora_horario r
    join public.conversas c on c.conta_id = r.conta_id and c.id = p_conversa_id
    join public.leads l on l.id = c.lead_id
   where r.conta_id = p_conta_id;
end;
$$;

-- Grava a resposta (status pendente, origem 'fora_horario') e devolve o id; null se não deve responder (outro
-- processo respondeu primeiro, um atendente respondeu, abriu, desligaram, ou o período mudou desde a pré-checagem).
-- Atomicidade: trava como registrar_mensagem_enviada (advisory do telefone → lead → conversa), refaz a checagem
-- depois da trava e grava o controle com "on conflict do nothing" na chave (conta_id, conversa_id, periodo_inicio).
-- Duas mensagens simultâneas do lead: a segunda espera a trava, vê o controle da primeira e não responde.
-- Prévia e ordem: iguais à mensagem de automação em registrar_mensagem_enviada (nao_lidas e responsável não mudam).
-- Erros: texto_invalido (22023), conversa_inexistente (P0002).
create or replace function public.registrar_resposta_fora_horario(
  p_conta_id uuid,
  p_conversa_id uuid,
  p_mensagem_id uuid,
  p_periodo_inicio timestamptz,
  p_texto text,
  p_agora timestamptz default now()
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_conversa public.conversas%rowtype;
  v_telefone text;
  v_inicio timestamptz;
  v_msg uuid;
begin
  if p_texto is null or length(trim(p_texto)) = 0 or char_length(p_texto) > 4096 then
    raise exception 'texto_invalido' using errcode = '22023';
  end if;

  select l.telefone into v_telefone
    from public.conversas c join public.leads l on l.id = c.lead_id
   where c.id = p_conversa_id and c.conta_id = p_conta_id;
  if not found then
    raise exception 'conversa_inexistente' using errcode = 'P0002';
  end if;

  perform public.travar_lead(p_conta_id, v_telefone);
  perform 1 from public.leads where conta_id = p_conta_id and telefone = v_telefone for update;
  select * into v_conversa from public.conversas where id = p_conversa_id for update;

  v_inicio := public.periodo_resposta_fora_horario(p_conta_id, p_conversa_id, p_mensagem_id, p_agora);
  if v_inicio is null or v_inicio is distinct from p_periodo_inicio then
    return null;
  end if;
  -- Uma resposta por noite mesmo se o horário mudou: envio desta conversa feito depois do início do período atual
  -- (com outro periodo_inicio, gravado antes da mudança) já conta. periodo_resposta_fora_horario faz a mesma checagem
  -- na pré-checagem; aqui ela é refeita sob a trava, logo antes do insert.
  if exists (
    select 1 from public.respostas_fora_horario_envios e
     where e.conta_id = p_conta_id and e.conversa_id = p_conversa_id and e.criado_em >= v_inicio
  ) then
    return null;
  end if;

  -- criado_em = p_agora (now() em produção): é o instante comparado com o início do período acima.
  insert into public.respostas_fora_horario_envios (conta_id, conversa_id, periodo_inicio, mensagem_recebida_id, criado_em)
  values (p_conta_id, p_conversa_id, v_inicio, p_mensagem_id, p_agora)
  on conflict (conta_id, conversa_id, periodo_inicio) do nothing;
  if not found then
    return null;
  end if;

  insert into public.mensagens (conta_id, conversa_id, direcao, origem, tipo, texto, status, enviado_por)
  values (v_conversa.conta_id, v_conversa.id, 'saida', 'fora_horario', 'texto', p_texto, 'pendente', null)
  returning id into v_msg;

  update public.respostas_fora_horario_envios
     set mensagem_id = v_msg
   where conta_id = p_conta_id and conversa_id = p_conversa_id and periodo_inicio = v_inicio;

  update public.conversas
     set ultima_mensagem_em = now()
   where id = v_conversa.id;

  insert into public.conversa_previas (conversa_id, conta_id, previa, atualizado_em)
  values (v_conversa.id, v_conversa.conta_id, public.previa_mensagem('texto', p_texto), now())
  on conflict (conversa_id) do update set previa = excluded.previa, atualizado_em = excluded.atualizado_em;

  update public.leads
     set ultima_mensagem_em = now()
   where id = v_conversa.lead_id;

  return v_msg;
end;
$$;

revoke execute on function public.ultimo_fechamento(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.periodo_resposta_fora_horario(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.contexto_resposta_fora_horario(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public.registrar_resposta_fora_horario(uuid, uuid, uuid, timestamptz, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.ultimo_fechamento(uuid, timestamptz) to service_role;
grant execute on function public.periodo_resposta_fora_horario(uuid, uuid, uuid, timestamptz) to service_role;
grant execute on function public.contexto_resposta_fora_horario(uuid, uuid, uuid, timestamptz) to service_role;
grant execute on function public.registrar_resposta_fora_horario(uuid, uuid, uuid, timestamptz, text, timestamptz)
  to service_role;

-- ---------------------------------------------------------------------------
-- Envio: as funções que hoje aceitam 'crm' e 'automacao' passam a aceitar 'fora_horario'.
-- Corpos iguais aos de 20261208161254_automacoes.sql (confirmar_envio, falhar_envio, atualizar_status_mensagem),
-- só com a origem nova. Mesmas assinaturas: "create or replace" mantém os grants.
-- ---------------------------------------------------------------------------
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
  if v_msg.origem not in ('crm', 'automacao', 'fora_horario') then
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
   where id = p_mensagem_id and conta_id = p_conta_id and origem in ('crm', 'automacao', 'fora_horario') and status in ('pendente', 'falhou');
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
       (p_status = 'falhou' and m.origem in ('crm', 'automacao', 'fora_horario') and m.status in ('pendente', 'enviada'))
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
-- REGRA CENTRAL. Igual a 20261209082402_envio_avancado.sql (mesma assinatura de 13 argumentos, sem overload), com
-- uma mudança: o eco fromMe de uma resposta fora do horário cuja confirmação se perdeu (timeout do provedor) também
-- concilia com a mensagem pendente, em vez de entrar como mensagem do celular (que contaria como atendente).
-- ---------------------------------------------------------------------------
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
          and m2.origem in ('crm', 'automacao', 'fora_horario')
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
-- Permissões e RLS (somente leitura para authenticated; toda escrita pela API com service role)
-- ---------------------------------------------------------------------------
revoke all on public.respostas_fora_horario, public.respostas_fora_horario_envios from anon, authenticated;
grant select on public.respostas_fora_horario to authenticated;
grant all on public.respostas_fora_horario, public.respostas_fora_horario_envios to service_role;

alter table public.respostas_fora_horario enable row level security;
alter table public.respostas_fora_horario_envios enable row level security;

-- Quem vê ou edita automações lê a configuração da própria conta (a seção fica em Configurações › Horário comercial,
-- que edita com automacoes.editar; com só automacoes.ver, a leitura serve à tela só de leitura).
create policy respostas_fora_horario_select on public.respostas_fora_horario for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and ((select public.tenho_permissao('automacoes.editar')) or (select public.tenho_permissao('automacoes.ver')))
  );
-- respostas_fora_horario_envios: RLS ligada e nenhuma policy (controle interno; a resposta aparece em mensagens).
-- Realtime: nenhuma tabela nova entra. A configuração tem um editor por vez e é relida ao abrir a tela; a resposta
-- chega ao chat pelo Realtime de mensagens, que já existe.

commit;
