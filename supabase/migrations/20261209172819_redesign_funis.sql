-- Redesign do funil (docs/plano-redesign-funis.md, seção 1).
--
-- * funil_grupos: grupos da barra "Pipelines" (nome 1..60, único por conta sem diferenciar maiúsculas; posicao).
--   Cada funil fica em no máximo um grupo (funis.grupo_id); sem grupo = "Sem grupo". Apagar o grupo devolve os
--   funis para "Sem grupo" (on delete set null só da coluna grupo_id, como em automacao_grupos).
-- * funis.posicao: ordem do funil na barra (backfill por criado_em em cada conta). Funil novo vai para o fim.
-- * funis.descricao: texto livre opcional (até 200 caracteres).
-- * etapas.cor: nome da cor na paleta de etapas. O front mapeia para o token CSS --color-etapa-<nome>.
--   Backfill = a cor que o front mostra hoje (corDaEtapa em apps/web/src/features/funil/cores-etapa.ts):
--   ganho → verde, perdido → vermelho, normal → rotação pelo índice 0-based da etapa no funil (i % 10).
-- * reordenar_funis, reordenar_funil_grupos, duplicar_funil.
-- * Índices do quadro em leads: migration seguinte (20261209172820_redesign_funis_indices.sql).
-- * funis, etapas e funil_grupos entram no Realtime.
--
-- Escrita direta em SQL sem posicao/cor (testes, funções antigas) continua valendo: um trigger before insert
-- preenche o valor padrão. A API sempre manda os dois.

-- Transação explícita e travas antes de qualquer DDL (padrão de 20261208160000_permissoes_conexao.sql).
-- Ordem das travas = ordem do webhook (registrar_mensagem_recebida): leads antes de funis e etapas, para não
-- haver deadlock com uma mensagem chegando durante o deploy. Os índices novos de leads ficam em
-- 20261209172820_redesign_funis_indices.sql, que só trava leads.
begin;
set local lock_timeout = '5s';
lock table public.leads in share mode;
lock table public.funis, public.etapas in access exclusive mode;
-- O backfill de etapas.cor dispara o trigger diferido etapas_validar_funil; imediato para o alter table
-- logo depois não encontrar eventos pendentes.
set constraints all immediate;

-- ---------------------------------------------------------------------------
-- Paleta de etapas
-- ---------------------------------------------------------------------------
-- Rotação das etapas normais: a mesma ordem de --color-etapa-1..10 de hoje
-- (blue, violet, amber, cyan, pink, indigo, orange, teal, fuchsia, sky).
-- Fora da rotação: verde (ganho) e vermelho (perdido).
create or replace function public.cor_padrao_etapa(p_tipo public.etapa_tipo, p_indice integer)
returns text
language sql immutable set search_path = ''
as $$
  select case p_tipo
    when 'ganho' then 'verde'
    when 'perdido' then 'vermelho'
    else (array['azul', 'violeta', 'ambar', 'ciano', 'rosa', 'indigo', 'laranja', 'teal', 'roxo', 'celeste'])
           [(greatest(coalesce(p_indice, 0), 0) % 10) + 1]
  end;
$$;

-- ---------------------------------------------------------------------------
-- Grupos de funis
-- ---------------------------------------------------------------------------
create table public.funil_grupos (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.contas (id) on delete cascade,
  nome text not null check (length(trim(nome)) between 1 and 60),
  posicao integer not null,
  criado_em timestamptz not null default now(),
  unique (id, conta_id)
);
create unique index funil_grupos_nome_unico on public.funil_grupos (conta_id, lower(trim(nome)));
create index funil_grupos_conta_idx on public.funil_grupos (conta_id, posicao);

-- ---------------------------------------------------------------------------
-- Funis: grupo, posição e descrição
-- ---------------------------------------------------------------------------
alter table public.funis
  add column grupo_id uuid,
  add column posicao integer,
  add column descricao text check (descricao is null or length(descricao) <= 200),
  add constraint funis_grupo_fk
    foreign key (grupo_id, conta_id) references public.funil_grupos (id, conta_id) on delete set null (grupo_id);

update public.funis f
   set posicao = r.nova
  from (select id, row_number() over (partition by conta_id order by criado_em, id) as nova from public.funis) r
 where f.id = r.id;

alter table public.funis alter column posicao set not null;
create index funis_grupo_idx on public.funis (grupo_id) where grupo_id is not null;
create index funis_conta_posicao_idx on public.funis (conta_id, posicao);

-- ---------------------------------------------------------------------------
-- Etapas: cor
-- ---------------------------------------------------------------------------
alter table public.etapas add column cor text;

update public.etapas e
   set cor = public.cor_padrao_etapa(e.tipo, r.indice)
  from (select id, (row_number() over (partition by funil_id order by posicao, id) - 1)::integer as indice
          from public.etapas) r
 where e.id = r.id;

alter table public.etapas
  alter column cor set not null,
  add constraint etapas_cor_check check (cor in (
    'azul', 'violeta', 'ambar', 'ciano', 'rosa', 'indigo', 'laranja', 'teal', 'roxo', 'celeste', 'verde', 'vermelho'
  ));

-- ---------------------------------------------------------------------------
-- Valores padrão na inserção (posicao do funil e do grupo, cor da etapa)
-- ---------------------------------------------------------------------------
-- A posição nova é a última da conta + 1. A trava da linha da conta (no key update não conflita com a
-- key share das FKs) serializa as inserções da mesma conta, sem posição repetida por corrida.
create or replace function public.funis_posicao_padrao()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.posicao is null then
    perform 1 from public.contas where id = new.conta_id for no key update;
    select coalesce(max(f.posicao), 0) + 1 into new.posicao from public.funis f where f.conta_id = new.conta_id;
  end if;
  return new;
end;
$$;

create trigger funis_posicao_padrao
  before insert on public.funis
  for each row execute function public.funis_posicao_padrao();

create or replace function public.funil_grupos_posicao_padrao()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.posicao is null then
    perform 1 from public.contas where id = new.conta_id for no key update;
    select coalesce(max(g.posicao), 0) + 1 into new.posicao from public.funil_grupos g where g.conta_id = new.conta_id;
  end if;
  return new;
end;
$$;

create trigger funil_grupos_posicao_padrao
  before insert on public.funil_grupos
  for each row execute function public.funil_grupos_posicao_padrao();

-- Etapa sem cor: ganho/perdido pelo tipo; normal pela rotação no índice que ela ocupa no funil
-- (quantas etapas o funil já tem com posição menor).
create or replace function public.etapas_cor_padrao()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_indice integer;
begin
  if new.cor is null then
    select count(*)::integer into v_indice from public.etapas e
     where e.funil_id = new.funil_id and e.posicao < new.posicao;
    new.cor := public.cor_padrao_etapa(new.tipo, v_indice);
  end if;
  return new;
end;
$$;

create trigger etapas_cor_padrao
  before insert on public.etapas
  for each row execute function public.etapas_cor_padrao();

-- ---------------------------------------------------------------------------
-- criar_funil: posição no fim da conta e cores das etapas padrão
-- ---------------------------------------------------------------------------
create or replace function public.criar_funil(p_conta_id uuid, p_nome text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_funil uuid;
  v_posicao integer;
begin
  perform 1 from public.contas where id = p_conta_id for no key update;
  select coalesce(max(posicao), 0) + 1 into v_posicao from public.funis where conta_id = p_conta_id;
  insert into public.funis (conta_id, nome, posicao) values (p_conta_id, trim(p_nome), v_posicao) returning id into v_funil;
  insert into public.etapas (conta_id, funil_id, nome, posicao, tipo, cor) values
    (p_conta_id, v_funil, 'Novo', 1, 'normal', 'azul'),
    (p_conta_id, v_funil, 'Em atendimento', 2, 'normal', 'violeta'),
    (p_conta_id, v_funil, 'Ganho', 3, 'ganho', 'verde'),
    (p_conta_id, v_funil, 'Perdido', 4, 'perdido', 'vermelho');
  return v_funil;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reordenar funis e grupos: p_ids precisa conter exatamente os funis (grupos) da conta.
-- Erros: ordem_invalida (22023).
-- ---------------------------------------------------------------------------
create or replace function public.reordenar_funis(p_conta_id uuid, p_ids uuid[])
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.contas where id = p_conta_id for no key update;
  if (select count(*) from public.funis where conta_id = p_conta_id) <> coalesce(array_length(p_ids, 1), 0)
     or exists (select 1 from public.funis where conta_id = p_conta_id and not (id = any (p_ids)))
     or (select count(distinct x) from unnest(p_ids) x) <> array_length(p_ids, 1) then
    raise exception 'ordem_invalida' using errcode = '22023';
  end if;

  update public.funis f
     set posicao = o.ordem
    from unnest(p_ids) with ordinality as o(id, ordem)
   where f.id = o.id and f.conta_id = p_conta_id and f.posicao <> o.ordem;
end;
$$;

create or replace function public.reordenar_funil_grupos(p_conta_id uuid, p_ids uuid[])
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.contas where id = p_conta_id for no key update;
  if (select count(*) from public.funil_grupos where conta_id = p_conta_id) <> coalesce(array_length(p_ids, 1), 0)
     or exists (select 1 from public.funil_grupos where conta_id = p_conta_id and not (id = any (p_ids)))
     or (select count(distinct x) from unnest(p_ids) x) <> array_length(p_ids, 1) then
    raise exception 'ordem_invalida' using errcode = '22023';
  end if;

  update public.funil_grupos g
     set posicao = o.ordem
    from unnest(p_ids) with ordinality as o(id, ordem)
   where g.id = o.id and g.conta_id = p_conta_id and g.posicao <> o.ordem;
end;
$$;

-- ---------------------------------------------------------------------------
-- Duplicar funil: mesmo grupo e descrição, etapas copiadas (nome, tipo, cor, posição), sem leads.
-- O novo funil vai para o fim da conta. Erros: funil_inexistente (P0002).
-- ---------------------------------------------------------------------------
create or replace function public.duplicar_funil(p_conta_id uuid, p_funil_id uuid, p_nome text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_origem public.funis%rowtype;
  v_funil uuid;
  v_posicao integer;
begin
  perform 1 from public.contas where id = p_conta_id for no key update;
  select * into v_origem from public.funis where id = p_funil_id and conta_id = p_conta_id;
  if not found then
    raise exception 'funil_inexistente' using errcode = 'P0002';
  end if;

  select coalesce(max(posicao), 0) + 1 into v_posicao from public.funis where conta_id = p_conta_id;
  insert into public.funis (conta_id, nome, descricao, grupo_id, posicao)
  values (p_conta_id, trim(p_nome), v_origem.descricao, v_origem.grupo_id, v_posicao)
  returning id into v_funil;

  insert into public.etapas (conta_id, funil_id, nome, tipo, cor, posicao)
  select p_conta_id, v_funil, e.nome, e.tipo, e.cor, e.posicao
    from public.etapas e
   where e.funil_id = v_origem.id;

  return v_funil;
end;
$$;

-- ---------------------------------------------------------------------------
-- Permissões (mesmo padrão): authenticated só lê, pela RLS; escrita só pela API (service role).
-- ---------------------------------------------------------------------------
revoke all on public.funil_grupos from anon, authenticated;
revoke execute on function
  public.cor_padrao_etapa(public.etapa_tipo, integer),
  public.funis_posicao_padrao(),
  public.funil_grupos_posicao_padrao(),
  public.etapas_cor_padrao(),
  public.criar_funil(uuid, text),
  public.reordenar_funis(uuid, uuid[]),
  public.reordenar_funil_grupos(uuid, uuid[]),
  public.duplicar_funil(uuid, uuid, text)
from public, anon, authenticated;

grant select on public.funil_grupos to authenticated;
grant all on public.funil_grupos to service_role;
grant execute on function
  public.cor_padrao_etapa(public.etapa_tipo, integer),
  public.criar_funil(uuid, text),
  public.reordenar_funis(uuid, uuid[]),
  public.reordenar_funil_grupos(uuid, uuid[]),
  public.duplicar_funil(uuid, uuid, text)
to service_role;

-- ---------------------------------------------------------------------------
-- RLS (somente leitura): qualquer membro da conta vê os grupos, como os funis.
-- ---------------------------------------------------------------------------
alter table public.funil_grupos enable row level security;

create policy funil_grupos_select on public.funil_grupos for select to authenticated
  using (conta_id = (select public.minha_conta()));

-- ---------------------------------------------------------------------------
-- Realtime: a barra de pipelines e o quadro acompanham o que outra pessoa muda (RLS vale no Realtime).
-- Mesma limitação da fundação: DELETE chega só com a chave primária; o front só invalida a consulta.
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.funis, public.etapas, public.funil_grupos;

commit;
