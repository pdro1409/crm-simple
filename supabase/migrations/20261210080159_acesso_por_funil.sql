-- Acesso por funil (frente acesso-por-funil).
--
-- * cargos.alcance_funis: 'todos' (padrão, comportamento de antes) ou 'proprios' (só os funis em que a pessoa está,
--   em funil_membros). Administrador (acesso_total) sempre 'todos' (check).
-- * cargos.alcance_leads: 'todos' (padrão, comportamento de antes), 'funis' (lead com negócio num funil do alcance)
--   ou 'meus' (leads.responsavel_id = a pessoa). Administrador sempre 'todos'.
--   O alcance de leads só ESTREITA a regra de hoje (lead com conversa visível). Quem vê a conversa continua lendo o
--   lead DAQUELA conversa e os negócios dele (ficha dentro da conversa, chip de etapa, tags): por isso as policies de
--   leads e negocios não mudam e o alcance de leads vale na listagem (tela de Leads e cards, contagens e tabela do
--   Funil, que partem de negocios), com os valores de meu_alcance(), e na API.
-- * funil_membros: "Pessoas neste funil" (Configurações › Funis). Escrita só pela API (funis.gerenciar).
-- * Policies de funis e etapas: a pessoa lê o funil se
--     - o cargo vê todos os funis, ou tem uma chave de gestão que lista funis (funis.gerenciar, conexoes.gerenciar,
--       automacoes.ver: Configurações e editor de fluxos precisam da estrutura inteira); ou
--     - está no funil; ou
--     - o funil tem algum negócio que ela lê (lead com conversa visível): chip de etapa e ficha na conversa.
--   O seletor do Funil, o quadro e os filtros listam só os funis do alcance (meus_funis()).
-- * salvar_cargo ganha p_alcance_funis e p_alcance_leads (null = mantém; no cargo novo, 'todos').
-- * dashboard ganha p_funil_ids (null = todos): os números de negócio de um cargo restrito ficam nos funis do
--   alcance. Os de atendimento (mensagens, conversas, leads novos) seguem da conta inteira, como no filtro por funil.
-- * funil_membros fica FORA do Realtime (DELETE chega sem conta_id e sem passar pela RLS). O aviso de mudança de
--   alcance é alcance_sinais: uma linha por pessoa, escrita por trigger quando ela entra ou sai de um funil; o front
--   assina só a própria linha (usuario_id=eq.<eu>, INSERT e UPDATE). Mudança no cargo já avisa por cargos.
--
-- Travas: funis e etapas (troca de policy) antes de cargos (colunas novas), na ordem em que o webhook lê
-- (lead → funil/etapa → cargo). leads não é tocada. membros: share row exclusive (FK nova).
begin;
set local lock_timeout = '5s';
lock table public.funis, public.etapas in access exclusive mode;
lock table public.cargos in access exclusive mode;
lock table public.membros in share row exclusive mode;
lock table public.contas in share row exclusive mode;
lock table auth.users in share row exclusive mode;

-- ---------------------------------------------------------------------------
-- Alcance do cargo
-- ---------------------------------------------------------------------------
alter table public.cargos
  add column alcance_funis text not null default 'todos',
  add column alcance_leads text not null default 'todos',
  add constraint cargos_alcance_funis_valido check (alcance_funis in ('todos', 'proprios')),
  add constraint cargos_alcance_leads_valido check (alcance_leads in ('todos', 'funis', 'meus')),
  add constraint cargos_alcance_sistema check (not sistema or (alcance_funis = 'todos' and alcance_leads = 'todos'));

comment on column public.cargos.alcance_funis is
  'todos: vê todos os funis. proprios: só os funis em que a pessoa está (funil_membros). Administrador: sempre todos.';
comment on column public.cargos.alcance_leads is
  'todos: todos os leads que vê hoje. funis: só os dos funis do alcance. meus: só os de que é o atendente principal.';

-- ---------------------------------------------------------------------------
-- Pessoas de cada funil
-- ---------------------------------------------------------------------------
create table public.funil_membros (
  conta_id uuid not null,
  funil_id uuid not null,
  usuario_id uuid not null,
  criado_em timestamptz not null default now(),
  primary key (funil_id, usuario_id),
  foreign key (funil_id, conta_id) references public.funis (id, conta_id) on delete cascade,
  foreign key (conta_id, usuario_id) references public.membros (conta_id, usuario_id) on delete cascade
);
-- RLS e alcance: "os funis em que estou" (usuario_id primeiro). A PK cobre a cascata do funil.
create index funil_membros_usuario_idx on public.funil_membros (usuario_id, funil_id);
create index funil_membros_conta_idx on public.funil_membros (conta_id);

comment on table public.funil_membros is
  'Pessoas neste funil (Configurações › Funis). Só conta para cargos com alcance_funis = proprios.';

-- ---------------------------------------------------------------------------
-- Aviso de mudança de alcance (Realtime). Uma linha por pessoa; atualizado_em muda quando ela entra ou sai de um
-- funil. Sem FK para membros: a saída da pessoa da conta apaga funil_membros em cascata e o trigger pula quem já
-- não é membro (ou cuja conta foi apagada).
-- DELETE de alcance_sinais só acontece em cascata (usuário ou conta apagados) e chega pelo Realtime só com a PK, sem
-- passar pela RLS, como já é aceito em outras tabelas; o front não assina DELETE desta tabela.
-- ---------------------------------------------------------------------------
create table public.alcance_sinais (
  usuario_id uuid primary key references auth.users (id) on delete cascade,
  conta_id uuid not null references public.contas (id) on delete cascade,
  atualizado_em timestamptz not null default now()
);
create index alcance_sinais_conta_idx on public.alcance_sinais (conta_id);

comment on table public.alcance_sinais is
  'Aviso para o front reconsultar o alcance (Realtime filtrado pela própria linha). Escrita só por trigger.';

create or replace function public.funil_membros_sinalizar()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_linha public.funil_membros;
begin
  if tg_op = 'DELETE' then
    v_linha := old;
  else
    v_linha := new;
  end if;
  -- Conta ou membro apagados (a linha sai em cascata): não há a quem avisar, e o insert violaria a FK.
  if exists (select 1 from public.contas c where c.id = v_linha.conta_id)
     and exists (select 1 from public.membros m where m.usuario_id = v_linha.usuario_id and m.conta_id = v_linha.conta_id) then
    insert into public.alcance_sinais (usuario_id, conta_id, atualizado_em)
      values (v_linha.usuario_id, v_linha.conta_id, clock_timestamp())
      on conflict (usuario_id) do update set conta_id = excluded.conta_id, atualizado_em = excluded.atualizado_em;
  end if;
  return null;
end;
$$;

create trigger funil_membros_sinalizar
  after insert or delete on public.funil_membros
  for each row execute function public.funil_membros_sinalizar();

-- ---------------------------------------------------------------------------
-- Alcance (security definer, stable). A RLS usa como (select ...) para virar initplan.
-- ---------------------------------------------------------------------------

-- Alcance de um membro: leads ('todos' | 'funis' | 'meus'), se vê todos os funis e os funis do alcance
-- (todos os da conta quando vê todos). Fonte única: meu_alcance() (front) e a API (service role) leem daqui.
create or replace function public.alcance_do_membro(p_usuario_id uuid)
returns table (leads text, todos_funis boolean, funil_ids uuid[])
language sql stable security definer set search_path = ''
as $$
  select
    case when g.acesso_total then 'todos' else g.alcance_leads end,
    g.acesso_total or g.alcance_funis = 'todos',
    case
      when g.acesso_total or g.alcance_funis = 'todos' then
        coalesce((select array_agg(f.id order by f.posicao) from public.funis f where f.conta_id = m.conta_id), '{}')
      else
        coalesce((
          select array_agg(f.id order by f.posicao)
            from public.funil_membros fm
            join public.funis f on f.id = fm.funil_id
           where fm.usuario_id = m.usuario_id and fm.conta_id = m.conta_id
        ), '{}')
    end
  from public.membros m
  join public.cargos g on g.id = m.cargo_id
  where m.usuario_id = p_usuario_id;
$$;

-- O alcance do usuário logado (o front aplica nos filtros da tela de Leads e do Funil).
create or replace function public.meu_alcance()
returns table (leads text, todos_funis boolean, funil_ids uuid[])
language sql stable security definer set search_path = ''
as $$
  select * from public.alcance_do_membro((select auth.uid()));
$$;

-- Funis do alcance do usuário logado: todos os da conta, ou os em que ele está.
create or replace function public.meus_funis()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select f.id
    from public.membros m
    join public.cargos g on g.id = m.cargo_id
    join public.funis f on f.conta_id = m.conta_id
   where m.usuario_id = (select auth.uid())
     and (
       g.acesso_total
       or g.alcance_funis = 'todos'
       or exists (select 1 from public.funil_membros fm where fm.funil_id = f.id and fm.usuario_id = m.usuario_id)
     );
$$;

-- Lê a estrutura de todos os funis da conta: vê todos, ou tem uma chave de gestão que lista funis
-- (Configurações › Funis e Conexões, editor de fluxos).
create or replace function public.vejo_estrutura_dos_funis()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
      from public.membros m
      join public.cargos g on g.id = m.cargo_id
     where m.usuario_id = (select auth.uid())
       and (
         g.acesso_total
         or g.alcance_funis = 'todos'
         or exists (
           select 1 from public.cargo_permissoes cp
            where cp.cargo_id = g.id and cp.chave in ('funis.gerenciar', 'conexoes.gerenciar', 'automacoes.ver')
         )
       )
  );
$$;

-- ---------------------------------------------------------------------------
-- salvar_cargo com o alcance. p_alcance_* null = mantém o atual (cargo novo: 'todos').
-- Erros novos: alcance_invalido (22023).
-- ---------------------------------------------------------------------------
drop function public.salvar_cargo(uuid, uuid, text, text[]);

create or replace function public.salvar_cargo(
  p_conta_id uuid,
  p_cargo_id uuid,
  p_nome text,
  p_chaves text[],
  p_alcance_funis text default null,
  p_alcance_leads text default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_cargo public.cargos%rowtype;
begin
  if coalesce(p_alcance_funis, 'todos') not in ('todos', 'proprios')
     or coalesce(p_alcance_leads, 'todos') not in ('todos', 'funis', 'meus') then
    raise exception 'alcance_invalido' using errcode = '22023';
  end if;

  if p_cargo_id is null then
    insert into public.cargos (conta_id, nome, alcance_funis, alcance_leads)
      values (p_conta_id, trim(p_nome), coalesce(p_alcance_funis, 'todos'), coalesce(p_alcance_leads, 'todos'))
      returning * into v_cargo;
  else
    select * into v_cargo from public.cargos where id = p_cargo_id and conta_id = p_conta_id for update;
    if not found then
      raise exception 'cargo_inexistente' using errcode = 'P0002';
    end if;
    if v_cargo.sistema then
      raise exception 'cargo_sistema' using errcode = '55000';
    end if;
    update public.cargos
       set nome = trim(p_nome),
           alcance_funis = coalesce(p_alcance_funis, alcance_funis),
           alcance_leads = coalesce(p_alcance_leads, alcance_leads),
           atualizado_em = now()
     where id = v_cargo.id;
    delete from public.cargo_permissoes where cargo_id = v_cargo.id;
  end if;

  if exists (select 1 from unnest(coalesce(p_chaves, '{}')) k where k is null) then
    raise exception 'chave_invalida' using errcode = '22023';
  end if;
  begin
    insert into public.cargo_permissoes (conta_id, cargo_id, chave)
    select distinct p_conta_id, v_cargo.id, k from unnest(coalesce(p_chaves, '{}')) k;
  exception when check_violation then
    raise exception 'chave_invalida' using errcode = '22023';
  end;

  return v_cargo.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Permissões: authenticated só lê (RLS); escrita só pela API (service role).
-- ---------------------------------------------------------------------------
revoke all on public.funil_membros from anon, authenticated;
grant select on public.funil_membros to authenticated;
grant all on public.funil_membros to service_role;
revoke all on public.alcance_sinais from anon, authenticated;
grant select on public.alcance_sinais to authenticated;
grant all on public.alcance_sinais to service_role;
revoke execute on function public.funil_membros_sinalizar() from public, anon, authenticated;

revoke execute on function
  public.alcance_do_membro(uuid),
  public.meu_alcance(),
  public.meus_funis(),
  public.vejo_estrutura_dos_funis(),
  public.salvar_cargo(uuid, uuid, text, text[], text, text)
from public, anon, authenticated;
grant execute on function public.meu_alcance(), public.meus_funis(), public.vejo_estrutura_dos_funis() to authenticated;
grant execute on function
  public.alcance_do_membro(uuid),
  public.meu_alcance(),
  public.meus_funis(),
  public.vejo_estrutura_dos_funis(),
  public.salvar_cargo(uuid, uuid, text, text[], text, text)
to service_role;

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.funil_membros enable row level security;
alter table public.alcance_sinais enable row level security;

-- Só a própria linha (é o que o Realtime entrega).
create policy alcance_sinais_select on public.alcance_sinais for select to authenticated
  using (conta_id = (select public.minha_conta()) and usuario_id = (select auth.uid()));

-- Quem está em cada funil é informação da conta (Configurações e o próprio alcance).
create policy funil_membros_select on public.funil_membros for select to authenticated
  using (conta_id = (select public.minha_conta()));

-- Funil legível: estrutura liberada (vê todos ou gestão), funil do alcance, ou funil de algum negócio que a pessoa
-- lê. A subconsulta em negocios passa pela policy de negocios, que já parte das conversas visíveis (hash de
-- conversas.lead_id sobre negocios da conta; roda uma vez por consulta, não por funil). Medido como cargo restrito
-- com 600 negócios: ~0,85 ms. A variante `conversas c join negocios n` ficou em ~1,3 ms: a policy de negocios
-- continua valendo dentro do join e varre conversas duas vezes.
-- Os initplans curto-circuitam: para quem vê todos, as subconsultas não chegam a rodar.
drop policy funis_select on public.funis;
create policy funis_select on public.funis for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and (
      (select public.vejo_estrutura_dos_funis())
      or id in (select public.meus_funis())
      or id in (select n.funil_id from public.negocios n)
    )
  );

-- Etapa legível = etapa de funil legível (a subconsulta passa pela policy de funis).
drop policy etapas_select on public.etapas;
create policy etapas_select on public.etapas for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and funil_id in (select f.id from public.funis f)
  );

-- ---------------------------------------------------------------------------
-- Dashboard com o alcance (só service_role; a API passa p_funil_ids para cargo com alcance_funis = proprios).
-- O corpo é o de 20261209230000_negocios.sql com o filtro p_funil_ids nos números de negócio e no "Funil agora".
-- A assinatura antiga sai: o PostgREST chama por nome, e p_funil_ids tem default (a API anterior continua valendo).
-- ---------------------------------------------------------------------------
drop function public.dashboard(uuid, timestamptz, timestamptz, uuid);

create or replace function public.dashboard(
  p_conta_id uuid,
  p_inicio timestamptz,
  p_fim timestamptz,
  p_funil_id uuid,
  p_funil_ids uuid[] default null
)
returns jsonb
language plpgsql stable security definer set search_path = '' set statement_timeout = '15s'
as $$
declare
  v_funil_agora uuid;
  v_resultado jsonb;
begin
  if p_inicio is null or p_fim is null or p_fim <= p_inicio then
    raise exception 'periodo_invalido' using errcode = '22023';
  end if;
  if p_fim - p_inicio > interval '366 days' then
    raise exception 'periodo_longo' using errcode = '22023';
  end if;
  if p_funil_id is not null and not exists (select 1 from public.funis f where f.id = p_funil_id and f.conta_id = p_conta_id) then
    raise exception 'funil_invalido' using errcode = '22023';
  end if;
  -- Funil escolhido fora do alcance: a API recusa antes (403); aqui, por defesa, o mesmo erro de funil inexistente.
  if p_funil_id is not null and p_funil_ids is not null and not (p_funil_id = any (p_funil_ids)) then
    raise exception 'funil_invalido' using errcode = '22023';
  end if;
  v_funil_agora := coalesce(p_funil_id, (
    select f.id from public.funis f
     where f.conta_id = p_conta_id and (p_funil_ids is null or f.id = any (p_funil_ids))
     order by f.criado_em, f.id limit 1));

  with
  -- Negócios fechados no período (pelo fechado_em), na etapa final em que estão.
  fechados as (
    select n.valor, e.tipo, n.ganho_por
      from public.negocios n
      join public.etapas e on e.id = n.etapa_id
     where n.conta_id = p_conta_id
       and n.fechado_em >= p_inicio and n.fechado_em < p_fim
       and e.tipo in ('ganho', 'perdido')
       and (p_funil_id is null or n.funil_id = p_funil_id)
       and (p_funil_ids is null or n.funil_id = any (p_funil_ids))
  ),
  abertos as (
    select count(*) as quantidade, coalesce(sum(n.valor), 0) as valor
      from public.negocios n
      join public.etapas e on e.id = n.etapa_id
     where n.conta_id = p_conta_id
       and e.tipo = 'normal'
       and (p_funil_id is null or n.funil_id = p_funil_id)
       and (p_funil_ids is null or n.funil_id = any (p_funil_ids))
  ),
  msgs as (
    select m.id, m.conversa_id, m.direcao, m.origem, m.enviado_por, m.status, m.criado_em
      from public.mensagens m
     where m.conta_id = p_conta_id
       and m.criado_em >= p_inicio and m.criado_em < p_fim
  ),
  -- Esperas: mensagem de entrada do período que é a primeira da conversa ou vem logo depois de uma saída.
  -- Resposta: a próxima saída humana (CRM com autor, ou celular), mesmo depois do fim do período.
  esperas as (
    select m.id, m.criado_em, r.criado_em as respondida_em, r.origem as resposta_origem, r.enviado_por as respondida_por
      from msgs m
      left join lateral (
        select p.direcao
          from public.mensagens p
         where p.conversa_id = m.conversa_id
           and p.criado_em <= m.criado_em
           and (p.criado_em < m.criado_em or (p.criado_em = m.criado_em and p.id < m.id))
         order by p.criado_em desc, p.id desc
         limit 1
      ) ant on true
      left join lateral (
        select s.criado_em, s.origem, s.enviado_por
          from public.mensagens s
         where s.conversa_id = m.conversa_id
           and s.direcao = 'saida'
           and s.status <> 'falhou'
           and (s.origem = 'celular' or (s.origem = 'crm' and s.enviado_por is not null))
           and s.criado_em > m.criado_em
         order by s.criado_em, s.id
         limit 1
      ) r on true
     where m.direcao = 'entrada'
       and (ant.direcao is null or ant.direcao = 'saida')
  ),
  respostas as (
    select e.resposta_origem, e.respondida_por, extract(epoch from (e.respondida_em - e.criado_em)) as segundos
      from esperas e
     where e.respondida_em is not null
  ),
  enviadas_por_usuario as (
    select m.enviado_por as usuario_id, count(*) as mensagens, count(distinct m.conversa_id) as conversas
      from msgs m
     where m.direcao = 'saida' and m.origem = 'crm' and m.enviado_por is not null and m.status <> 'falhou'
     group by m.enviado_por
  ),
  ganhos_por_usuario as (
    select f.ganho_por as usuario_id, count(*) as quantidade, coalesce(sum(f.valor), 0) as valor
      from fechados f
     where f.tipo = 'ganho' and f.ganho_por is not null
     group by f.ganho_por
  ),
  resposta_por_usuario as (
    select r.respondida_por as usuario_id,
           round(percentile_cont(0.5) within group (order by r.segundos)) as mediana
      from respostas r
     where r.resposta_origem = 'crm'
     group by r.respondida_por
  ),
  atendentes as (
    select mb.usuario_id, mb.nome,
           coalesce(ev.mensagens, 0) as mensagens, coalesce(ev.conversas, 0) as conversas,
           coalesce(g.quantidade, 0) as ganhos_qtd, coalesce(g.valor, 0) as ganhos_valor,
           rp.mediana
      from public.membros mb
      left join enviadas_por_usuario ev on ev.usuario_id = mb.usuario_id
      left join ganhos_por_usuario g on g.usuario_id = mb.usuario_id
      left join resposta_por_usuario rp on rp.usuario_id = mb.usuario_id
     where mb.conta_id = p_conta_id
  ),
  dias as (
    select d::date as dia
      from generate_series(
        (p_inicio at time zone 'America/Sao_Paulo')::date,
        ((p_fim - interval '1 microsecond') at time zone 'America/Sao_Paulo')::date,
        interval '1 day') d
  ),
  msgs_por_dia as (
    select (m.criado_em at time zone 'America/Sao_Paulo')::date as dia,
           count(*) filter (where m.direcao = 'entrada') as recebidas,
           count(*) filter (where m.direcao = 'saida' and m.status <> 'falhou') as enviadas,
           count(distinct m.conversa_id) filter (where m.direcao = 'entrada') as atendimentos
      from msgs m
     group by 1
  ),
  funil_agora as (
    select e.id, e.nome, e.posicao, count(n.id) as quantidade, coalesce(sum(n.valor), 0) as valor
      from public.etapas e
      left join public.negocios n on n.etapa_id = e.id
     where e.funil_id = v_funil_agora and e.conta_id = p_conta_id and e.tipo = 'normal'
     group by e.id, e.nome, e.posicao
  )
  select jsonb_build_object(
    'numeros', jsonb_build_object(
      'leads_novos', (select count(*) from public.leads l
                       where l.conta_id = p_conta_id and l.criado_em >= p_inicio and l.criado_em < p_fim),
      'atendimentos', (select count(distinct m.conversa_id) from msgs m where m.direcao = 'entrada'),
      'ganhos', (select jsonb_build_object('quantidade', count(*), 'valor', coalesce(sum(f.valor), 0))
                   from fechados f where f.tipo = 'ganho'),
      'perdidos', (select count(*) from fechados f where f.tipo = 'perdido'),
      'ticket_medio', (select round(avg(f.valor), 2) from fechados f where f.tipo = 'ganho' and f.valor is not null),
      'conversao', (select case when count(*) = 0 then null
                                else round(count(*) filter (where f.tipo = 'ganho')::numeric / count(*), 4) end
                      from fechados f),
      'em_aberto', (select jsonb_build_object('quantidade', a.quantidade, 'valor', a.valor) from abertos a)
    ),
    'atendentes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'usuario_id', a.usuario_id,
               'nome', a.nome,
               'mensagens_enviadas', a.mensagens,
               'conversas_atendidas', a.conversas,
               'ganhos', jsonb_build_object('quantidade', a.ganhos_qtd, 'valor', a.ganhos_valor),
               'primeira_resposta_mediana_segundos', a.mediana
             ) order by a.mensagens desc, a.ganhos_valor desc, a.nome, a.usuario_id)
        from atendentes a), '[]'::jsonb),
    'primeira_resposta', jsonb_build_object(
      'mediana_segundos', (select round(percentile_cont(0.5) within group (order by r.segundos)) from respostas r),
      'respostas', (select count(*) from respostas),
      'esperas', (select count(*) from esperas)
    ),
    'por_dia', coalesce((
      select jsonb_agg(jsonb_build_object(
               'dia', to_char(d.dia, 'YYYY-MM-DD'),
               'recebidas', coalesce(md.recebidas, 0),
               'enviadas', coalesce(md.enviadas, 0),
               'atendimentos', coalesce(md.atendimentos, 0)
             ) order by d.dia)
        from dias d left join msgs_por_dia md on md.dia = d.dia), '[]'::jsonb),
    'funil_agora', case when v_funil_agora is null then null else jsonb_build_object(
      'funil_id', v_funil_agora,
      'etapas', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'etapa_id', fa.id, 'nome', fa.nome, 'posicao', fa.posicao,
                 'quantidade', fa.quantidade, 'valor', fa.valor
               ) order by fa.posicao)
          from funil_agora fa), '[]'::jsonb)
    ) end
  ) into v_resultado;

  return v_resultado;
end;
$$;

revoke execute on function public.dashboard(uuid, timestamptz, timestamptz, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.dashboard(uuid, timestamptz, timestamptz, uuid, uuid[]) to service_role;

-- ---------------------------------------------------------------------------
-- Realtime: só o aviso por pessoa (funil_membros fica de fora).
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.alcance_sinais;

commit;
