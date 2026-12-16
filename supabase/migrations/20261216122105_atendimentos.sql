-- Fechar conversas: atendimento #N, situação da conversa e eventos (docs/plano-fechar-conversas.md, "Atendimento").
--   * conversas.situacao ('aberta' | 'em_espera' | 'finalizada' | 'arquivada'), espera_ate (só em espera) e
--     atendimento_id (atendimento atual).
--   * Colunas desnormalizadas para as abas serem filtro de coluna (o front conta com count head por aba):
--       em_automacao     execução 'ativa'/'esperando' com esta conversa de contexto (trigger em automacao_execucoes);
--       com_falha        a última saída de origem crm/automacao da conversa está 'falhou' (trigger em mensagens);
--       aguardando_desde criado_em da mensagem mais antiga do lead ainda sem resposta (trigger em mensagens). Zera
--                        com saída crm, celular ou automacao (fora_horario não conta). Só é preenchida com a conversa
--                        aberta ou em espera, e zera ao finalizar e ao arquivar: a espera é do atendimento.
--   * atendimentos: numero por conta (atendimento_contadores, linha travada ao numerar), aberto/finalizado por quem
--     (null = automação/sistema). Toda conversa nova abre o #N no trigger de insert; backfill: um atendimento aberto
--     por conversa existente, numerado por conversas.criado_em, id.
--   * conversa_eventos: histórico (iniciado, finalizado, espera, retomada, arquivada, desarquivada, atendente
--     alterado, reaberto). Leitura: quem vê a conversa. Realtime.
--   * Transições (service role): finalizar_atendimento, desfazer_finalizacao, colocar_em_espera, retomar_atendimento,
--     reabrir_atendimento, arquivar_conversa, desarquivar_conversa, finalizar_atendimentos_em_massa,
--     encerrar_esperas_vencidas e o nó automacao_finalizar_atendimento.
--   * registrar_mensagem_recebida, registrar_mensagem_enviada (ganha p_agendada), registrar_chamada_perdida,
--     periodo_resposta_fora_horario, automacao_evento_mensagem, atribuir_responsavel_conversa (ganha p_autor_id),
--     automacao_definir_responsavel e automacao_rodizio passam a respeitar a situação e a gravar eventos.
--   * conversas.ultimo_responsavel_id (gravado ao finalizar e ao arquivar): finalizada/arquivada sem responsável
--     sai da fila do número e fica visível só a ele e a quem vê todas. pode_ver_conversa, pode_ver_lead,
--     membro_ve_conversa e a policy conversas_select são recriadas com essa regra.
--
-- Ordem de travas, sem exceção: travar_lead (advisory) → leads → conversas → mensagens / automacao_execucoes.
-- Os triggers de com_falha (mensagens) e em_automacao (automacao_execucoes) atualizam a conversa depois da linha
-- da mensagem ou da execução; por isso quem muda status de mensagem ou de execução trava antes a conversa:
--   * confirmar_envio, falhar_envio e atualizar_status_mensagem (recriadas aqui): advisory → lead → conversa →
--     mensagem;
--   * parar_execucao, automacao_avancar (status final), automacao_soltar_lease, consumo de eventos e
--     excluir_negocio (recriadas aqui): advisory → lead → conversas do lead → execução;
--   * excluir_automacao (muitos leads de uma vez): leads por telefone → conversas por id → execuções, sem a advisory
--     (uma por lead estouraria a tabela de locks num fluxo com milhares de execuções; a linha do lead já serializa
--     com quem segura a advisory, porque todos pegam a linha do lead logo depois dela).
-- Funções que travam várias conversas (finalizar_atendimentos_em_massa, encerrar_esperas_vencidas) seguem a
-- mesma ordem do consumo de eventos e de excluir_automacao: conta, telefone do lead, id da conversa.
--
-- Transação explícita com locks antes do DDL, na ordem do webhook (contas, leads, conversas, mensagens…). Só
-- conversas leva access exclusive (ganha colunas); nas outras, share row exclusive basta para create trigger e FK.
-- Se abortar, basta reaplicar.
begin;
set local lock_timeout = '5s';
lock table public.contas, public.leads in share row exclusive mode;
lock table public.conversas in access exclusive mode;
lock table public.mensagens, public.automacao_execucoes, public.membros, public.mensagens_agendadas
  in share row exclusive mode;

-- ---------------------------------------------------------------------------
-- Tipos
-- ---------------------------------------------------------------------------
create type public.conversa_situacao as enum ('aberta', 'em_espera', 'finalizada', 'arquivada');
create type public.conversa_evento_tipo as enum (
  'atendimento_iniciado',
  'atendimento_finalizado',
  'espera_iniciada',
  'espera_encerrada',
  'retomada',
  'arquivada',
  'desarquivada',
  'atendente_alterado',
  'reaberto'
);

-- ---------------------------------------------------------------------------
-- Atendimentos
-- ---------------------------------------------------------------------------
-- Último número dado por conta. Sem policy nem grant ao front: só abrir_atendimento lê e grava.
create table public.atendimento_contadores (
  conta_id uuid primary key references public.contas (id) on delete cascade,
  ultimo bigint not null default 0 check (ultimo >= 0)
);

create table public.atendimentos (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null,
  conversa_id uuid not null,
  numero bigint not null check (numero >= 1),
  aberto_em timestamptz not null default now(),
  -- Membro que abriu (reabrir, envio do atendente, iniciar conversa); null = lead, celular ou sistema.
  aberto_por uuid,
  finalizado_em timestamptz,
  -- Membro que finalizou; null com finalizado_em = automação ou sistema.
  finalizado_por uuid,
  unique (conta_id, numero),
  unique (id, conta_id),
  unique (id, conversa_id),
  foreign key (conversa_id, conta_id) references public.conversas (id, conta_id) on delete cascade,
  foreign key (conta_id, aberto_por) references public.membros (conta_id, usuario_id) on delete set null (aberto_por),
  foreign key (conta_id, finalizado_por) references public.membros (conta_id, usuario_id) on delete set null (finalizado_por),
  constraint atendimentos_finalizado_por_sem_data check (finalizado_por is null or finalizado_em is not null)
);
create index atendimentos_conversa_idx on public.atendimentos (conversa_id, aberto_em desc);
create index atendimentos_aberto_por_idx on public.atendimentos (aberto_por) where aberto_por is not null;
create index atendimentos_finalizado_por_idx on public.atendimentos (finalizado_por) where finalizado_por is not null;

comment on table public.atendimentos is
  'Atendimento #N de uma conversa. Abre quando a conversa nasce ou é reaberta; finaliza ao finalizar ou arquivar. numero é sequência por conta (atendimento_contadores).';

-- ---------------------------------------------------------------------------
-- Colunas novas em conversas
-- ---------------------------------------------------------------------------
alter table public.conversas
  add column situacao public.conversa_situacao not null default 'aberta',
  add column espera_ate timestamptz,
  add column atendimento_id uuid,
  add column em_automacao boolean not null default false,
  add column com_falha boolean not null default false,
  add column aguardando_desde timestamptz,
  add column ultimo_responsavel_id uuid,
  add constraint conversas_espera_ate_so_em_espera check (espera_ate is null or situacao = 'em_espera'),
  -- O atendimento atual é sempre desta conversa (e, por ela, da mesma conta).
  add constraint conversas_atendimento_fk foreign key (atendimento_id, id)
    references public.atendimentos (id, conversa_id) on delete set null (atendimento_id),
  add constraint conversas_ultimo_responsavel_fk foreign key (conta_id, ultimo_responsavel_id)
    references public.membros (conta_id, usuario_id) on delete set null (ultimo_responsavel_id);

comment on column public.conversas.situacao is
  'aberta | em_espera | finalizada | arquivada. Muda só pelas funções de transição e pelas de mensagem (lead escrevendo, envio do atendente, eco do celular).';
comment on column public.conversas.em_automacao is
  'Há execução de automação ativa/esperando com esta conversa de contexto. Mantida pelo trigger em automacao_execucoes.';
comment on column public.conversas.com_falha is
  'A última mensagem de saída de origem crm/automacao está com status falhou. Mantida pelo trigger em mensagens.';
comment on column public.conversas.ultimo_responsavel_id is
  'Responsável no momento em que a conversa foi finalizada ou arquivada (sem responsável naquele momento: quem finalizou ou arquivou; sem usuário, como na automação, mantém o anterior). Finalizada/arquivada sem responsável só é visível a ele e a quem vê todas.';
comment on column public.conversas.aguardando_desde is
  'criado_em da mensagem mais antiga do lead ainda sem resposta (crm, celular ou automacao). Null ao finalizar e ao arquivar.';

-- Abas: situação + ordem da lista; "Com falha" e "Em espera" com índice parcial.
create index conversas_conta_situacao_idx on public.conversas (conta_id, situacao, ultima_mensagem_em desc nulls last);
create index conversas_conta_falha_idx on public.conversas (conta_id, ultima_mensagem_em desc nulls last) where com_falha;
create index conversas_espera_vencida_idx on public.conversas (espera_ate) where situacao = 'em_espera' and espera_ate is not null;
create index conversas_atendimento_idx on public.conversas (atendimento_id) where atendimento_id is not null;
create index conversas_ultimo_responsavel_idx on public.conversas (ultimo_responsavel_id) where ultimo_responsavel_id is not null;

-- ---------------------------------------------------------------------------
-- Eventos da conversa
-- ---------------------------------------------------------------------------
create table public.conversa_eventos (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null,
  conversa_id uuid not null,
  lead_id uuid not null,
  atendimento_id uuid,
  tipo public.conversa_evento_tipo not null,
  -- Membro que fez; null = lead, celular, automação ou sistema.
  usuario_id uuid,
  -- numero, espera_ate, responsavel_de/para, responsavel_anterior, motivo ('prazo' | 'lead_escreveu' | 'atendente'
  -- | 'celular' | 'automacao' | ...).
  dados jsonb not null default '{}'::jsonb,
  -- clock_timestamp: eventos da mesma transação (finalizar + arquivar) ficam na ordem em que aconteceram.
  criado_em timestamptz not null default clock_timestamp(),
  foreign key (conversa_id, conta_id) references public.conversas (id, conta_id) on delete cascade,
  foreign key (lead_id, conta_id) references public.leads (id, conta_id) on delete cascade,
  foreign key (atendimento_id, conta_id) references public.atendimentos (id, conta_id) on delete set null (atendimento_id),
  foreign key (conta_id, usuario_id) references public.membros (conta_id, usuario_id) on delete set null (usuario_id)
);
create index conversa_eventos_conversa_idx on public.conversa_eventos (conversa_id, criado_em);
create index conversa_eventos_lead_idx on public.conversa_eventos (lead_id, criado_em);
create index conversa_eventos_atendimento_idx on public.conversa_eventos (atendimento_id) where atendimento_id is not null;
create index conversa_eventos_usuario_idx on public.conversa_eventos (usuario_id) where usuario_id is not null;

comment on table public.conversa_eventos is
  'Histórico de atendimento da conversa (timeline da ficha e pílulas do chat). Só as funções do banco gravam.';

-- ---------------------------------------------------------------------------
-- Funções internas
-- ---------------------------------------------------------------------------

-- Grava um evento com o lead e o atendimento atual da conversa (lidos agora, depois das mudanças do chamador).
create or replace function public.conversa_registrar_evento(
  p_conversa_id uuid,
  p_tipo public.conversa_evento_tipo,
  p_usuario_id uuid default null,
  p_dados jsonb default '{}'::jsonb
)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.conversa_eventos (conta_id, conversa_id, lead_id, atendimento_id, tipo, usuario_id, dados)
  select c.conta_id, c.id, c.lead_id, c.atendimento_id, p_tipo, p_usuario_id, coalesce(p_dados, '{}'::jsonb)
    from public.conversas c
   where c.id = p_conversa_id;
end;
$$;

-- Trava na ordem do repo (advisory do telefone → lead → conversa) e devolve a conversa travada.
-- Erro: conversa_inexistente (P0002), também para conversa de outra conta.
create or replace function public.conversa_travar(p_conta_id uuid, p_conversa_id uuid)
returns public.conversas
language plpgsql security definer set search_path = ''
as $$
declare
  v_telefone text;
  v_conversa public.conversas%rowtype;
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
  return v_conversa;
end;
$$;

-- Abre o próximo atendimento da conta na conversa: numera (linha do contador travada até o fim da transação),
-- grava, aponta conversas.atendimento_id, deixa a conversa 'aberta' (sem prazo de espera) e grava o evento
-- atendimento_iniciado. Não mexe no responsável (cada chamador decide). O chamador já travou a conversa.
create or replace function public.abrir_atendimento(
  p_conta_id uuid,
  p_conversa_id uuid,
  p_usuario_id uuid,
  p_motivo text default null
)
returns public.atendimentos
language plpgsql security definer set search_path = ''
as $$
declare
  v_numero bigint;
  v_at public.atendimentos%rowtype;
begin
  insert into public.atendimento_contadores as c (conta_id, ultimo) values (p_conta_id, 1)
  on conflict (conta_id) do update set ultimo = c.ultimo + 1
  returning c.ultimo into v_numero;

  insert into public.atendimentos (conta_id, conversa_id, numero, aberto_por)
  values (p_conta_id, p_conversa_id, v_numero, p_usuario_id)
  returning * into v_at;

  update public.conversas c
     set atendimento_id = v_at.id, situacao = 'aberta', espera_ate = null
   where c.id = p_conversa_id and c.conta_id = p_conta_id;

  perform public.conversa_registrar_evento(p_conversa_id, 'atendimento_iniciado', p_usuario_id,
    jsonb_strip_nulls(jsonb_build_object('numero', v_numero, 'motivo', p_motivo)));
  return v_at;
end;
$$;

-- Fecha o atendimento atual e deixa a conversa 'finalizada' (sem responsável, sem não lidas, sem espera).
-- O chamador já travou a conversa e conferiu a situação. Devolve o atendimento, o número e o responsável anterior.
create or replace function public.conversa_finalizar(p_conversa_id uuid, p_usuario_id uuid)
returns table (atendimento_id uuid, numero bigint, responsavel_anterior uuid)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_conversa public.conversas%rowtype;
  v_numero bigint;
begin
  select * into v_conversa from public.conversas c where c.id = p_conversa_id;
  update public.atendimentos a
     set finalizado_em = now(), finalizado_por = p_usuario_id
   where a.id = v_conversa.atendimento_id and a.finalizado_em is null;
  select a.numero into v_numero from public.atendimentos a where a.id = v_conversa.atendimento_id;

  update public.conversas c
     set situacao = 'finalizada', responsavel_id = null, nao_lidas = 0, espera_ate = null, aguardando_desde = null,
         ultimo_responsavel_id = coalesce(c.responsavel_id, p_usuario_id, c.ultimo_responsavel_id)
   where c.id = v_conversa.id;

  -- responsavel_anterior sempre presente (null = estava na fila): é dele que desfazer_finalizacao lê.
  perform public.conversa_registrar_evento(v_conversa.id, 'atendimento_finalizado', p_usuario_id,
    jsonb_strip_nulls(jsonb_build_object('numero', v_numero))
      || jsonb_build_object('responsavel_anterior', v_conversa.responsavel_id));
  return query select v_conversa.atendimento_id, v_numero, v_conversa.responsavel_id;
end;
$$;

-- Mensagem do lead mais antiga ainda sem resposta (saída crm, celular ou automacao depois dela). Usada no backfill
-- e ao desfazer a finalização.
create or replace function public.conversa_aguardando_desde(p_conversa_id uuid)
returns timestamptz
language sql stable security definer set search_path = ''
as $$
  select min(m.criado_em)
    from public.mensagens m
   where m.conversa_id = p_conversa_id
     and m.direcao = 'entrada'
     and m.origem = 'lead'
     and m.criado_em > coalesce((
       select max(r.criado_em) from public.mensagens r
        where r.conversa_id = p_conversa_id
          and r.direcao = 'saida'
          and r.origem in ('crm', 'celular', 'automacao')
     ), '-infinity'::timestamptz);
$$;

create or replace function public.conversa_recalcular_com_falha(p_conversa_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_falha boolean;
begin
  select coalesce((
    select m.status = 'falhou'
      from public.mensagens m
     where m.conversa_id = p_conversa_id
       and m.direcao = 'saida'
       and m.origem in ('crm', 'automacao')
     order by m.criado_em desc, m.id desc
     limit 1
  ), false) into v_falha;
  update public.conversas c set com_falha = v_falha
   where c.id = p_conversa_id and c.com_falha is distinct from v_falha;
end;
$$;

create or replace function public.conversa_recalcular_em_automacao(p_conversa_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_ativa boolean;
begin
  v_ativa := exists (
    select 1 from public.automacao_execucoes e
     where e.conversa_id = p_conversa_id and e.status in ('ativa', 'esperando')
  );
  update public.conversas c set em_automacao = v_ativa
   where c.id = p_conversa_id and c.em_automacao is distinct from v_ativa;
end;
$$;

-- ---------------------------------------------------------------------------
-- Backfill (antes dos triggers): um atendimento aberto por conversa, numerado por criado_em, id em cada conta.
-- ---------------------------------------------------------------------------
insert into public.atendimentos (conta_id, conversa_id, numero, aberto_em, aberto_por)
select c.conta_id, c.id,
       row_number() over (partition by c.conta_id order by c.criado_em, c.id),
       c.criado_em, null
  from public.conversas c;

insert into public.atendimento_contadores (conta_id, ultimo)
select a.conta_id, max(a.numero) from public.atendimentos a group by a.conta_id;

update public.conversas c
   set atendimento_id = a.id,
       situacao = 'aberta',
       em_automacao = exists (
         select 1 from public.automacao_execucoes e
          where e.conversa_id = c.id and e.status in ('ativa', 'esperando')
       ),
       com_falha = coalesce((
         select m.status = 'falhou' from public.mensagens m
          where m.conversa_id = c.id and m.direcao = 'saida' and m.origem in ('crm', 'automacao')
          order by m.criado_em desc, m.id desc
          limit 1
       ), false),
       aguardando_desde = public.conversa_aguardando_desde(c.id)
  from public.atendimentos a
 where a.conversa_id = c.id;

insert into public.conversa_eventos (conta_id, conversa_id, lead_id, atendimento_id, tipo, usuario_id, dados, criado_em)
select c.conta_id, c.id, c.lead_id, a.id, 'atendimento_iniciado', null,
       jsonb_build_object('numero', a.numero, 'motivo', 'migracao'), a.aberto_em
  from public.conversas c join public.atendimentos a on a.id = c.atendimento_id;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- Conversa nova (mensagem recebida, iniciar conversa, chamada perdida…) abre o atendimento #N.
-- aberto_por = responsável com que a conversa nasceu (iniciar_conversa), ou null.
create or replace function public.conversas_abrir_atendimento()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.abrir_atendimento(new.conta_id, new.id, new.responsavel_id);
  return null;
end;
$$;
create trigger conversas_abrir_atendimento
  after insert on public.conversas
  for each row execute function public.conversas_abrir_atendimento();

-- com_falha (saídas crm/automacao: insert e mudança de status) e aguardando_desde (insert).
create or replace function public.mensagens_atualizar_conversa()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.direcao = 'saida' and new.origem in ('crm', 'automacao') then
    perform public.conversa_recalcular_com_falha(new.conversa_id);
  end if;
  if tg_op = 'INSERT' then
    if new.direcao = 'entrada' and new.origem = 'lead' then
      update public.conversas c set aguardando_desde = new.criado_em
       where c.id = new.conversa_id and c.aguardando_desde is null and c.situacao in ('aberta', 'em_espera');
    elsif new.direcao = 'saida' and new.origem in ('crm', 'celular', 'automacao') then
      update public.conversas c set aguardando_desde = null
       where c.id = new.conversa_id and c.aguardando_desde is not null;
    end if;
  end if;
  return null;
end;
$$;
create trigger mensagens_atualizar_conversa_insert
  after insert on public.mensagens
  for each row
  when (
    (new.direcao = 'entrada' and new.origem = 'lead')
    or (new.direcao = 'saida' and new.origem in ('crm', 'celular', 'automacao'))
  )
  execute function public.mensagens_atualizar_conversa();
create trigger mensagens_atualizar_conversa_status
  after update of status on public.mensagens
  for each row
  when (new.direcao = 'saida' and new.origem in ('crm', 'automacao') and old.status is distinct from new.status)
  execute function public.mensagens_atualizar_conversa();

-- em_automacao: só quando a execução entra ou sai de ativa/esperando, ou troca de conversa.
create or replace function public.automacao_execucoes_em_automacao()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.conversa_id is not null then
    perform public.conversa_recalcular_em_automacao(old.conversa_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.conversa_id is not null
     and (tg_op = 'INSERT' or new.conversa_id is distinct from old.conversa_id) then
    perform public.conversa_recalcular_em_automacao(new.conversa_id);
  end if;
  return null;
end;
$$;
create trigger automacao_execucoes_em_automacao_insert
  after insert on public.automacao_execucoes
  for each row when (new.conversa_id is not null and new.status in ('ativa', 'esperando'))
  execute function public.automacao_execucoes_em_automacao();
create trigger automacao_execucoes_em_automacao_update
  after update of status, conversa_id on public.automacao_execucoes
  for each row
  when (
    old.conversa_id is distinct from new.conversa_id
    or (old.status in ('ativa', 'esperando')) is distinct from (new.status in ('ativa', 'esperando'))
  )
  execute function public.automacao_execucoes_em_automacao();
create trigger automacao_execucoes_em_automacao_delete
  after delete on public.automacao_execucoes
  for each row when (old.conversa_id is not null and old.status in ('ativa', 'esperando'))
  execute function public.automacao_execucoes_em_automacao();

-- Gatilho "mensagem recebida": conversa arquivada não dispara automação.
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
  where c.id = new.conversa_id
    and c.situacao <> 'arquivada';
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Transições (API, service role). Todas travam advisory → lead → conversa e conferem a conta.
-- Erros: conversa_inexistente (P0002), situacao_invalida (55000), prazo_invalido (22023),
--        desfazer_expirado (55000), limite_excedido (22023).
-- ---------------------------------------------------------------------------

-- aberta | em_espera → finalizada. Devolve o atendimento, o número e o responsável anterior (para o Desfazer).
create or replace function public.finalizar_atendimento(p_conta_id uuid, p_conversa_id uuid, p_usuario_id uuid)
returns table (atendimento_id uuid, numero bigint, responsavel_anterior uuid)
language plpgsql security definer set search_path = ''
as $$
declare
  v_conversa public.conversas%rowtype;
begin
  v_conversa := public.conversa_travar(p_conta_id, p_conversa_id);
  if v_conversa.situacao not in ('aberta', 'em_espera') then
    raise exception 'situacao_invalida' using errcode = '55000';
  end if;
  return query select * from public.conversa_finalizar(v_conversa.id, p_usuario_id);
end;
$$;

-- Desfazer (toast de 5 s; o banco aceita até 60 s): reabre o MESMO atendimento com o responsável anterior.
-- Só se a conversa continua finalizada naquele atendimento. O responsável anterior vem do evento
-- atendimento_finalizado deste atendimento (nunca do cliente); se não é mais membro, fica null.
create or replace function public.desfazer_finalizacao(
  p_conta_id uuid,
  p_conversa_id uuid,
  p_usuario_id uuid,
  p_atendimento_id uuid
)
returns table (atendimento_id uuid, numero bigint)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_conversa public.conversas%rowtype;
  v_at public.atendimentos%rowtype;
  v_anterior uuid;
  v_resp uuid;
begin
  v_conversa := public.conversa_travar(p_conta_id, p_conversa_id);
  if v_conversa.situacao <> 'finalizada' or v_conversa.atendimento_id is distinct from p_atendimento_id then
    raise exception 'situacao_invalida' using errcode = '55000';
  end if;
  select * into v_at from public.atendimentos a where a.id = p_atendimento_id and a.conta_id = p_conta_id;
  if v_at.finalizado_em is null or v_at.finalizado_em < now() - interval '60 seconds' then
    raise exception 'desfazer_expirado' using errcode = '55000';
  end if;
  -- Só quem finalizou desfaz (ou acesso total, que também desfaz a finalização feita por automação).
  if v_at.finalizado_por is distinct from p_usuario_id
     and not coalesce((select g.acesso_total from public.cargo_do_membro(p_conta_id, p_usuario_id) g), false) then
    raise exception 'sem_permissao' using errcode = '42501';
  end if;

  select nullif(e.dados ->> 'responsavel_anterior', '')::uuid into v_anterior
    from public.conversa_eventos e
   where e.conversa_id = v_conversa.id and e.atendimento_id = v_at.id and e.tipo = 'atendimento_finalizado'
   order by e.criado_em desc, e.id desc
   limit 1;
  select m.usuario_id into v_resp from public.membros m
   where m.conta_id = p_conta_id and m.usuario_id = v_anterior;

  update public.atendimentos a set finalizado_em = null, finalizado_por = null where a.id = v_at.id;
  update public.conversas c
     set situacao = 'aberta', responsavel_id = v_resp, aguardando_desde = public.conversa_aguardando_desde(c.id)
   where c.id = v_conversa.id;

  perform public.conversa_registrar_evento(v_conversa.id, 'reaberto', p_usuario_id,
    jsonb_strip_nulls(jsonb_build_object('numero', v_at.numero, 'responsavel_id', v_resp, 'motivo', 'desfazer')));
  return query select v_at.id, v_at.numero;
end;
$$;

-- aberta → em_espera, ou troca o prazo de quem já está em espera. p_ate: null (sem prazo) ou no futuro, até 1 ano.
create or replace function public.colocar_em_espera(
  p_conta_id uuid,
  p_conversa_id uuid,
  p_usuario_id uuid,
  p_ate timestamptz default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_conversa public.conversas%rowtype;
begin
  if p_ate is not null and (p_ate <= now() or p_ate > now() + interval '1 year') then
    raise exception 'prazo_invalido' using errcode = '22023';
  end if;
  v_conversa := public.conversa_travar(p_conta_id, p_conversa_id);
  if v_conversa.situacao not in ('aberta', 'em_espera') then
    raise exception 'situacao_invalida' using errcode = '55000';
  end if;
  update public.conversas c set situacao = 'em_espera', espera_ate = p_ate where c.id = v_conversa.id;
  perform public.conversa_registrar_evento(v_conversa.id, 'espera_iniciada', p_usuario_id,
    jsonb_build_object('espera_ate', p_ate, 'atualizada', v_conversa.situacao = 'em_espera'));
end;
$$;

-- em_espera → aberta (o atendente retomou). Mesmo atendimento e responsável.
create or replace function public.retomar_atendimento(p_conta_id uuid, p_conversa_id uuid, p_usuario_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_conversa public.conversas%rowtype;
begin
  v_conversa := public.conversa_travar(p_conta_id, p_conversa_id);
  if v_conversa.situacao <> 'em_espera' then
    raise exception 'situacao_invalida' using errcode = '55000';
  end if;
  update public.conversas c set situacao = 'aberta', espera_ate = null where c.id = v_conversa.id;
  perform public.conversa_registrar_evento(v_conversa.id, 'retomada', p_usuario_id,
    jsonb_build_object('motivo', 'atendente'));
end;
$$;

-- finalizada → atendimento novo, aberta, com quem reabriu como responsável.
create or replace function public.reabrir_atendimento(p_conta_id uuid, p_conversa_id uuid, p_usuario_id uuid)
returns table (atendimento_id uuid, numero bigint)
language plpgsql security definer set search_path = ''
as $$
declare
  v_conversa public.conversas%rowtype;
  v_at public.atendimentos%rowtype;
begin
  v_conversa := public.conversa_travar(p_conta_id, p_conversa_id);
  if v_conversa.situacao <> 'finalizada' then
    raise exception 'situacao_invalida' using errcode = '55000';
  end if;
  v_at := public.abrir_atendimento(p_conta_id, v_conversa.id, p_usuario_id, 'reaberto');
  update public.conversas c set responsavel_id = p_usuario_id where c.id = v_conversa.id;
  return query select v_at.id, v_at.numero;
end;
$$;

-- aberta | em_espera | finalizada → arquivada. Atendimento aberto é finalizado (evento atendimento_finalizado);
-- sem responsável, não lidas, espera nem aguardando. Agendadas pendentes da conversa são canceladas
-- (erro 'conversa_arquivada'); devolve os ids delas (a API remove a mídia).
create or replace function public.arquivar_conversa(p_conta_id uuid, p_conversa_id uuid, p_usuario_id uuid)
returns table (atendimento_id uuid, numero bigint, agendadas_canceladas uuid[])
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_conversa public.conversas%rowtype;
  v_numero bigint;
  v_canceladas uuid[];
begin
  v_conversa := public.conversa_travar(p_conta_id, p_conversa_id);
  if v_conversa.situacao = 'arquivada' then
    raise exception 'situacao_invalida' using errcode = '55000';
  end if;
  if v_conversa.situacao in ('aberta', 'em_espera') then
    select f.numero into v_numero from public.conversa_finalizar(v_conversa.id, p_usuario_id) f;
  else
    select a.numero into v_numero from public.atendimentos a where a.id = v_conversa.atendimento_id;
  end if;

  update public.conversas c
     set situacao = 'arquivada', responsavel_id = null, nao_lidas = 0, espera_ate = null, aguardando_desde = null,
         ultimo_responsavel_id = coalesce(c.ultimo_responsavel_id, p_usuario_id)
   where c.id = v_conversa.id;

  with canceladas as (
    update public.mensagens_agendadas a
       set status = 'cancelada', erro = 'conversa_arquivada'
     where a.conversa_id = v_conversa.id and a.conta_id = p_conta_id and a.status = 'pendente'
    returning a.id
  )
  select coalesce(array_agg(x.id), '{}') into v_canceladas from canceladas x;

  perform public.conversa_registrar_evento(v_conversa.id, 'arquivada', p_usuario_id,
    jsonb_strip_nulls(jsonb_build_object('numero', v_numero, 'agendadas_canceladas', cardinality(v_canceladas))));
  return query select v_conversa.atendimento_id, v_numero, v_canceladas;
end;
$$;

-- arquivada → finalizada.
create or replace function public.desarquivar_conversa(p_conta_id uuid, p_conversa_id uuid, p_usuario_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_conversa public.conversas%rowtype;
begin
  v_conversa := public.conversa_travar(p_conta_id, p_conversa_id);
  if v_conversa.situacao <> 'arquivada' then
    raise exception 'situacao_invalida' using errcode = '55000';
  end if;
  update public.conversas c set situacao = 'finalizada' where c.id = v_conversa.id;
  perform public.conversa_registrar_evento(v_conversa.id, 'desarquivada', p_usuario_id, '{}'::jsonb);
end;
$$;

-- "Finalizar todas desta aba": finaliza as conversas abertas/em espera da lista (as outras e as de outra conta são
-- ignoradas). Até 1000 ids por chamada (a API divide). Devolve quantas finalizou.
-- Trava na ordem telefone do lead, id da conversa (a mesma do consumo de eventos e de excluir_automacao).
create or replace function public.finalizar_atendimentos_em_massa(p_conta_id uuid, p_usuario_id uuid, p_conversa_ids uuid[])
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_cand record;
  v_conversa public.conversas%rowtype;
  v_total integer := 0;
begin
  if coalesce(cardinality(p_conversa_ids), 0) > 1000 then
    raise exception 'limite_excedido' using errcode = '22023';
  end if;
  for v_cand in
    select c.id, l.telefone from public.conversas c join public.leads l on l.id = c.lead_id
     where c.conta_id = p_conta_id and c.id = any (p_conversa_ids) and c.situacao in ('aberta', 'em_espera')
     order by l.telefone, c.id
  loop
    v_conversa := public.conversa_travar(p_conta_id, v_cand.id);
    if v_conversa.situacao in ('aberta', 'em_espera') then
      perform public.conversa_finalizar(v_conversa.id, p_usuario_id);
      v_total := v_total + 1;
    end if;
  end loop;
  return v_total;
end;
$$;

-- Agendador da API: esperas com prazo vencido voltam para 'aberta' (evento espera_encerrada, motivo 'prazo').
-- Candidatas (as mais vencidas, até p_limite) lidas sem trava; cada uma é travada na ordem do repo e conferida
-- de novo (dois processos não encerram a mesma duas vezes). Entre conversas, a ordem é conta, telefone do lead e
-- id (a mesma do consumo de eventos). Devolve as encerradas (a API avisa o responsável).
create or replace function public.encerrar_esperas_vencidas(p_limite integer default 100, p_agora timestamptz default now())
returns table (conversa_id uuid, conta_id uuid, responsavel_id uuid)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_cand record;
  v_conversa public.conversas%rowtype;
begin
  for v_cand in
    select v.id, v.conta_id
      from (
        select c.id, c.conta_id, c.lead_id from public.conversas c
         where c.situacao = 'em_espera' and c.espera_ate is not null and c.espera_ate <= p_agora
         order by c.espera_ate
         limit greatest(coalesce(p_limite, 0), 0)
      ) v
      join public.leads l on l.id = v.lead_id
     order by v.conta_id, l.telefone, v.id
  loop
    v_conversa := public.conversa_travar(v_cand.conta_id, v_cand.id);
    if v_conversa.situacao = 'em_espera' and v_conversa.espera_ate is not null and v_conversa.espera_ate <= p_agora then
      update public.conversas c set situacao = 'aberta', espera_ate = null where c.id = v_conversa.id;
      perform public.conversa_registrar_evento(v_conversa.id, 'espera_encerrada', null,
        jsonb_build_object('motivo', 'prazo', 'espera_ate', v_conversa.espera_ate));
      return query select v_conversa.id, v_conversa.conta_id, v_conversa.responsavel_id;
    end if;
  end loop;
end;
$$;

-- Nó finalizar_atendimento (mesmo padrão de automacao_definir_responsavel: trava do lead, conversa, lease; passo
-- e avanço na mesma transação). Resultado: ('ok', numero, null) | ('pulado', null, 'atendimento_nao_aberto') |
-- ('erro', null, 'sem_conversa').
create or replace function public.automacao_finalizar_atendimento(
  p_conta_id uuid,
  p_execucao_id uuid,
  p_trava_token uuid,
  p_no_id text,
  p_proximo_no text default null,
  p_lease_segundos integer default 120
)
returns table (status public.automacao_passo_status, numero bigint, detalhe text)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_variable
declare
  v_exec public.automacao_execucoes%rowtype;
  v_conversa public.conversas%rowtype;
  v_status public.automacao_passo_status;
  v_detalhe text;
  v_numero bigint;
begin
  v_exec := public.automacao_travar_lead_da_execucao(p_conta_id, p_execucao_id);
  if v_exec.conversa_id is not null then
    select * into v_conversa from public.conversas c where c.id = v_exec.conversa_id for update;
  end if;
  v_exec := public.automacao_conferir_lease(p_execucao_id, p_trava_token);

  if v_exec.conversa_id is null then
    v_status := 'erro'; v_detalhe := 'sem_conversa';
  elsif v_conversa.situacao not in ('aberta', 'em_espera') then
    v_status := 'pulado'; v_detalhe := 'atendimento_nao_aberto';
  else
    select f.numero into v_numero from public.conversa_finalizar(v_conversa.id, null) f;
    v_status := 'ok';
  end if;

  perform public.automacao_avancar(
    p_execucao_id => p_execucao_id, p_trava_token => p_trava_token, p_proximo_no => p_proximo_no,
    p_status => case when p_proximo_no is null then 'concluida' else 'ativa' end::public.automacao_execucao_status,
    p_lease_segundos => p_lease_segundos,
    p_passo_no_id => p_no_id, p_passo_no_tipo => 'finalizar_atendimento', p_passo_status => v_status,
    p_passo_saida => 'padrao', p_passo_detalhe => coalesce(v_detalhe, v_numero::text));
  return query select v_status, v_numero, v_detalhe;
end;
$$;

-- ---------------------------------------------------------------------------
-- Responsável: evento atendente_alterado quando muda
-- ---------------------------------------------------------------------------

-- Assumir e transferir. Igual a 20261209214704, com p_autor_id (quem fez; vai no evento) no fim, o evento
-- atendente_alterado quando o responsável muda e situacao_invalida (55000) com a conversa finalizada ou arquivada.
-- A versão de 4 argumentos sai (nenhum overload fica).
drop function public.atribuir_responsavel_conversa(uuid, uuid, uuid, boolean);
create or replace function public.atribuir_responsavel_conversa(
  p_conta_id uuid,
  p_conversa_id uuid,
  p_usuario_id uuid,
  p_so_sem_responsavel boolean default false,
  p_autor_id uuid default null
)
returns setof public.conversas
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_antes public.conversas%rowtype;
  v_depois public.conversas%rowtype;
begin
  v_antes := public.conversa_travar(p_conta_id, p_conversa_id);
  -- Finalizada ou arquivada não tem atendente (reabrir primeiro). Em espera troca normalmente.
  if v_antes.situacao in ('finalizada', 'arquivada') then
    raise exception 'situacao_invalida' using errcode = '55000';
  end if;

  update public.conversas c
     set responsavel_id = p_usuario_id
   where c.id = p_conversa_id
     and c.conta_id = p_conta_id
     and (not p_so_sem_responsavel or c.responsavel_id is null)
  returning c.* into v_depois;
  if not found then
    return;
  end if;
  if v_antes.responsavel_id is distinct from p_usuario_id then
    perform public.conversa_registrar_evento(p_conversa_id, 'atendente_alterado', p_autor_id,
      jsonb_build_object('responsavel_de', v_antes.responsavel_id, 'responsavel_para', p_usuario_id));
  end if;
  return next v_depois;
end;
$$;
revoke all on function public.atribuir_responsavel_conversa(uuid, uuid, uuid, boolean, uuid) from public, anon, authenticated;
grant execute on function public.atribuir_responsavel_conversa(uuid, uuid, uuid, boolean, uuid) to service_role;

-- Nó definir_responsavel. Igual a 20261209000511_cargos.sql, com o evento atendente_alterado (motivo 'automacao') e
-- 'pulado' (conversa_nao_aberta) com a conversa finalizada ou arquivada.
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
  v_acesso_total boolean;
  v_mensagens boolean;
  v_status public.automacao_passo_status;
  v_detalhe text;
  v_usuario uuid;
begin
  v_exec := public.automacao_travar_lead_da_execucao(p_conta_id, p_execucao_id);
  if v_exec.conversa_id is not null then
    select * into v_conversa from public.conversas c where c.id = v_exec.conversa_id for update;
  end if;
  v_exec := public.automacao_conferir_lease(p_execucao_id, p_trava_token);
  select g.acesso_total,
         exists (select 1 from public.cargo_permissoes cp where cp.cargo_id = g.id and cp.chave = 'mensagens.ver')
    into v_acesso_total, v_mensagens
    from public.membros m
    join public.cargos g on g.id = m.cargo_id
   where m.conta_id = v_exec.conta_id and m.usuario_id = p_usuario_id;

  if v_exec.conversa_id is null then
    v_status := 'erro'; v_detalhe := 'sem_conversa';
  elsif v_conversa.situacao in ('finalizada', 'arquivada') then
    v_status := 'pulado'; v_detalhe := 'conversa_nao_aberta';
  elsif p_so_sem_responsavel and v_conversa.responsavel_id is not null then
    v_status := 'pulado'; v_detalhe := 'conversa_com_responsavel';
  elsif v_acesso_total is null then
    v_status := 'erro'; v_detalhe := 'membro_inexistente';
  elsif not v_acesso_total and (
    not v_mensagens
    or not exists (
      select 1 from public.usuario_conexoes uc where uc.usuario_id = p_usuario_id and uc.conexao_id = v_conversa.conexao_id
    )
  ) then
    v_status := 'erro'; v_detalhe := 'sem_acesso_conexao';
  else
    update public.conversas c set responsavel_id = p_usuario_id where c.id = v_conversa.id;
    if v_conversa.responsavel_id is distinct from p_usuario_id then
      perform public.conversa_registrar_evento(v_conversa.id, 'atendente_alterado', null,
        jsonb_build_object('responsavel_de', v_conversa.responsavel_id, 'responsavel_para', p_usuario_id,
          'motivo', 'automacao'));
    end if;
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

-- Nó rodizio. Igual a 20261209000511_cargos.sql, com o evento atendente_alterado (motivo 'automacao') e 'pulado'
-- (conversa_nao_aberta) com a conversa finalizada ou arquivada (o ponteiro não anda).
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
  elsif v_conversa.situacao in ('finalizada', 'arquivada') then
    v_status := 'pulado'; v_detalhe := 'conversa_nao_aberta';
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
             exists (select 1 from public.cargos g where g.id = m.cargo_id and g.acesso_total)
             or (
               exists (
                 select 1 from public.usuario_conexoes uc
                  where uc.usuario_id = v_cand and uc.conexao_id = v_conversa.conexao_id
               )
               and exists (
                 select 1 from public.cargo_permissoes cp where cp.cargo_id = m.cargo_id and cp.chave = 'mensagens.ver'
               )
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
      if v_conversa.responsavel_id is distinct from v_escolhido then
        perform public.conversa_registrar_evento(v_conversa.id, 'atendente_alterado', null,
          jsonb_build_object('responsavel_de', v_conversa.responsavel_id, 'responsavel_para', v_escolhido,
            'motivo', 'automacao'));
      end if;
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

-- ---------------------------------------------------------------------------
-- Envio (CRM, automação, agendada). Base: 20261209082402_envio_avancado.sql, com p_agendada no fim.
-- A versão de 11 argumentos sai e nenhum overload fica: automacao_iniciar_envio (9 posicionais) e as chamadas
-- nomeadas do PostgREST (com ou sem p_agendada) resolvem para esta.
--   * Conversa arquivada: conversa_arquivada (55000), para qualquer origem (a API pula o passo da automação ou
--     cancela a agendada).
--   * Atendente (origem 'crm', p_agendada false): finalizada → atendimento novo com ele como responsável;
--     em_espera → aberta (evento retomada, motivo 'atendente'); aberta → como antes (assume se está sem
--     responsável; evento atendente_alterado quando assume).
--   * Automação e agendada (p_agendada true, origem 'crm'): não reabrem nem retomam. A agendada só assume o
--     responsável com a conversa aberta.
-- ---------------------------------------------------------------------------
drop function public.registrar_mensagem_enviada(
  uuid, uuid, uuid, public.mensagem_tipo, text, text, text, text, public.mensagem_origem, text, uuid);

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
  p_responde_a_id uuid default null,
  p_agendada boolean default false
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
  v_atendente boolean;
  v_citada public.mensagens%rowtype;
  v_responsavel uuid;
begin
  if p_origem is null or p_origem not in ('crm', 'automacao') then
    raise exception 'origem_invalida' using errcode = '22023';
  end if;
  v_automacao := p_origem = 'automacao';
  v_atendente := p_origem = 'crm' and not coalesce(p_agendada, false);

  select l.telefone into v_telefone
    from public.conversas c join public.leads l on l.id = c.lead_id
   where c.id = p_conversa_id and c.conta_id = p_conta_id;
  if not found then
    raise exception 'conversa_inexistente' using errcode = 'P0002';
  end if;

  perform public.travar_lead(p_conta_id, v_telefone);
  perform 1 from public.leads where conta_id = p_conta_id and telefone = v_telefone for update;
  select * into v_conversa from public.conversas where id = p_conversa_id for update;

  if v_conversa.situacao = 'arquivada' then
    raise exception 'conversa_arquivada' using errcode = '55000';
  end if;

  if p_responde_a_id is not null then
    select * into v_citada from public.mensagens m
     where m.id = p_responde_a_id and m.conversa_id = v_conversa.id and m.conta_id = v_conversa.conta_id
       and m.externo_id is not null;
    if not found then
      raise exception 'citacao_invalida' using errcode = '22023';
    end if;
  end if;

  -- Situação: só o atendente reabre ou retoma.
  v_responsavel := v_conversa.responsavel_id;
  if v_atendente and v_conversa.situacao = 'finalizada' then
    perform public.abrir_atendimento(v_conversa.conta_id, v_conversa.id, p_usuario_id, 'mensagem_enviada');
    v_responsavel := p_usuario_id;
  elsif v_atendente and v_conversa.situacao = 'em_espera' then
    update public.conversas c set situacao = 'aberta', espera_ate = null where c.id = v_conversa.id;
    perform public.conversa_registrar_evento(v_conversa.id, 'retomada', p_usuario_id,
      jsonb_build_object('motivo', 'atendente'));
    v_responsavel := coalesce(v_conversa.responsavel_id, p_usuario_id);
  elsif not v_automacao and v_conversa.situacao = 'aberta' then
    v_responsavel := coalesce(v_conversa.responsavel_id, p_usuario_id);
  end if;
  if v_responsavel is distinct from v_conversa.responsavel_id and v_conversa.situacao <> 'finalizada' then
    perform public.conversa_registrar_evento(v_conversa.id, 'atendente_alterado', p_usuario_id,
      jsonb_build_object('responsavel_de', v_conversa.responsavel_id, 'responsavel_para', v_responsavel,
        'motivo', 'mensagem_enviada'));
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
         responsavel_id = v_responsavel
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
  uuid, uuid, uuid, public.mensagem_tipo, text, text, text, text, public.mensagem_origem, text, uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.registrar_mensagem_enviada(
  uuid, uuid, uuid, public.mensagem_tipo, text, text, text, text, public.mensagem_origem, text, uuid, boolean)
  to service_role;

-- ---------------------------------------------------------------------------
-- REGRA CENTRAL. Igual a 20261209230000_negocios.sql (mesma assinatura), com a situação da conversa:
--   * lead escreve: finalizada → atendimento novo, aberta, responsável = atendente principal do lead (ou fila);
--     em_espera → aberta (evento espera_encerrada, motivo 'lead_escreveu'); arquivada → a mensagem é gravada, mas
--     sem não lidas, sem gatilho de automação (automacao_evento_mensagem) e sem entrada/reentrada no funil.
--   * eco do celular: finalizada → atendimento novo sem responsável; em_espera → aberta (evento retomada, motivo
--     'celular'); arquivada → continua.
-- A conversa passa a ser travada (for update) logo depois do lead, na ordem de sempre.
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
  v_conversa uuid;
  v_conv public.conversas%rowtype;
  v_situacao_antes public.conversa_situacao;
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

  if v_existe then
    select c.situacao into v_situacao_antes
      from public.conversas c where c.lead_id = v_lead.id and c.conexao_id = v_conexao.id;
  end if;

  if not v_existe then
    if p_from_me then
      -- Mensagem do celular para alguém que ainda não é lead: descarta.
      return query select null::uuid, null::uuid, null::uuid, false, false, false;
      return;
    end if;
    insert into public.leads (conta_id, telefone, nome)
      values (v_conexao.conta_id, p_telefone, nullif(trim(p_nome), ''))
      returning * into v_lead;
    -- Lead novo: negócio na etapa de entrada do funil da conexão (movimento 'entrada').
    perform public.inserir_negocio(v_conexao.conta_id, v_lead.id, public.etapa_entrada(v_conexao.funil_entrada_id),
      null, null, 'entrada', null, null);
    insert into public.automacao_eventos (conta_id, tipo, lead_id, dados)
      values (v_lead.conta_id, 'lead_novo', v_lead.id, jsonb_build_object('conexao_id', v_conexao.id));
    v_lead_criado := true;
  elsif not p_from_me then
    -- Lead sem negócio aberto no funil de entrada da conexão: negócio novo na etapa de entrada. Reentrada quando o
    -- lead já teve negócio fechado nesse funil. Negócio fechado nunca é reaberto (fica como histórico); negócios
    -- abertos em outros funis não contam. Conversa arquivada: nada de entrada nem reentrada.
    if v_situacao_antes is distinct from 'arquivada' and not exists (
      select 1 from public.negocios n join public.etapas e on e.id = n.etapa_id
       where n.lead_id = v_lead.id and n.funil_id = v_conexao.funil_entrada_id and e.tipo = 'normal'
    ) then
      v_reentrou := exists (
        select 1 from public.negocios n join public.etapas e on e.id = n.etapa_id
         where n.lead_id = v_lead.id and n.funil_id = v_conexao.funil_entrada_id and e.tipo in ('ganho', 'perdido')
      );
      perform public.inserir_negocio(v_conexao.conta_id, v_lead.id, public.etapa_entrada(v_conexao.funil_entrada_id),
        null, null, case when v_reentrou then 'reentrada_automatica' else 'entrada' end::public.movimento_motivo,
        null, null);
    end if;
    if v_lead.nome is null and nullif(trim(p_nome), '') is not null then
      update public.leads set nome = trim(p_nome) where id = v_lead.id;
    end if;
  end if;

  insert into public.conversas (conta_id, lead_id, conexao_id)
    values (v_conexao.conta_id, v_lead.id, v_conexao.id)
    on conflict (lead_id, conexao_id) do nothing;
  select * into v_conv from public.conversas where lead_id = v_lead.id and conexao_id = v_conexao.id for update;
  v_conversa := v_conv.id;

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

  -- Situação (antes da mensagem, para aguardando_desde já ver a conversa aberta).
  if v_conv.situacao = 'finalizada' then
    perform public.abrir_atendimento(v_conexao.conta_id, v_conversa, null,
      case when p_from_me then 'celular' else 'lead_escreveu' end);
    update public.conversas c
       set responsavel_id = case when p_from_me then null else v_lead.responsavel_id end
     where c.id = v_conversa;
  elsif v_conv.situacao = 'em_espera' then
    update public.conversas c set situacao = 'aberta', espera_ate = null where c.id = v_conversa;
    perform public.conversa_registrar_evento(v_conversa,
      case when p_from_me then 'retomada' else 'espera_encerrada' end::public.conversa_evento_tipo, null,
      jsonb_build_object('motivo', case when p_from_me then 'celular' else 'lead_escreveu' end));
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
         nao_lidas = nao_lidas + case when p_from_me or v_conv.situacao = 'arquivada' then 0 else 1 end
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

-- ---------------------------------------------------------------------------
-- Chamada perdida: igual a 20261209130716_tipos_mensagem.sql; conversa finalizada ou arquivada não soma não lidas
-- (não reabre o atendimento) e conversa em espera continua em espera.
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
  v_situacao public.conversa_situacao;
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
  select id, situacao into v_conversa, v_situacao
    from public.conversas where lead_id = v_lead.id and conexao_id = v_conexao.id for update;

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
         nao_lidas = nao_lidas + case when v_situacao in ('finalizada', 'arquivada') then 0 else 1 end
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
-- Resposta fora do horário: igual a 20261209113946_fora_horario.sql; conversa arquivada não responde.
-- (contexto_resposta_fora_horario e registrar_resposta_fora_horario passam por esta função.)
-- ---------------------------------------------------------------------------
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
  if exists (
    select 1 from public.conversas c where c.id = p_conversa_id and c.conta_id = p_conta_id and c.situacao = 'arquivada'
  ) then
    return null;
  end if;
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

-- ---------------------------------------------------------------------------
-- Ordem de travas com os triggers de com_falha e em_automacao (ver o cabeçalho). Corpos iguais às versões
-- vigentes, só com as travas no começo. Mesmas assinaturas: "create or replace" mantém os grants.
-- ---------------------------------------------------------------------------

-- Trava advisory → lead → conversa de contexto da execução (sem travar a execução) e devolve a execução.
create or replace function public.automacao_travar_contexto(p_conta_id uuid, p_execucao_id uuid)
returns public.automacao_execucoes
language plpgsql security definer set search_path = ''
as $$
declare
  v_exec public.automacao_execucoes%rowtype;
begin
  v_exec := public.automacao_travar_lead_da_execucao(p_conta_id, p_execucao_id);
  if v_exec.conversa_id is not null then
    perform 1 from public.conversas c where c.id = v_exec.conversa_id for update;
  end if;
  return v_exec;
end;
$$;
revoke all on function public.automacao_travar_contexto(uuid, uuid) from public, anon, authenticated;
grant execute on function public.automacao_travar_contexto(uuid, uuid) to service_role;

-- Confirma envio aceito pelo provedor. Igual a 20261209113946_fora_horario.sql, com a linha do lead e a conversa
-- travadas depois da advisory e antes da mensagem.
create or replace function public.confirmar_envio(p_conta_id uuid, p_mensagem_id uuid, p_externo_id text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_msg public.mensagens%rowtype;
  v_conversa uuid;
  v_telefone text;
begin
  select m.conversa_id, l.telefone into v_conversa, v_telefone
    from public.mensagens m
    join public.conversas c on c.id = m.conversa_id
    join public.leads l on l.id = c.lead_id
   where m.id = p_mensagem_id and m.conta_id = p_conta_id;
  if not found then
    raise exception 'mensagem_inexistente' using errcode = 'P0002';
  end if;
  perform public.travar_lead(p_conta_id, v_telefone);
  perform 1 from public.leads l where l.conta_id = p_conta_id and l.telefone = v_telefone for update;
  perform 1 from public.conversas c where c.id = v_conversa for update;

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

-- Marca envio como falho (CRM, automação ou fora do horário). Igual a 20261209113946_fora_horario.sql, travando
-- advisory → lead → conversa antes da mensagem (como o eco do celular, que concilia a mesma mensagem).
create or replace function public.falhar_envio(p_conta_id uuid, p_mensagem_id uuid, p_erro text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_conversa uuid;
  v_telefone text;
begin
  select m.conversa_id, l.telefone into v_conversa, v_telefone
    from public.mensagens m
    join public.conversas c on c.id = m.conversa_id
    join public.leads l on l.id = c.lead_id
   where m.id = p_mensagem_id and m.conta_id = p_conta_id;
  if found then
    perform public.travar_lead(p_conta_id, v_telefone);
    perform 1 from public.leads l where l.conta_id = p_conta_id and l.telefone = v_telefone for update;
    perform 1 from public.conversas c where c.id = v_conversa for update;
  end if;

  update public.mensagens
     set status = 'falhou', erro = left(p_erro, 500)
   where id = p_mensagem_id and conta_id = p_conta_id and origem in ('crm', 'automacao', 'fora_horario') and status in ('pendente', 'falhou');
  if not found then
    raise exception 'mensagem_inexistente' using errcode = 'P0002';
  end if;
end;
$$;

-- Status vindo do webhook. Igual a 20261209113946_fora_horario.sql, travando advisory → lead → conversa antes de
-- cada mensagem ('falhou' e qualquer mudança de status de saída crm/automacao recalculam com_falha na conversa).
-- Mais de uma conversa (não deveria acontecer): na ordem telefone, id.
create or replace function public.atualizar_status_mensagem(p_conexao_id uuid, p_externo_id text, p_status public.mensagem_status)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_qtd integer := 0;
  v_n integer;
  v_conta uuid;
  v_alvo record;
begin
  select conta_id into v_conta from public.conexoes where id = p_conexao_id;
  if v_conta is null then
    return 0;
  end if;
  for v_alvo in
    select distinct c.id as conversa_id, l.telefone
      from public.mensagens m
      join public.conversas c on c.id = m.conversa_id
      join public.leads l on l.id = c.lead_id
     where m.conta_id = v_conta and m.externo_id = p_externo_id and c.conexao_id = p_conexao_id and m.direcao = 'saida'
     order by l.telefone, c.id
  loop
    perform public.travar_lead(v_conta, v_alvo.telefone);
    perform 1 from public.leads l where l.conta_id = v_conta and l.telefone = v_alvo.telefone for update;
    perform 1 from public.conversas c where c.id = v_alvo.conversa_id for update;

    update public.mensagens m
       set status = p_status
     where m.conta_id = v_conta
       and m.externo_id = p_externo_id
       and m.conversa_id = v_alvo.conversa_id
       and m.direcao = 'saida'
       and (
         -- erro do WhatsApp só vale enquanto não houve entrega
         (p_status = 'falhou' and m.origem in ('crm', 'automacao', 'fora_horario') and m.status in ('pendente', 'enviada'))
         or
         case m.status when 'pendente' then 0 when 'falhou' then 0 when 'enviada' then 1 when 'entregue' then 2 when 'lida' then 3 else 0 end
         <
         case p_status when 'enviada' then 1 when 'entregue' then 2 when 'lida' then 3 else 0 end
       );
    get diagnostics v_n = row_count;
    v_qtd := v_qtd + v_n;
  end loop;
  return v_qtd;
end;
$$;

-- Para uma execução. Igual a 20261208161254_automacoes.sql, travando advisory → lead → conversa antes da execução
-- (como o worker). Erro: execucao_inexistente (P0002).
create or replace function public.parar_execucao(p_conta_id uuid, p_execucao_id uuid, p_motivo text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_exec public.automacao_execucoes%rowtype;
begin
  perform public.automacao_travar_contexto(p_conta_id, p_execucao_id);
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

-- Exclusão lógica. Igual a 20261208161254_automacoes.sql, travando leads (ordem de telefone) → conversas (id) →
-- execuções (telefone, id) antes de cancelar; só as execuções travadas são canceladas. Sem a advisory por lead
-- (ver o cabeçalho). Erros: automacao_inexistente (P0002), automacao_ativa (55000 → 409).
create or replace function public.excluir_automacao(p_conta_id uuid, p_automacao_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_auto public.automacoes%rowtype;
  v_execs uuid[];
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

  perform 1
     from public.leads l
    where l.id in (
      select x.lead_id from public.automacao_execucoes x
       where x.automacao_id = v_auto.id and x.status in ('ativa', 'esperando')
    )
    order by l.telefone
      for update;
  perform 1
     from public.conversas c
    where c.id in (
      select x.conversa_id from public.automacao_execucoes x
       where x.automacao_id = v_auto.id and x.status in ('ativa', 'esperando') and x.conversa_id is not null
    )
    order by c.id
      for update;
  select coalesce(array_agg(t.id), '{}') into v_execs
    from (
      select x.id
        from public.automacao_execucoes x
        join public.leads l on l.id = x.lead_id
       where x.automacao_id = v_auto.id and x.status in ('ativa', 'esperando')
       order by l.telefone, x.id
         for no key update of x
    ) t;
  update public.automacao_execucoes
     set status = 'cancelada', motivo_fim = 'automacao_excluida', finalizado_em = now(), pausada = false,
         proximo_em = null, esperando = null, trava_token = null, trava_ate = null, atualizado_em = now()
   where id = any (v_execs) and status in ('ativa', 'esperando');
end;
$$;

-- Exclusão do negócio. Igual a 20261209230000_negocios.sql, travando as conversas do lead antes das execuções.
create or replace function public.excluir_negocio(p_conta_id uuid, p_negocio_id uuid)
returns text[]
language plpgsql security definer set search_path = ''
as $$
declare
  v_negocio public.negocios%rowtype;
  v_telefone text;
  v_paths text[];
begin
  select l.telefone into v_telefone
    from public.negocios n join public.leads l on l.id = n.lead_id
   where n.id = p_negocio_id and n.conta_id = p_conta_id;
  if not found then
    raise exception 'negocio_inexistente' using errcode = 'P0002';
  end if;
  perform 1 from public.automacao_eventos e where e.negocio_id = p_negocio_id order by e.id for update;
  perform public.travar_lead(p_conta_id, v_telefone);
  perform 1 from public.leads l
    where l.id = (select n.lead_id from public.negocios n where n.id = p_negocio_id) for update;
  select * into v_negocio from public.negocios where id = p_negocio_id and conta_id = p_conta_id for update;
  if not found then
    raise exception 'negocio_inexistente' using errcode = 'P0002';
  end if;

  perform 1 from public.conversas c where c.lead_id = v_negocio.lead_id order by c.id for update;
  perform 1 from public.automacao_execucoes x where x.negocio_id = v_negocio.id order by x.id for update;
  update public.automacao_execucoes
     set status = 'cancelada', motivo_fim = 'negocio_excluido', finalizado_em = now(), atualizado_em = now(),
         proximo_em = null, esperando = null, trava_token = null, trava_ate = null
   where negocio_id = v_negocio.id and status in ('ativa', 'esperando');

  select coalesce(array_agg(a.path order by a.path), '{}') into v_paths
    from public.negocio_arquivos a where a.negocio_id = v_negocio.id;

  delete from public.negocios where id = v_negocio.id;

  return v_paths;
end;
$$;

-- Avanço do worker. Igual a 20261208161254_automacoes.sql; com status final trava advisory → lead → conversa antes
-- da execução (antes só no "esperar resposta").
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
  -- Status final: o trigger de em_automacao atualiza a conversa depois da execução; trava antes a conversa, na
  -- ordem do repo (advisory → lead → conversa → execução).
  if (p_status = 'esperando' and p_esperando ->> 'tipo' = 'resposta') or p_status in ('concluida', 'erro', 'cancelada') then
    select x.conta_id into v_conta from public.automacao_execucoes x where x.id = p_execucao_id;
    if v_conta is not null then
      perform public.automacao_travar_contexto(v_conta, p_execucao_id);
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

-- Lease solto depois de erro. Igual a 20261208161254_automacoes.sql, com a conversa travada antes da execução.
create or replace function public.automacao_soltar_lease(p_execucao_id uuid, p_trava_token uuid, p_erro text default null)
returns public.automacao_execucao_status
language plpgsql security definer set search_path = ''
as $$
declare
  v_exec public.automacao_execucoes%rowtype;
  v_tentativas integer;
  v_conta uuid;
begin
  -- Pode terminar a execução ('erro'): conversa travada antes dela (trigger de em_automacao).
  select x.conta_id into v_conta from public.automacao_execucoes x where x.id = p_execucao_id;
  if v_conta is not null then
    perform public.automacao_travar_contexto(v_conta, p_execucao_id);
  end if;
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

-- Consumo de eventos. Igual a 20261209230000_negocios.sql, com a linha do lead e as conversas dele travadas logo
-- depois da advisory, antes das execuções (advisory → lead → conversas → execuções → fluxo).
create or replace function public.automacoes_consumir_eventos(p_limite integer default 100)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_ev record;
  v_auto record;
  v_texto text;
  v_ativa uuid;
  v_motivo text;
  v_conversa uuid;
  v_conexao uuid;
  v_no text;
  v_etapa_ref uuid;
  v_negocio uuid;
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
      -- Ordem do repo: lead e conversas do lead antes das execuções (o trigger de em_automacao atualiza a conversa
      -- quando uma execução nasce ou é cancelada).
      perform 1 from public.leads l where l.id = v_ev.lead_id for update;
      perform 1 from public.conversas c where c.lead_id = v_ev.lead_id order by c.id for update;

      -- Gatilho de etapa é do negócio. Evento de negócio já excluído (negocio_id anulado pela FK) não dispara.
      v_negocio := case when v_ev.tipo = 'lead_entrou_etapa' then v_ev.negocio_id end;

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
           and not (v_ev.tipo = 'lead_entrou_etapa' and v_negocio is null and nullif(v_ev.dados ->> 'negocio_id', '') is not null)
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

        -- Reentrada: no gatilho de etapa, por negócio; nos outros, por lead.
        perform 1
          from public.automacao_execucoes x
         where x.automacao_id = v_auto.automacao_id and x.lead_id = v_ev.lead_id and x.status in ('ativa', 'esperando')
           and (v_ev.tipo <> 'lead_entrou_etapa' or x.negocio_id is not distinct from v_negocio)
         order by x.id
         for no key update;
        select x.id into v_ativa
          from public.automacao_execucoes x
         where x.automacao_id = v_auto.automacao_id and x.lead_id = v_ev.lead_id and x.status in ('ativa', 'esperando')
           and (v_ev.tipo <> 'lead_entrou_etapa' or x.negocio_id is not distinct from v_negocio)
         order by x.id
         limit 1;

        v_motivo := null;
        if v_auto.reentrada = 'apos_terminar' and v_ativa is not null then
          v_motivo := 'execucao_ativa';
        elsif v_auto.reentrada = 'uma_vez' and exists (
          select 1 from public.automacao_execucoes x
           where x.automacao_id = v_auto.automacao_id and x.lead_id = v_ev.lead_id
             and (v_ev.tipo <> 'lead_entrou_etapa' or x.negocio_id is not distinct from v_negocio)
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
          update public.automacao_execucoes x
             set status = 'cancelada', motivo_fim = 'reiniciada', finalizado_em = now(), atualizado_em = now(),
                 proximo_em = null, esperando = null, trava_token = null, trava_ate = null
           where x.automacao_id = v_auto.automacao_id and x.lead_id = v_ev.lead_id and x.status in ('ativa', 'esperando')
             and (v_ev.tipo <> 'lead_entrou_etapa' or x.negocio_id is not distinct from v_negocio);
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

        -- Etapa de referência: a etapa em que o negócio entrou (gatilho lead_entrou_etapa); nos outros gatilhos a
        -- execução nasce sem negócio e sem etapa. Só se a etapa ainda existe (pode ter sido apagada no meio).
        v_etapa_ref := case
          when v_ev.tipo = 'lead_entrou_etapa' then (v_ev.dados ->> 'etapa_id')::uuid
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
          (conta_id, automacao_id, versao_id, lead_id, negocio_id, conversa_id, conexao_id, evento_id, disparado_por,
           status, no_atual, proximo_em, etapa_referencia, motivo_fim, finalizado_em, pausada)
        values
          (v_ev.conta_id, v_auto.automacao_id, v_auto.versao_id, v_ev.lead_id, v_negocio, v_conversa, v_conexao, v_ev.id,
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


-- ---------------------------------------------------------------------------
-- Visibilidade: finalizada/arquivada sem responsável não é fila (plano, item 9b)
-- ---------------------------------------------------------------------------
-- Regra (igual em pode_ver_conversa, pode_ver_lead, membro_ve_conversa, policy conversas_select e
-- apps/api/src/acesso.ts podeVerConversa): acesso total; ou algum "ver" e
--   [é o responsável
--    ou (finalizada/arquivada sem responsável e é o ultimo_responsavel_id)
--    ou o número é dele e (aberta/em espera sem responsável, ou o cargo tem conversas.ver_todas)].
-- As policies que partem de conversas (mensagens, prévias, notas, atendimentos, eventos, agendadas, leads, negócios)
-- e o storage (pode_ver_conversa) herdam a regra.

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
        (select public.sou_admin())
        or (
          (
            (select public.tenho_permissao('mensagens.ver'))
            or (select public.tenho_permissao('funil.ver'))
            or (select public.tenho_permissao('leads.ver'))
          )
          and (
            c.responsavel_id = m.usuario_id
            or (
              c.responsavel_id is null
              and c.situacao in ('finalizada', 'arquivada')
              and c.ultimo_responsavel_id = m.usuario_id
            )
            or exists (
              select 1 from public.usuario_conexoes uc
              where uc.usuario_id = m.usuario_id
                and uc.conexao_id = c.conexao_id
                and (
                  (c.responsavel_id is null and c.situacao in ('aberta', 'em_espera'))
                  or (select public.tenho_permissao('conversas.ver_todas'))
                )
            )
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
        (select public.sou_admin())
        or (
          (
            (select public.tenho_permissao('mensagens.ver'))
            or (select public.tenho_permissao('funil.ver'))
            or (select public.tenho_permissao('leads.ver'))
          )
          and exists (
            select 1 from public.conversas c
            where c.lead_id = l.id
              and (
                c.responsavel_id = m.usuario_id
                or (
                  c.responsavel_id is null
                  and c.situacao in ('finalizada', 'arquivada')
                  and c.ultimo_responsavel_id = m.usuario_id
                )
                or exists (
                  select 1 from public.usuario_conexoes uc
                  where uc.usuario_id = m.usuario_id
                    and uc.conexao_id = c.conexao_id
                    and (
                      (c.responsavel_id is null and c.situacao in ('aberta', 'em_espera'))
                      or (select public.tenho_permissao('conversas.ver_todas'))
                    )
                )
              )
          )
        )
      )
  );
$$;

-- Para um usuário qualquer (menções em notas), mais mensagens.ver. Igual a 20261209214704 com a regra acima.
create or replace function public.membro_ve_conversa(p_usuario_id uuid, p_conversa_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.conversas c
      join public.membros m on m.conta_id = c.conta_id and m.usuario_id = p_usuario_id
      join public.cargos g on g.id = m.cargo_id
     where c.id = p_conversa_id
       and (
         g.acesso_total
         or (
           exists (select 1 from public.cargo_permissoes cp where cp.cargo_id = g.id and cp.chave = 'mensagens.ver')
           and (
             c.responsavel_id = m.usuario_id
             or (
               c.responsavel_id is null
               and c.situacao in ('finalizada', 'arquivada')
               and c.ultimo_responsavel_id = m.usuario_id
             )
             or exists (
               select 1 from public.usuario_conexoes uc
                where uc.usuario_id = m.usuario_id
                  and uc.conexao_id = c.conexao_id
                  and (
                    (c.responsavel_id is null and c.situacao in ('aberta', 'em_espera'))
                    or exists (
                      select 1 from public.cargo_permissoes cp
                       where cp.cargo_id = g.id and cp.chave = 'conversas.ver_todas'
                    )
                  )
             )
           )
         )
       )
  );
$$;

revoke all on function public.pode_ver_conversa(uuid), public.pode_ver_lead(uuid) from public, anon;
grant execute on function public.pode_ver_conversa(uuid), public.pode_ver_lead(uuid) to authenticated, service_role;
revoke all on function public.membro_ve_conversa(uuid, uuid) from public, anon, authenticated;
grant execute on function public.membro_ve_conversa(uuid, uuid) to service_role;

-- Mesma regra, inline para o planner virar junção (como em 20261209000511_cargos.sql).
drop policy conversas_select on public.conversas;
create policy conversas_select on public.conversas for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and (
      (select public.sou_admin())
      or (
        (
          (select public.tenho_permissao('mensagens.ver'))
          or (select public.tenho_permissao('funil.ver'))
          or (select public.tenho_permissao('leads.ver'))
        )
        and (
          responsavel_id = (select auth.uid())
          or (
            responsavel_id is null
            and situacao in ('finalizada', 'arquivada')
            and ultimo_responsavel_id = (select auth.uid())
          )
          or (
            responsavel_id is null
            and situacao in ('aberta', 'em_espera')
            and conexao_id in (select uc.conexao_id from public.usuario_conexoes uc where uc.usuario_id = (select auth.uid()))
          )
          or (
            (select public.tenho_permissao('conversas.ver_todas'))
            and conexao_id in (select uc.conexao_id from public.usuario_conexoes uc where uc.usuario_id = (select auth.uid()))
          )
        )
      )
    )
  );

-- ---------------------------------------------------------------------------
-- Permissões das funções: só service role.
-- ---------------------------------------------------------------------------
revoke all on function public.conversa_registrar_evento(uuid, public.conversa_evento_tipo, uuid, jsonb) from public, anon, authenticated;
revoke all on function public.conversa_travar(uuid, uuid) from public, anon, authenticated;
revoke all on function public.abrir_atendimento(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.conversa_finalizar(uuid, uuid) from public, anon, authenticated;
revoke all on function public.conversa_aguardando_desde(uuid) from public, anon, authenticated;
revoke all on function public.conversa_recalcular_com_falha(uuid) from public, anon, authenticated;
revoke all on function public.conversa_recalcular_em_automacao(uuid) from public, anon, authenticated;
revoke all on function public.conversas_abrir_atendimento() from public, anon, authenticated;
revoke all on function public.mensagens_atualizar_conversa() from public, anon, authenticated;
revoke all on function public.automacao_execucoes_em_automacao() from public, anon, authenticated;
revoke all on function public.finalizar_atendimento(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.desfazer_finalizacao(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.colocar_em_espera(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.retomar_atendimento(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.reabrir_atendimento(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.arquivar_conversa(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.desarquivar_conversa(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.finalizar_atendimentos_em_massa(uuid, uuid, uuid[]) from public, anon, authenticated;
revoke all on function public.encerrar_esperas_vencidas(integer, timestamptz) from public, anon, authenticated;
revoke all on function public.automacao_finalizar_atendimento(uuid, uuid, uuid, text, text, integer) from public, anon, authenticated;

grant execute on function public.conversa_registrar_evento(uuid, public.conversa_evento_tipo, uuid, jsonb) to service_role;
grant execute on function public.conversa_travar(uuid, uuid) to service_role;
grant execute on function public.abrir_atendimento(uuid, uuid, uuid, text) to service_role;
grant execute on function public.conversa_finalizar(uuid, uuid) to service_role;
grant execute on function public.conversa_aguardando_desde(uuid) to service_role;
grant execute on function public.conversa_recalcular_com_falha(uuid) to service_role;
grant execute on function public.conversa_recalcular_em_automacao(uuid) to service_role;
grant execute on function public.finalizar_atendimento(uuid, uuid, uuid) to service_role;
grant execute on function public.desfazer_finalizacao(uuid, uuid, uuid, uuid) to service_role;
grant execute on function public.colocar_em_espera(uuid, uuid, uuid, timestamptz) to service_role;
grant execute on function public.retomar_atendimento(uuid, uuid, uuid) to service_role;
grant execute on function public.reabrir_atendimento(uuid, uuid, uuid) to service_role;
grant execute on function public.arquivar_conversa(uuid, uuid, uuid) to service_role;
grant execute on function public.desarquivar_conversa(uuid, uuid, uuid) to service_role;
grant execute on function public.finalizar_atendimentos_em_massa(uuid, uuid, uuid[]) to service_role;
grant execute on function public.encerrar_esperas_vencidas(integer, timestamptz) to service_role;
grant execute on function public.automacao_finalizar_atendimento(uuid, uuid, uuid, text, text, integer) to service_role;

-- ---------------------------------------------------------------------------
-- Grants e RLS das tabelas novas (somente leitura para o front)
-- ---------------------------------------------------------------------------
revoke all on public.atendimento_contadores, public.atendimentos, public.conversa_eventos from anon, authenticated;
grant select on public.atendimentos, public.conversa_eventos to authenticated;
grant all on public.atendimento_contadores, public.atendimentos, public.conversa_eventos to service_role;

alter table public.atendimento_contadores enable row level security;
alter table public.atendimentos enable row level security;
alter table public.conversa_eventos enable row level security;

-- Quem vê a conversa (policy de conversas: mensagens, funil ou leads) vê os atendimentos e o histórico dela.
create policy atendimentos_select on public.atendimentos for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and conversa_id in (select c.id from public.conversas c)
  );
create policy conversa_eventos_select on public.conversa_eventos for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and conversa_id in (select c.id from public.conversas c)
  );

-- Realtime (DELETE chega só com a chave primária; o front ignora ids que não conhece).
alter publication supabase_realtime add table public.atendimentos, public.conversa_eventos;

commit;
