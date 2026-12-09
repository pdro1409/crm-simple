-- Tipos de mensagem novos e figurinhas (os valores do enum vêm de 20261209130715_tipos_mensagem_enum.sql).
--   * mensagens.dados: conteúdo estruturado dos tipos novos (localização, contatos, enquete, chamada, figurinha
--     animada, mídia da visualização única). Objeto JSON de até 16 KB.
--   * mensagens.apagada_em / editada_em / texto_anterior: o cliente apagou ou editou a mensagem no WhatsApp. O
--     conteúdo nunca se perde (a equipe ainda vê o original); texto_anterior guarda o texto antes da última edição.
--   * registrar_mensagem_recebida ganha p_dados (no fim, default null). A versão de 13 argumentos sai e nenhum
--     overload fica: chamadas antigas, posicionais ou nomeadas, resolvem para esta. Recusa 'chamada'.
--   * registrar_chamada_perdida: chamada perdida conta como não lida e toca o som (é mensagem do lead), mas não mexe
--     no funil: não cria lead (lead novo sempre entra no funil, e a regra de entrada só vive em
--     registrar_mensagem_recebida), não reentra, não dispara automação. Sem lead, a chamada é ignorada.
--   * O trigger automacao_evento_mensagem deixa de disparar para 'chamada'.
--   * apagar_mensagem_recebida / editar_mensagem_recebida: só alteram a mensagem existente (sem não lida, sem som,
--     sem funil, sem evento). Original fora do CRM: 'nao_encontrada' (a API registra em log).
--   * previa_mensagem e previa_citacao: rótulos dos tipos novos.
--   * figurinhas_favoritas: estrela compartilhada pela equipe. Leitura por RLS (conta e mensagens.ver); escrita
--     só pela API. A policy de storage do caminho {conta}/figurinhas/ fica em 20261209130717_tipos_mensagem_storage.sql.
-- Travas (para não bloquear a leitura de mensagens durante uma varredura):
--   * O índice novo é criado ANTES, numa transação própria: "create index" pega só share em mensagens (a leitura
--     segue; a escrita espera a varredura). "if not exists": se o resto abortar, reaplicar não falha aqui.
--   * As colunas novas entram sem varredura (nulas, sem default) e os checks entram "not valid" (sem varredura);
--     o "validate constraint", que varre a tabela, fica em 20261209134413_tipos_mensagem_validar.sql, depois de
--     soltar o access exclusive (share update exclusive: não bloqueia leitura nem escrita). Linhas novas já são
--     conferidas pelos checks desde aqui.
--   * Na transação principal, locks antes de qualquer DDL, na ordem em que a aplicação trava (leads → conversas →
--     mensagens); contas e auth.users entram pelas FKs da tabela nova. Se abortar por lock_timeout ou deadlock,
--     nada dela fica pela metade: basta reaplicar.
begin;
set local lock_timeout = '5s';
-- Recentes de figurinhas (aba Figurinhas): as últimas da conta.
create index if not exists mensagens_figurinhas_idx on public.mensagens (conta_id, criado_em desc)
  where tipo = 'figurinha' and midia_path is not null;
commit;

begin;
set local lock_timeout = '5s';
lock table public.leads, public.conversas in share row exclusive mode;
lock table public.mensagens in access exclusive mode;
lock table public.contas in share row exclusive mode;
lock table auth.users in share row exclusive mode;

-- ---------------------------------------------------------------------------
-- Colunas (checks "not valid": validados na migration seguinte, fora do access exclusive)
-- ---------------------------------------------------------------------------
alter table public.mensagens
  add column dados jsonb,
  add column apagada_em timestamptz,
  add column editada_em timestamptz,
  add column texto_anterior text,
  add constraint mensagens_dados_valido
    check (dados is null or (jsonb_typeof(dados) = 'object' and octet_length(dados::text) <= 16384)) not valid,
  add constraint mensagens_texto_anterior_tamanho
    check (texto_anterior is null or char_length(texto_anterior) <= 10000) not valid;

-- ---------------------------------------------------------------------------
-- Prévias
-- ---------------------------------------------------------------------------
-- Prévia curta de uma mensagem para listas. Igual à da fundação, com os tipos novos. Contato e enquete levam o
-- texto (nome do contato, pergunta) que a API grava em mensagens.texto.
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
    when 'figurinha' then '🏷️ Figurinha'
    when 'localizacao' then '📍 Localização'
    when 'contato' then coalesce('👤 Contato: ' || nullif(left(p_texto, 120), ''), '👤 Contato')
    when 'enquete' then coalesce('📊 Enquete: ' || nullif(left(p_texto, 120), ''), '📊 Enquete')
    when 'visualizacao_unica' then '📷 Visualização única'
    when 'chamada' then '📞 Chamada perdida'
    else coalesce(nullif(left(p_texto, 140), ''), 'Mensagem não suportada')
  end;
$$;

-- Trecho de até 140 caracteres de uma mensagem citada. Igual ao de 20261209082402_envio_avancado.sql, com os tipos
-- novos.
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
    when 'figurinha' then '🏷️ Figurinha'
    when 'localizacao' then '📍 ' || coalesce(nullif(p_texto, ''), 'Localização')
    when 'contato' then '👤 ' || coalesce(nullif(p_texto, ''), 'Contato')
    when 'enquete' then '📊 ' || coalesce(nullif(p_texto, ''), 'Enquete')
    when 'visualizacao_unica' then '📷 Visualização única'
    when 'chamada' then '📞 Chamada'
    else coalesce(nullif(p_texto, ''), 'Mensagem')
  end, 140);
$$;

-- ---------------------------------------------------------------------------
-- Automação: chamada perdida não é "mensagem recebida" para os gatilhos.
-- ---------------------------------------------------------------------------
drop trigger automacao_evento_mensagem on public.mensagens;
create trigger automacao_evento_mensagem
  after insert on public.mensagens
  for each row when (new.origem = 'lead' and new.tipo <> 'chamada')
  execute function public.automacao_evento_mensagem();

-- ---------------------------------------------------------------------------
-- REGRA CENTRAL. Igual a 20261209113946_fora_horario.sql, com p_dados (jsonb, default null, no fim) gravado em
-- mensagens.dados. Duas mudanças pequenas: recusa 'chamada' (tem função própria, que não mexe no funil) e, na
-- repetição de uma localização em tempo real (mesmo externo_id), atualiza dados com a última posição.
-- ---------------------------------------------------------------------------
drop function public.registrar_mensagem_recebida(
  uuid, text, text, text, boolean, public.mensagem_tipo, text, text, text, text, timestamptz, text, text);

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
  p_citacao_previa text default null,
  p_dados jsonb default null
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
  -- Chamada perdida tem função própria (registrar_chamada_perdida): não entra no funil.
  if p_tipo = 'chamada' then
    raise exception 'tipo_invalido' using errcode = '22023';
  end if;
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
      -- Localização em tempo real: cada atualização repete o id; fica a última posição.
      if p_tipo = 'localizacao' and coalesce((p_dados ->> 'ao_vivo')::boolean, false) then
        update public.mensagens set dados = p_dados where id = v_msg and tipo = 'localizacao';
      end if;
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
     responde_a_id, citacao_externo_id, citacao_previa, dados)
  values
    (v_conexao.conta_id, v_conversa,
     case when p_from_me then 'saida' else 'entrada' end::public.mensagem_direcao,
     case when p_from_me then 'celular' else 'lead' end::public.mensagem_origem,
     p_tipo, p_texto, p_midia_path, p_midia_mime, p_midia_nome,
     case when p_from_me then 'enviada' else 'recebida' end::public.mensagem_status,
     p_externo_id, v_criado,
     v_citada, v_citacao_id,
     case when v_citacao_id is null then null else left(nullif(p_citacao_previa, ''), 140) end,
     p_dados)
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
  uuid, text, text, text, boolean, public.mensagem_tipo, text, text, text, text, timestamptz, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.registrar_mensagem_recebida(
  uuid, text, text, text, boolean, public.mensagem_tipo, text, text, text, text, timestamptz, text, text, jsonb)
  to service_role;

-- ---------------------------------------------------------------------------
-- Chamada perdida
-- Mensagem do lead (entrada, origem 'lead', status 'recebida'): conta como não lida, troca a prévia e a ordem da
-- lista e toca o som no web (que olha origem 'lead'). Não mexe no funil: só registra se o lead já existe (lead
-- novo sempre entra no funil, e essa regra só vive em registrar_mensagem_recebida); a conversa do lead com a
-- conexão é criada se faltar (criar conversa não move o lead). Não reentra de ganho/perdido e não gera evento de
-- automação (o trigger ignora 'chamada').
-- Idempotente pelo externo_id (id da chamada). p_origem diz de onde veio: 'evento' (evento `call`) ou 'registro'
-- (messageStubType 40/41 no messages.upsert), e fica em dados.origem. O mesmo toque pode chegar pelas duas origens
-- com ids diferentes: só entre origens DIFERENTES uma chamada do mesmo tipo (voz/vídeo) a até 2 minutos conta como
-- repetida. Duas chamadas da mesma origem com ids diferentes são duas chamadas (duas não lidas).
-- Trava na mesma ordem de registrar_mensagem_recebida (advisory → lead → conversa).
-- Retorna a mensagem (null quando ignorada) e se era repetida.
-- ---------------------------------------------------------------------------
create or replace function public.registrar_chamada_perdida(
  p_conexao_id uuid,
  p_telefone text,
  p_externo_id text,
  p_video boolean default false,
  p_criado_em timestamptz default now(),
  p_origem text default 'evento'
)
returns table (mensagem_id uuid, conversa_id uuid, lead_id uuid, duplicada boolean)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_conexao public.conexoes%rowtype;
  v_lead public.leads%rowtype;
  v_conversa uuid;
  v_msg uuid;
  v_criado timestamptz;
  v_ultima timestamptz;
  v_video boolean := coalesce(p_video, false);
  v_origem text := coalesce(p_origem, 'evento');
begin
  if v_origem not in ('evento', 'registro') then
    raise exception 'origem_invalida' using errcode = '22023';
  end if;
  v_criado := case
    when p_criado_em is null then clock_timestamp()
    when abs(extract(epoch from (clock_timestamp() - p_criado_em))) < 120 then clock_timestamp()
    else p_criado_em
  end;
  select * into v_conexao from public.conexoes where id = p_conexao_id;
  if not found then
    raise exception 'conexao_inexistente' using errcode = 'P0002';
  end if;

  perform public.travar_lead(v_conexao.conta_id, p_telefone);
  select * into v_lead from public.leads where conta_id = v_conexao.conta_id and telefone = p_telefone for update;
  if not found then
    return query select null::uuid, null::uuid, null::uuid, false;
    return;
  end if;

  insert into public.conversas (conta_id, lead_id, conexao_id)
    values (v_conexao.conta_id, v_lead.id, v_conexao.id)
    on conflict (lead_id, conexao_id) do nothing;
  select id into v_conversa from public.conversas where lead_id = v_lead.id and conexao_id = v_conexao.id for update;

  select m.id into v_msg from public.mensagens m
   where m.conversa_id = v_conversa
     and m.tipo = 'chamada'
     and (
       (p_externo_id is not null and m.externo_id = p_externo_id)
       or (m.dados ->> 'origem' is distinct from v_origem
           and coalesce((m.dados ->> 'video')::boolean, false) = v_video
           and m.criado_em between v_criado - interval '2 minutes' and v_criado + interval '2 minutes')
     )
   limit 1;
  if v_msg is not null then
    return query select v_msg, v_conversa, v_lead.id, true;
    return;
  end if;
  -- Mesmo externo_id numa mensagem de outro tipo (não deveria acontecer): não duplica a chave da conversa.
  if p_externo_id is not null and exists (
    select 1 from public.mensagens m where m.conversa_id = v_conversa and m.externo_id = p_externo_id
  ) then
    return query select null::uuid, v_conversa, v_lead.id, true;
    return;
  end if;

  insert into public.mensagens (conta_id, conversa_id, direcao, origem, tipo, texto, status, externo_id, criado_em, dados)
  values (v_conexao.conta_id, v_conversa, 'entrada', 'lead', 'chamada', null, 'recebida', p_externo_id, v_criado,
          jsonb_build_object('video', v_video, 'origem', v_origem))
  returning id into v_msg;

  select c.ultima_mensagem_em into v_ultima from public.conversas c where c.id = v_conversa;
  update public.conversas
     set ultima_mensagem_em = greatest(coalesce(ultima_mensagem_em, v_criado), v_criado),
         nao_lidas = nao_lidas + 1
   where id = v_conversa;

  if v_ultima is null or v_criado >= v_ultima then
    insert into public.conversa_previas (conversa_id, conta_id, previa, atualizado_em)
    values (v_conversa, v_conexao.conta_id, public.previa_mensagem('chamada', null), now())
    on conflict (conversa_id) do update set previa = excluded.previa, atualizado_em = excluded.atualizado_em;
  end if;

  update public.leads
     set ultima_mensagem_em = greatest(coalesce(ultima_mensagem_em, v_criado), v_criado)
   where id = v_lead.id;

  return query select v_msg, v_conversa, v_lead.id, false;
end;
$$;

-- ---------------------------------------------------------------------------
-- Apagada e editada pelo WhatsApp: só alteram a mensagem existente (nada de não lida, som, funil ou automação).
-- Só o autor da mensagem apaga ou edita. O autor do evento vem da key de fora da mensagem de protocolo (definida
-- pelo servidor do WhatsApp, não pelo conteúdo que o remetente escreve):
--   * fromMe false (o lead): só mensagem 'entrada' da conversa do telefone dele com a conexão. Sem telefone, recusa.
--   * fromMe true (o celular da empresa): só mensagem 'saida' (da conversa do telefone, quando vem).
--   * fromMe null (autor desconhecido): recusa ('autor_desconhecido'; a API registra em log).
-- A mensagem é procurada pelo externo_id nas conversas da conexão.
-- Retorno: 'ok', 'sem_mudanca' (repetição do webhook, tipo que não se edita), 'nao_encontrada' (fora do CRM, de
-- outra conversa ou de outro autor) ou 'autor_desconhecido'.
-- ---------------------------------------------------------------------------
create or replace function public.mensagem_do_whatsapp(
  p_conexao_id uuid,
  p_externo_id text,
  p_telefone text default null,
  p_from_me boolean default null
)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select m.id
    from public.conexoes x
    join public.mensagens m on m.conta_id = x.conta_id and m.externo_id = p_externo_id
    join public.conversas c on c.id = m.conversa_id and c.conexao_id = x.id
    join public.leads l on l.id = c.lead_id
   where x.id = p_conexao_id
     and p_from_me is not null
     and (p_from_me or p_telefone is not null)
     and (p_telefone is null or l.telefone = p_telefone)
     and m.direcao = case when p_from_me then 'saida' else 'entrada' end::public.mensagem_direcao
   order by m.criado_em desc
   limit 1;
$$;

-- Acha a mensagem e pega a trava do telefone do lead dela (mesma ordem das outras escritas). Null: não achou.
create or replace function public.travar_mensagem_do_whatsapp(
  p_conexao_id uuid,
  p_externo_id text,
  p_telefone text,
  p_from_me boolean
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_conta uuid;
  v_telefone text;
begin
  v_id := public.mensagem_do_whatsapp(p_conexao_id, p_externo_id, p_telefone, p_from_me);
  if v_id is null then
    return null;
  end if;
  select m.conta_id, l.telefone into v_conta, v_telefone
    from public.mensagens m
    join public.conversas c on c.id = m.conversa_id
    join public.leads l on l.id = c.lead_id
   where m.id = v_id;
  perform public.travar_lead(v_conta, v_telefone);
  perform 1 from public.mensagens where id = v_id for update;
  if not found then
    return null;
  end if;
  return v_id;
end;
$$;

-- Prévia da conversa quando a mensagem alterada é a mais recente dela.
create or replace function public.atualizar_previa_se_ultima(p_mensagem_id uuid, p_previa text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_msg public.mensagens%rowtype;
begin
  select * into v_msg from public.mensagens where id = p_mensagem_id;
  if not found then
    return;
  end if;
  if exists (
    select 1 from public.mensagens m
     where m.conversa_id = v_msg.conversa_id and m.id <> v_msg.id
       and (m.criado_em > v_msg.criado_em or (m.criado_em = v_msg.criado_em and m.id > v_msg.id))
  ) then
    return;
  end if;
  insert into public.conversa_previas (conversa_id, conta_id, previa, atualizado_em)
  values (v_msg.conversa_id, v_msg.conta_id, p_previa, now())
  on conflict (conversa_id) do update set previa = excluded.previa, atualizado_em = excluded.atualizado_em;
end;
$$;

create or replace function public.apagar_mensagem_recebida(
  p_conexao_id uuid,
  p_externo_id text,
  p_telefone text default null,
  p_from_me boolean default null,
  p_apagada_em timestamptz default now()
)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not exists (select 1 from public.conexoes where id = p_conexao_id) then
    raise exception 'conexao_inexistente' using errcode = 'P0002';
  end if;
  if p_from_me is null or (not p_from_me and p_telefone is null) then
    return 'autor_desconhecido';
  end if;
  v_id := public.travar_mensagem_do_whatsapp(p_conexao_id, p_externo_id, p_telefone, p_from_me);
  if v_id is null then
    return 'nao_encontrada';
  end if;
  update public.mensagens
     set apagada_em = coalesce(p_apagada_em, now())
   where id = v_id and apagada_em is null;
  if not found then
    return 'sem_mudanca';
  end if;
  perform public.atualizar_previa_se_ultima(v_id, '🚫 Mensagem apagada');
  return 'ok';
end;
$$;

-- Edição: o texto (ou a legenda) novo entra em texto; o de antes vai para texto_anterior. Só texto e legendas de
-- imagem, vídeo e documento se editam no WhatsApp. Mensagem já apagada não muda.
-- Mensagem de saída assinada editada no celular: o texto chega com o prefixo "*{assinatura}:*\n" (texto_assinado),
-- e o banco guarda o texto sem ele (como no envio).
create or replace function public.editar_mensagem_recebida(
  p_conexao_id uuid,
  p_externo_id text,
  p_texto text,
  p_telefone text default null,
  p_from_me boolean default null,
  p_editada_em timestamptz default now()
)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_msg public.mensagens%rowtype;
  v_texto text := left(p_texto, 10000);
  v_prefixo text;
begin
  if v_texto is null or length(trim(v_texto)) = 0 then
    raise exception 'texto_invalido' using errcode = '22023';
  end if;
  if not exists (select 1 from public.conexoes where id = p_conexao_id) then
    raise exception 'conexao_inexistente' using errcode = 'P0002';
  end if;
  if p_from_me is null or (not p_from_me and p_telefone is null) then
    return 'autor_desconhecido';
  end if;
  v_id := public.travar_mensagem_do_whatsapp(p_conexao_id, p_externo_id, p_telefone, p_from_me);
  if v_id is null then
    return 'nao_encontrada';
  end if;
  select * into v_msg from public.mensagens where id = v_id;
  if v_msg.tipo not in ('texto', 'imagem', 'video', 'documento') or v_msg.apagada_em is not null then
    return 'sem_mudanca';
  end if;
  if v_msg.direcao = 'saida' and v_msg.assinatura is not null then
    v_prefixo := public.texto_assinado(v_msg.assinatura, null);
    if v_texto = v_prefixo then
      -- Legenda apagada, ficou só a assinatura. Texto sem conteúdo não existe: mantém o que está.
      v_texto := case when v_msg.tipo = 'texto' then v_msg.texto else null end;
    elsif left(v_texto, length(v_prefixo) + 1) = v_prefixo || chr(10) then
      v_texto := substr(v_texto, length(v_prefixo) + 2);
    end if;
  end if;
  if v_msg.texto is not distinct from v_texto then
    return 'sem_mudanca';
  end if;
  update public.mensagens
     set texto_anterior = left(v_msg.texto, 10000),
         texto = v_texto,
         editada_em = coalesce(p_editada_em, now())
   where id = v_id;
  perform public.atualizar_previa_se_ultima(v_id, public.previa_mensagem(v_msg.tipo, v_texto));
  return 'ok';
end;
$$;

revoke execute on function public.registrar_chamada_perdida(uuid, text, text, boolean, timestamptz, text)
  from public, anon, authenticated;
revoke execute on function public.mensagem_do_whatsapp(uuid, text, text, boolean) from public, anon, authenticated;
revoke execute on function public.travar_mensagem_do_whatsapp(uuid, text, text, boolean) from public, anon, authenticated;
revoke execute on function public.atualizar_previa_se_ultima(uuid, text) from public, anon, authenticated;
revoke execute on function public.apagar_mensagem_recebida(uuid, text, text, boolean, timestamptz)
  from public, anon, authenticated;
revoke execute on function public.editar_mensagem_recebida(uuid, text, text, text, boolean, timestamptz)
  from public, anon, authenticated;
grant execute on function public.registrar_chamada_perdida(uuid, text, text, boolean, timestamptz, text) to service_role;
grant execute on function public.mensagem_do_whatsapp(uuid, text, text, boolean) to service_role;
grant execute on function public.travar_mensagem_do_whatsapp(uuid, text, text, boolean) to service_role;
grant execute on function public.atualizar_previa_se_ultima(uuid, text) to service_role;
grant execute on function public.apagar_mensagem_recebida(uuid, text, text, boolean, timestamptz) to service_role;
grant execute on function public.editar_mensagem_recebida(uuid, text, text, text, boolean, timestamptz) to service_role;

-- ---------------------------------------------------------------------------
-- Figurinhas favoritas (estrela compartilhada pela equipe da empresa)
-- O arquivo é uma cópia em {conta_id}/figurinhas/{sha256}.webp: não depende da conversa de onde veio (nem da
-- visibilidade dela) e a mesma figurinha vira uma favorita só.
-- ---------------------------------------------------------------------------
create table public.figurinhas_favoritas (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.contas (id) on delete cascade,
  midia_path text not null,
  criada_por uuid references auth.users (id) on delete set null,
  criada_em timestamptz not null default now(),
  unique (conta_id, midia_path),
  constraint figurinhas_favoritas_caminho check (
    midia_path ~ '^[0-9a-f-]{36}/figurinhas/[0-9a-f]{64}\.webp$'
    and split_part(midia_path, '/', 1) = conta_id::text
  )
);
create index figurinhas_favoritas_criada_por_idx on public.figurinhas_favoritas (criada_por) where criada_por is not null;

revoke all on public.figurinhas_favoritas from anon, authenticated;
grant select on public.figurinhas_favoritas to authenticated;
grant all on public.figurinhas_favoritas to service_role;
alter table public.figurinhas_favoritas enable row level security;

create policy figurinhas_favoritas_select on public.figurinhas_favoritas for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and (select public.tenho_permissao('mensagens.ver'))
  );

-- A estrela muda para a equipe toda ao vivo. DELETE chega só com a chave (limitação conhecida, fundação): o web
-- relê a lista em qualquer evento.
alter publication supabase_realtime add table public.figurinhas_favoritas;

commit;
