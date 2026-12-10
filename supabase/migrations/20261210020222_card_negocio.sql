-- Card do negócio completo (docs/plano-card-negocio.md, seção 2).
--   * negocios.numero: sequência por conta (#1, #2…) em conta_contadores; nunca reaproveita. Backfill por criado_em, id.
--   * negocios.valor_manual: com false, a soma dos itens sobrescreve o valor (trigger em negocio_itens).
--     Backfill: valor preenchido = manual. Negócio criado com valor também nasce manual.
--   * produtos (catálogo por conta, arquivável) e negocio_itens (produto × quantidade × preço copiado do catálogo).
--   * negocio_atividades: título, vencimento, responsável (membro), feita/não feita.
--   * funil_campos (campos adicionais por funil) e negocio_campo_valores (valores por negócio; ficam guardados
--     quando o negócio muda de funil).
--   * Catálogo de cargos: produtos.gerenciar (ninguém ganha; Administrador tem por acesso total).
-- Regra de acesso igual às outras migrations: authenticated só lê (RLS); toda escrita passa pela API (service role).
--
-- Transação explícita. Locks antes de qualquer DDL: access exclusive nas tabelas que mudam (negocios ganha colunas
-- e trigger; cargo_permissoes troca de constraint); share row exclusive nos alvos de FK das tabelas novas.
-- Se abortar por lock_timeout ou deadlock, nada fica pela metade: basta reaplicar.
begin;
set local lock_timeout = '5s';
lock table public.negocios, public.cargo_permissoes in access exclusive mode;
lock table public.contas, public.funis, public.membros in share row exclusive mode;
lock table auth.users in share row exclusive mode;

-- ---------------------------------------------------------------------------
-- Numeração por conta
-- ---------------------------------------------------------------------------
-- Último número dado por conta. Sem policy: só negocios_numerar lê e grava.
create table public.conta_contadores (
  conta_id uuid primary key references public.contas (id) on delete cascade,
  ultimo_negocio integer not null default 0 check (ultimo_negocio >= 0)
);

-- As duas colunas novas (numero e valor_manual, da seção seguinte) num único update: negocios fica travada
-- (access exclusive) durante o backfill, e cada update reescreve a tabela e os índices.
alter table public.negocios add column numero integer, add column valor_manual boolean not null default false;

with numerados as (
  select n.id, row_number() over (partition by n.conta_id order by n.criado_em, n.id) as numero
    from public.negocios n
)
update public.negocios n set numero = x.numero, valor_manual = (n.valor is not null)
  from numerados x where x.id = n.id;

insert into public.conta_contadores (conta_id, ultimo_negocio)
select n.conta_id, max(n.numero) from public.negocios n group by n.conta_id;

-- O default 0 nunca fica gravado (negocios_numerar sobrescreve; o check confirma): só deixa numero opcional no
-- insert para quem grava (e nos tipos gerados).
alter table public.negocios alter column numero set not null, alter column numero set default 0,
  add constraint negocios_numero_positivo check (numero >= 1);
alter table public.negocios add constraint negocios_conta_numero_unico unique (conta_id, numero);

-- Dá o próximo número da conta. A linha do contador fica travada até o fim da transação: inserts da mesma conta
-- esperam um pelo outro (sem buraco por corrida; um rollback devolve o número, mas excluir o negócio não).
-- Sempre sobrescreve o numero vindo no insert.
create or replace function public.negocios_numerar()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.conta_contadores as c (conta_id, ultimo_negocio) values (new.conta_id, 1)
  on conflict (conta_id) do update set ultimo_negocio = c.ultimo_negocio + 1
  returning c.ultimo_negocio into new.numero;
  return new;
end;
$$;
create trigger negocios_numerar before insert on public.negocios
  for each row execute function public.negocios_numerar();

-- ---------------------------------------------------------------------------
-- Valor manual × soma dos itens
-- ---------------------------------------------------------------------------
-- valor_manual: coluna e backfill (true onde já há valor) junto com numero, acima.

-- Negócio criado com valor (criação manual) nasce manual: a soma dos itens não sobrescreve o que foi digitado.
create or replace function public.negocios_valor_manual_inicial()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.valor_manual := new.valor_manual or new.valor is not null;
  return new;
end;
$$;
create trigger negocios_valor_manual_inicial before insert on public.negocios
  for each row execute function public.negocios_valor_manual_inicial();

-- ---------------------------------------------------------------------------
-- Produtos e itens
-- ---------------------------------------------------------------------------
create table public.produtos (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.contas (id) on delete cascade,
  nome text not null check (char_length(trim(nome)) between 1 and 120),
  -- BRL. Mudar o preço não mexe nos itens (o item guarda o preço copiado).
  preco numeric(14, 2) not null check (preco >= 0),
  -- Arquivado: some da escolha, continua nos itens. Produto com itens não se apaga (FK restrict).
  arquivado_em timestamptz,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (id, conta_id)
);
-- Nome único entre os ativos (arquivado libera o nome).
create unique index produtos_conta_nome_unico on public.produtos (conta_id, lower(trim(nome))) where arquivado_em is null;
create index produtos_conta_idx on public.produtos (conta_id);
create trigger produtos_atualizado_em before update on public.produtos
  for each row execute function public.tocar_atualizado_em();

create table public.negocio_itens (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.contas (id) on delete cascade,
  negocio_id uuid not null,
  produto_id uuid not null,
  quantidade integer not null check (quantidade between 1 and 99999),
  -- Copiado do catálogo ao adicionar; editável no item.
  preco numeric(14, 2) not null check (preco >= 0),
  -- clock_timestamp: "primeiro item" (link do card) não empata dentro da transação.
  criado_em timestamptz not null default clock_timestamp(),
  atualizado_em timestamptz not null default now(),
  unique (negocio_id, produto_id),
  foreign key (negocio_id, conta_id) references public.negocios (id, conta_id) on delete cascade,
  -- no action (e não restrict): produto em uso não se apaga, mas a checagem fica para o fim do comando, depois das
  -- cascatas da exclusão da conta (que apagam negócios e itens antes ou depois de produtos, conforme a ordem dos triggers).
  foreign key (produto_id, conta_id) references public.produtos (id, conta_id)
);
create index negocio_itens_negocio_idx on public.negocio_itens (negocio_id, criado_em);
create index negocio_itens_produto_idx on public.negocio_itens (produto_id);
create index negocio_itens_conta_idx on public.negocio_itens (conta_id);
create trigger negocio_itens_atualizado_em before update on public.negocio_itens
  for each row execute function public.tocar_atualizado_em();

-- Negócio com valor_manual = false e ao menos um item: valor = soma(quantidade × preço). Sem itens o valor fica.
-- Na exclusão do negócio (cascade) o update não acha a linha e não faz nada.
create or replace function public.negocio_itens_somar()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  if tg_op = 'INSERT' then
    v_ids := array[new.negocio_id];
  elsif tg_op = 'DELETE' then
    v_ids := array[old.negocio_id];
  else
    v_ids := array[new.negocio_id, old.negocio_id];
  end if;

  -- Trava os negócios antes de somar (comando separado): em read committed a soma abaixo pega snapshot novo e enxerga
  -- itens que outra transação incluiu e já confirmou enquanto esta esperava a trava (sem atualização perdida).
  perform 1 from public.negocios where id = any (v_ids) order by id for update;

  update public.negocios n
     set valor = s.soma
    from (select i.negocio_id, sum(i.quantidade * i.preco) as soma
            from public.negocio_itens i
           where i.negocio_id = any (v_ids)
           group by i.negocio_id) s
   where n.id = s.negocio_id
     and not n.valor_manual
     and n.valor is distinct from s.soma;
  return null;
end;
$$;
create trigger negocio_itens_somar after insert or update or delete on public.negocio_itens
  for each row execute function public.negocio_itens_somar();

-- "Usar soma dos produtos": volta o negócio para automático e recalcula. Devolve o valor.
-- Erros: negocio_inexistente (P0002), sem_itens (55000).
create or replace function public.usar_soma_negocio(p_conta_id uuid, p_negocio_id uuid)
returns numeric
language plpgsql security definer set search_path = ''
as $$
declare
  v_soma numeric;
begin
  perform 1 from public.negocios where id = p_negocio_id and conta_id = p_conta_id for update;
  if not found then
    raise exception 'negocio_inexistente' using errcode = 'P0002';
  end if;

  select sum(i.quantidade * i.preco) into v_soma from public.negocio_itens i where i.negocio_id = p_negocio_id;
  if v_soma is null then
    raise exception 'sem_itens' using errcode = '55000';
  end if;

  update public.negocios set valor_manual = false, valor = v_soma where id = p_negocio_id
  returning valor into v_soma;
  return v_soma;
end;
$$;

-- ---------------------------------------------------------------------------
-- Atividades
-- ---------------------------------------------------------------------------
create table public.negocio_atividades (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.contas (id) on delete cascade,
  negocio_id uuid not null,
  titulo text not null check (char_length(trim(titulo)) between 1 and 200),
  vence_em timestamptz not null,
  -- Membro da conta; sai da conta → atividade fica sem responsável.
  responsavel_id uuid,
  feita_em timestamptz,
  feita_por uuid references auth.users (id) on delete set null,
  criado_por uuid references auth.users (id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  foreign key (negocio_id, conta_id) references public.negocios (id, conta_id) on delete cascade,
  foreign key (conta_id, responsavel_id) references public.membros (conta_id, usuario_id) on delete set null (responsavel_id)
);
-- Próxima pendente do card.
create index negocio_atividades_pendentes_idx on public.negocio_atividades (negocio_id, vence_em) where feita_em is null;
create index negocio_atividades_negocio_idx on public.negocio_atividades (negocio_id, criado_em);
create index negocio_atividades_responsavel_idx on public.negocio_atividades (responsavel_id) where responsavel_id is not null;
create index negocio_atividades_conta_idx on public.negocio_atividades (conta_id);
create index negocio_atividades_feita_por_idx on public.negocio_atividades (feita_por) where feita_por is not null;
create index negocio_atividades_criado_por_idx on public.negocio_atividades (criado_por) where criado_por is not null;
create trigger negocio_atividades_atualizado_em before update on public.negocio_atividades
  for each row execute function public.tocar_atualizado_em();

-- ---------------------------------------------------------------------------
-- Campos adicionais por funil
-- ---------------------------------------------------------------------------
-- Opções de campo lista: 1–50, cada uma com 1–60 caracteres (sem contar espaços nas pontas), sem nulos nem repetidas.
create or replace function public.funil_campo_opcoes_validas(p_opcoes text[])
returns boolean
language sql immutable set search_path = ''
as $$
  select coalesce(array_ndims(p_opcoes), 0) = 1
     and cardinality(p_opcoes) between 1 and 50
     and not exists (select 1 from unnest(p_opcoes) o where o is null or char_length(trim(o)) not between 1 and 60)
     and (select count(distinct o) from unnest(p_opcoes) o) = cardinality(p_opcoes);
$$;

create table public.funil_campos (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.contas (id) on delete cascade,
  funil_id uuid not null,
  nome text not null check (char_length(trim(nome)) between 1 and 60),
  -- Não muda depois de criado (a API não aceita troca).
  tipo text not null check (tipo in ('texto', 'numero', 'data', 'lista', 'sim_nao')),
  opcoes text[],
  posicao integer not null default 0,
  criado_em timestamptz not null default now(),
  unique (id, conta_id),
  unique (id, funil_id),
  foreign key (funil_id, conta_id) references public.funis (id, conta_id) on delete cascade,
  constraint funil_campos_opcoes check (
    case when tipo = 'lista' then opcoes is not null and public.funil_campo_opcoes_validas(opcoes)
         else opcoes is null end
  )
);
create unique index funil_campos_funil_nome_unico on public.funil_campos (funil_id, lower(trim(nome)));
create index funil_campos_conta_idx on public.funil_campos (conta_id);

-- Formato do valor por tipo é validado na API; o banco só garante escalar.
create table public.negocio_campo_valores (
  negocio_id uuid not null,
  campo_id uuid not null,
  conta_id uuid not null references public.contas (id) on delete cascade,
  valor jsonb not null check (jsonb_typeof(valor) in ('string', 'number', 'boolean')),
  atualizado_por uuid references auth.users (id) on delete set null,
  atualizado_em timestamptz not null default now(),
  primary key (negocio_id, campo_id),
  foreign key (negocio_id, conta_id) references public.negocios (id, conta_id) on delete cascade,
  foreign key (campo_id, conta_id) references public.funil_campos (id, conta_id) on delete cascade
);
create index negocio_campo_valores_campo_idx on public.negocio_campo_valores (campo_id);
create index negocio_campo_valores_conta_idx on public.negocio_campo_valores (conta_id);
create index negocio_campo_valores_atualizado_por_idx on public.negocio_campo_valores (atualizado_por)
  where atualizado_por is not null;
create trigger negocio_campo_valores_atualizado_em before update on public.negocio_campo_valores
  for each row execute function public.tocar_atualizado_em();

-- ---------------------------------------------------------------------------
-- Catálogo de cargos: produtos.gerenciar (grupo Configurações). Não entra em criar_cargos_padrao.
-- ---------------------------------------------------------------------------
alter table public.cargo_permissoes drop constraint cargo_permissoes_chave_valida;
alter table public.cargo_permissoes add constraint cargo_permissoes_chave_valida check (chave in (
  'mensagens.ver',
  'mensagens.enviar',
  'conversas.ver_todas',
  'conversas.iniciar',
  'conversas.transferir',
  'funil.ver',
  'funil.mover',
  'negocios.editar',
  'negocios.excluir',
  'leads.ver',
  'leads.editar',
  'leads.excluir',
  'automacoes.ver',
  'automacoes.editar',
  'dashboard.ver',
  'conexoes.gerenciar',
  'funis.gerenciar',
  'tags.gerenciar',
  'produtos.gerenciar'
));

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on public.produtos, public.negocio_itens, public.negocio_atividades, public.funil_campos,
  public.negocio_campo_valores from public, anon, authenticated;
grant select on public.produtos, public.negocio_itens, public.negocio_atividades, public.funil_campos,
  public.negocio_campo_valores to authenticated;
grant all on public.produtos, public.negocio_itens, public.negocio_atividades, public.funil_campos,
  public.negocio_campo_valores to service_role;
-- Contador: só a função de numeração (security definer) mexe.
revoke all on public.conta_contadores from public, anon, authenticated, service_role;

revoke execute on function public.negocios_numerar() from public, anon, authenticated;
revoke execute on function public.negocios_valor_manual_inicial() from public, anon, authenticated;
revoke execute on function public.negocio_itens_somar() from public, anon, authenticated;
revoke execute on function public.usar_soma_negocio(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.funil_campo_opcoes_validas(text[]) from public, anon, authenticated;

grant execute on function public.negocios_numerar() to service_role;
grant execute on function public.negocios_valor_manual_inicial() to service_role;
grant execute on function public.negocio_itens_somar() to service_role;
grant execute on function public.usar_soma_negocio(uuid, uuid) to service_role;
-- Chamada pela check constraint de funil_campos no insert/update da API.
grant execute on function public.funil_campo_opcoes_validas(text[]) to service_role;

-- ---------------------------------------------------------------------------
-- RLS (somente leitura). Catálogo de produtos e campos do funil: todo membro da conta. Itens, atividades e valores
-- seguem o negócio (mesma forma de negocio_arquivos_select).
-- ---------------------------------------------------------------------------
alter table public.conta_contadores enable row level security;
alter table public.produtos enable row level security;
alter table public.negocio_itens enable row level security;
alter table public.negocio_atividades enable row level security;
alter table public.funil_campos enable row level security;
alter table public.negocio_campo_valores enable row level security;

create policy produtos_select on public.produtos for select to authenticated
  using (conta_id = (select public.minha_conta()));
create policy funil_campos_select on public.funil_campos for select to authenticated
  using (conta_id = (select public.minha_conta()));
create policy negocio_itens_select on public.negocio_itens for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and ((select public.sou_admin()) or negocio_id in (select n.id from public.negocios n))
  );
create policy negocio_atividades_select on public.negocio_atividades for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and ((select public.sou_admin()) or negocio_id in (select n.id from public.negocios n))
  );
create policy negocio_campo_valores_select on public.negocio_campo_valores for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and ((select public.sou_admin()) or negocio_id in (select n.id from public.negocios n))
  );

-- ---------------------------------------------------------------------------
-- Realtime (eventos DELETE chegam só com a chave primária; o front ignora ids que não conhece)
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.produtos, public.negocio_itens, public.negocio_atividades,
  public.funil_campos, public.negocio_campo_valores;

commit;
