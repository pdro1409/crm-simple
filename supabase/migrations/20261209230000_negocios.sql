-- Negócios (docs/decisoes/negocios.md): o card do funil deixa de ser o lead e passa a ser um negócio.
--   * negocios: um lead pode ter vários (abertos ou fechados), cada um com funil, etapa, título, valor, fechado_em
--     e ganho_por. Aberto = etapa 'normal'; fechado = etapa 'ganho' ou 'perdido'.
--   * negocio_arquivos: arquivos do negócio (bucket privado 'negocios', policy em 20261209230001_negocios_storage.sql).
--   * lead_movimentos, automacao_eventos e automacao_execucoes ganham negocio_id.
--   * Entrada e reentrada (só em registrar_mensagem_recebida): lead sem negócio aberto no funil de entrada da conexão
--     ganha um negócio novo na etapa de entrada. Negócio fechado nunca é reaberto automaticamente.
--   * Automações: o gatilho de etapa é do negócio (reentrada do fluxo por negócio); saídas etapaFinal e
--     saiuEtapaGatilho olham o negócio da execução; o nó "mover etapa" move ou cria negócio.
--   * Funções novas: criar_negocio, mover_negocio, excluir_negocio, dashboard; view lead_totais.
--   * Catálogo de cargos: negocios.editar, negocios.excluir, dashboard.ver.
-- Regra de acesso igual às outras migrations: authenticated só lê (RLS); toda escrita passa pela API (service role).
--
-- Expandir/contrair: leads.funil_id/etapa_id FICAM (passam a aceitar null) e são sincronizadas por trigger com o
-- negócio principal do lead (aberto mais recente; senão o mais recente). A API antiga continua lendo essas colunas e
-- chamando mover_lead (que passa a mover o negócio). Um lead inserido com etapa_id e sem negócio ganha um no fim da
-- transação (constraint trigger adiada). Tudo isso sai na contração, depois do deploy.
--
-- Ordem de travas (a mesma das outras funções): travar_lead (advisory) → leads → negocios → conversas
-- → automacao_execucoes.
--
-- Transação explícita (padrão de 20261208160000_permissoes_conexao.sql). Locks antes de qualquer DDL, na ordem da
-- aplicação (leads antes de lead_movimentos e dos eventos), como em 20261208161254_automacoes.sql:
--  * access exclusive nas tabelas que mudam de coluna, ganham trigger ou trocam de constraint/índice;
--  * share row exclusive nos alvos de FK das tabelas novas (contas, funis, etapas, auth.users).
-- Se abortar por lock_timeout ou deadlock, nada fica pela metade: basta reaplicar.
begin;
set local lock_timeout = '5s';
lock table public.leads, public.lead_movimentos, public.automacao_eventos, public.automacao_execucoes,
  public.cargo_permissoes in access exclusive mode;
lock table public.contas, public.funis, public.etapas in share row exclusive mode;
lock table auth.users in share row exclusive mode;

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------
create table public.negocios (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.contas (id) on delete cascade,
  lead_id uuid not null,
  funil_id uuid not null,
  etapa_id uuid not null,
  -- Vazio = o card mostra o nome do lead.
  titulo text check (titulo is null or char_length(trim(titulo)) between 1 and 120),
  -- BRL.
  valor numeric(14, 2) check (valor is null or valor >= 0),
  -- Instante em que entrou em ganho/perdido; limpo ao voltar para etapa normal.
  fechado_em timestamptz,
  -- No movimento para ganho: quem moveu; se automático, o responsável da conversa mais recente do lead.
  ganho_por uuid references auth.users (id) on delete set null,
  criado_por uuid references auth.users (id) on delete set null,
  -- Cópia de leads.ultima_mensagem_em (ordena a coluna do quadro sem join). Mantida por trigger.
  ultima_mensagem_em timestamptz,
  -- clock_timestamp: "mais recente" (negócio principal, regra do nó mover etapa) não empata dentro da transação.
  criado_em timestamptz not null default clock_timestamp(),
  atualizado_em timestamptz not null default now(),
  unique (id, conta_id),
  foreign key (lead_id, conta_id) references public.leads (id, conta_id) on delete cascade,
  foreign key (funil_id, conta_id) references public.funis (id, conta_id),
  foreign key (etapa_id, funil_id) references public.etapas (id, funil_id)
);
create index negocios_etapa_idx on public.negocios (etapa_id, ultima_mensagem_em desc nulls last);
-- Ordenação do quadro por criação dentro da etapa e intervalo (negocios.criado_em); equivalente, em negocios, ao
-- leads_etapa_criado_idx do redesign (20261209172820_redesign_funis_indices.sql). A ordem por nome é a do lead
-- (embed para-um no PostgREST): não há índice que a sirva a partir de negocios.
create index negocios_etapa_criado_idx on public.negocios (etapa_id, criado_em desc);
create index negocios_lead_idx on public.negocios (lead_id);
create index negocios_conta_fechado_idx on public.negocios (conta_id, fechado_em);
create index negocios_funil_idx on public.negocios (funil_id);
create index negocios_ganho_por_idx on public.negocios (ganho_por) where ganho_por is not null;
create index negocios_criado_por_idx on public.negocios (criado_por) where criado_por is not null;

-- Caminho no Storage: {conta_id}/{negocio_id}/{arquivo}. A API grava e apaga o objeto.
create table public.negocio_arquivos (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.contas (id) on delete cascade,
  negocio_id uuid not null,
  nome text not null check (char_length(trim(nome)) between 1 and 200),
  path text not null unique,
  mime text not null,
  tamanho bigint not null check (tamanho >= 0),
  enviado_por uuid references auth.users (id) on delete set null,
  criado_em timestamptz not null default now(),
  foreign key (negocio_id, conta_id) references public.negocios (id, conta_id) on delete cascade,
  constraint negocio_arquivos_caminho check (
    split_part(path, '/', 1) = conta_id::text and split_part(path, '/', 2) = negocio_id::text
  )
);
create index negocio_arquivos_negocio_idx on public.negocio_arquivos (negocio_id, criado_em);
create index negocio_arquivos_conta_idx on public.negocio_arquivos (conta_id);
create index negocio_arquivos_enviado_por_idx on public.negocio_arquivos (enviado_por) where enviado_por is not null;

-- Movimentos de negócio excluído somem com ele.
alter table public.lead_movimentos add column negocio_id uuid references public.negocios (id) on delete cascade;
create index lead_movimentos_negocio_idx on public.lead_movimentos (negocio_id, criado_em desc) where negocio_id is not null;

alter table public.automacao_eventos add column negocio_id uuid references public.negocios (id) on delete set null;
create index automacao_eventos_negocio_idx on public.automacao_eventos (negocio_id) where negocio_id is not null;
alter table public.automacao_execucoes add column negocio_id uuid references public.negocios (id) on delete set null;
create index automacao_execucoes_negocio_idx on public.automacao_execucoes (negocio_id) where negocio_id is not null;

-- Uma execução ativa por (fluxo, lead, negócio): no gatilho de etapa, dois negócios do mesmo lead podem estar no
-- mesmo fluxo ao mesmo tempo. Nos outros gatilhos a execução nasce sem negócio e a checagem de reentrada é por lead.
drop index public.automacao_execucoes_ativa_unica;
create unique index automacao_execucoes_ativa_unica on public.automacao_execucoes (automacao_id, lead_id, negocio_id)
  nulls not distinct
  where status in ('ativa', 'esperando');

-- Colunas legadas (expandir/contrair): o código novo não lê nem grava.
alter table public.leads alter column funil_id drop not null, alter column etapa_id drop not null;

-- ---------------------------------------------------------------------------
-- Funções de negócio
-- ---------------------------------------------------------------------------

-- Responsável da conversa mais recente do lead (ganho_por de movimento automático).
create or replace function public.responsavel_atual_do_lead(p_lead_id uuid)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select c.responsavel_id
    from public.conversas c
   where c.lead_id = p_lead_id
   order by c.ultima_mensagem_em desc nulls last, c.criado_em desc
   limit 1;
$$;

-- Grava o negócio e o movimento de entrada (de null). Sem travas nem conferência de conta: quem chama já travou o
-- lead (travar_lead → leads) e conferiu que lead e etapa são da conta.
create or replace function public.inserir_negocio(
  p_conta_id uuid,
  p_lead_id uuid,
  p_etapa_id uuid,
  p_titulo text,
  p_valor numeric,
  p_motivo public.movimento_motivo,
  p_usuario_id uuid,
  p_criado_por uuid
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_etapa public.etapas%rowtype;
  v_id uuid;
begin
  select * into v_etapa from public.etapas where id = p_etapa_id and conta_id = p_conta_id;
  if not found then
    raise exception 'etapa_invalida' using errcode = '22023';
  end if;

  insert into public.negocios (conta_id, lead_id, funil_id, etapa_id, titulo, valor, fechado_em, ganho_por, criado_por)
  values (
    p_conta_id, p_lead_id, v_etapa.funil_id, v_etapa.id, nullif(trim(p_titulo), ''), p_valor,
    case when v_etapa.tipo in ('ganho', 'perdido') then now() end,
    case when v_etapa.tipo = 'ganho' then coalesce(p_usuario_id, public.responsavel_atual_do_lead(p_lead_id)) end,
    p_criado_por
  )
  returning id into v_id;

  insert into public.lead_movimentos
    (conta_id, lead_id, negocio_id, de_etapa_id, para_etapa_id, de_etapa_nome, para_etapa_nome, motivo, usuario_id)
  values
    (p_conta_id, p_lead_id, v_id, null, v_etapa.id, null, v_etapa.nome, p_motivo, p_usuario_id);

  return v_id;
end;
$$;

-- Negócio criado à mão (API) ou pela automação. Devolve o id.
create or replace function public.criar_negocio(
  p_conta_id uuid,
  p_lead_id uuid,
  p_etapa_id uuid,
  p_titulo text,
  p_valor numeric,
  p_motivo public.movimento_motivo,
  p_usuario_id uuid
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_telefone text;
begin
  select l.telefone into v_telefone from public.leads l where l.id = p_lead_id and l.conta_id = p_conta_id;
  if not found then
    raise exception 'lead_inexistente' using errcode = 'P0002';
  end if;
  perform public.travar_lead(p_conta_id, v_telefone);
  perform 1 from public.leads where id = p_lead_id for update;
  if not found then
    raise exception 'lead_inexistente' using errcode = 'P0002';
  end if;

  return public.inserir_negocio(p_conta_id, p_lead_id, p_etapa_id, p_titulo, p_valor, p_motivo, p_usuario_id, p_usuario_id);
end;
$$;

-- Move o negócio para uma etapa de qualquer funil da conta. false = já estava na etapa.
-- fechado_em: preenchido ao entrar em ganho/perdido, limpo ao voltar para etapa normal (reabrir à mão). Entre etapas
-- finais (ex.: ganho → perdido, ou ganho de outro funil) mantém o instante do fechamento.
-- ganho_por: quem moveu; sem usuário (automático), o responsável da conversa mais recente do lead. Limpo fora de ganho;
-- mantido de ganho para ganho.
create or replace function public.mover_negocio(
  p_conta_id uuid,
  p_negocio_id uuid,
  p_etapa_id uuid,
  p_motivo public.movimento_motivo,
  p_usuario_id uuid
)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_negocio public.negocios%rowtype;
  v_destino public.etapas%rowtype;
  v_telefone text;
  v_origem_nome text;
  v_origem_tipo public.etapa_tipo;
begin
  select l.telefone into v_telefone
    from public.negocios n join public.leads l on l.id = n.lead_id
   where n.id = p_negocio_id and n.conta_id = p_conta_id;
  if not found then
    raise exception 'negocio_inexistente' using errcode = 'P0002';
  end if;
  perform public.travar_lead(p_conta_id, v_telefone);
  perform 1 from public.leads l
    where l.id = (select n.lead_id from public.negocios n where n.id = p_negocio_id) for update;
  select * into v_negocio from public.negocios where id = p_negocio_id and conta_id = p_conta_id for update;
  if not found then
    raise exception 'negocio_inexistente' using errcode = 'P0002';
  end if;

  select * into v_destino from public.etapas where id = p_etapa_id;
  if not found or v_destino.conta_id <> p_conta_id then
    raise exception 'etapa_invalida' using errcode = '22023';
  end if;

  if v_negocio.etapa_id = v_destino.id then
    return false;
  end if;

  select nome, tipo into v_origem_nome, v_origem_tipo from public.etapas where id = v_negocio.etapa_id;

  update public.negocios
     set etapa_id = v_destino.id,
         funil_id = v_destino.funil_id,
         fechado_em = case
           when v_destino.tipo not in ('ganho', 'perdido') then null
           when v_origem_tipo in ('ganho', 'perdido') then coalesce(v_negocio.fechado_em, now())
           else now()
         end,
         ganho_por = case
           when v_destino.tipo <> 'ganho' then null
           when v_origem_tipo = 'ganho' then v_negocio.ganho_por
           else coalesce(p_usuario_id, public.responsavel_atual_do_lead(v_negocio.lead_id))
         end
   where id = v_negocio.id;

  insert into public.lead_movimentos
    (conta_id, lead_id, negocio_id, de_etapa_id, para_etapa_id, de_etapa_nome, para_etapa_nome, motivo, usuario_id)
  values
    (v_negocio.conta_id, v_negocio.lead_id, v_negocio.id, v_negocio.etapa_id, v_destino.id, v_origem_nome, v_destino.nome,
     p_motivo, p_usuario_id);

  return true;
end;
$$;

-- Exclui o negócio (arquivos e movimentos vão junto). Devolve os caminhos dos arquivos no Storage (a API limpa).
-- Execuções ativas/esperando do negócio são canceladas (motivo_fim 'negocio_excluido'); um worker com lease recebe
-- lease_perdido no próximo passo. Eventos ainda não consumidos do negócio ficam sem negocio_id (on delete set null)
-- e o consumidor os ignora.
-- Travas como em excluir_lead: eventos do negócio (o consumidor os trava antes do lead) → advisory → lead → negócio
-- → execuções. Pode dar 40P01 com o consumidor de automações se um evento do negócio nascer na janela: a API repete.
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

-- Compatibilidade (API antiga; sai na contração): move o negócio aberto mais recente do lead (ou o mais recente,
-- se não houver aberto). Lead sem negócio ganha um na etapa de destino.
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
  v_telefone text;
  v_negocio uuid;
begin
  select l.telefone into v_telefone from public.leads l where l.id = p_lead_id and l.conta_id = p_conta_id;
  if not found then
    raise exception 'lead_inexistente' using errcode = 'P0002';
  end if;
  perform public.travar_lead(p_conta_id, v_telefone);
  perform 1 from public.leads where id = p_lead_id for update;
  if not found then
    raise exception 'lead_inexistente' using errcode = 'P0002';
  end if;

  select n.id into v_negocio
    from public.negocios n join public.etapas e on e.id = n.etapa_id
   where n.lead_id = p_lead_id
   order by (e.tipo = 'normal') desc, n.criado_em desc, n.id desc
   limit 1;
  if v_negocio is null then
    perform public.inserir_negocio(p_conta_id, p_lead_id, p_etapa_id, null, null, p_motivo, p_usuario_id, p_usuario_id);
    return true;
  end if;
  return public.mover_negocio(p_conta_id, v_negocio, p_etapa_id, p_motivo, p_usuario_id);
end;
$$;

-- Excluir etapa: move os negócios da etapa (mesmo funil). As colunas legadas do lead seguem o negócio principal
-- (negocios_sincronizar_lead; lead sem negócio fica com null), então nenhum lead aponta para a etapa depois dos
-- movimentos. O update abaixo é só rede de segurança para a FK não barrar a exclusão.
create or replace function public.excluir_etapa(p_conta_id uuid, p_etapa_id uuid, p_mover_para uuid, p_usuario_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_etapa public.etapas%rowtype;
  v_destino public.etapas%rowtype;
  v_negocio uuid;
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

  if exists (select 1 from public.negocios where etapa_id = v_etapa.id) then
    if p_mover_para is null then
      raise exception 'etapa_com_leads' using errcode = '23503';
    end if;
    select * into v_destino from public.etapas where id = p_mover_para;
    if not found or v_destino.funil_id <> v_etapa.funil_id or v_destino.id = v_etapa.id then
      raise exception 'etapa_invalida' using errcode = '22023';
    end if;
    for v_negocio in select id from public.negocios where etapa_id = v_etapa.id order by id loop
      perform public.mover_negocio(p_conta_id, v_negocio, v_destino.id, 'manual', p_usuario_id);
    end loop;
  end if;

  -- Rede de segurança (não deveria achar nada). Sem negócio na etapa, o destino não foi conferido: ficam null.
  update public.leads
     set etapa_id = v_destino.id, funil_id = case when v_destino.id is null then null else v_destino.funil_id end
   where etapa_id = v_etapa.id;

  delete from public.etapas where id = v_etapa.id;

  update public.etapas e
     set posicao = r.nova
    from (select id, row_number() over (order by posicao) as nova from public.etapas where funil_id = v_etapa.funil_id) r
   where e.id = r.id and e.posicao <> r.nova;

  perform public.validar_funil(v_etapa.funil_id);
end;
$$;

-- excluir_lead passa a devolver também os caminhos dos arquivos dos negócios (a API limpa o Storage).
-- Coluna nova no fim: quem lê conversa_ids e foto_path continua igual. Mesma ordem de travas de antes.
drop function public.excluir_lead(uuid, uuid, uuid[]);
create function public.excluir_lead(p_conta_id uuid, p_lead_id uuid, p_conversa_ids uuid[])
returns table (conversa_ids uuid[], foto_path text, arquivo_paths text[])
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_variable
declare
  v_lead public.leads%rowtype;
  v_conversas uuid[];
  v_arquivos text[];
begin
  select * into v_lead from public.leads l where l.id = p_lead_id and l.conta_id = p_conta_id;
  if not found then
    raise exception 'lead_inexistente' using errcode = 'P0002';
  end if;

  perform 1 from public.automacao_eventos e where e.lead_id = v_lead.id order by e.id for update;
  perform public.travar_lead(p_conta_id, v_lead.telefone);
  select * into v_lead from public.leads l where l.id = p_lead_id for update;
  if not found then
    raise exception 'lead_inexistente' using errcode = 'P0002';
  end if;

  select coalesce(array_agg(c.id order by c.id), '{}') into v_conversas
    from (select c2.id from public.conversas c2 where c2.lead_id = v_lead.id order by c2.id for update) c;
  if v_conversas is distinct from coalesce(
       (select array_agg(distinct x order by x) from unnest(p_conversa_ids) x where x is not null), '{}') then
    raise exception 'lead_conversas_mudaram' using errcode = '55000';
  end if;
  perform 1 from public.automacao_execucoes x where x.lead_id = v_lead.id order by x.id for update;
  -- Eventos gravados entre a primeira trava e a do lead (ninguém grava evento novo depois da trava do lead).
  perform 1 from public.automacao_eventos e where e.lead_id = v_lead.id order by e.id for update;

  select coalesce(array_agg(a.path order by a.path), '{}') into v_arquivos
    from public.negocio_arquivos a
    join public.negocios n on n.id = a.negocio_id
   where n.lead_id = v_lead.id;

  delete from public.leads l where l.id = v_lead.id;

  return query select v_conversas, v_lead.foto_path, v_arquivos;
end;
$$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- Negócio novo nasce com a última mensagem do lead.
create or replace function public.negocios_copiar_ultima_mensagem()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  select l.ultima_mensagem_em into new.ultima_mensagem_em from public.leads l where l.id = new.lead_id;
  return new;
end;
$$;
create trigger negocios_copiar_ultima_mensagem before insert on public.negocios
  for each row execute function public.negocios_copiar_ultima_mensagem();

-- atualizado_em: só nas mudanças do próprio negócio (não na cópia de ultima_mensagem_em).
create trigger negocios_atualizado_em before update of titulo, valor, etapa_id, funil_id, fechado_em, ganho_por
  on public.negocios for each row execute function public.tocar_atualizado_em();

-- leads.ultima_mensagem_em → negocios.ultima_mensagem_em (todos os negócios do lead).
create or replace function public.leads_propagar_ultima_mensagem()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.negocios n
     set ultima_mensagem_em = new.ultima_mensagem_em
   where n.lead_id = new.id and n.ultima_mensagem_em is distinct from new.ultima_mensagem_em;
  return null;
end;
$$;
create trigger leads_propagar_ultima_mensagem after update of ultima_mensagem_em on public.leads
  for each row when (old.ultima_mensagem_em is distinct from new.ultima_mensagem_em)
  execute function public.leads_propagar_ultima_mensagem();

-- Compatibilidade (sai na contração): leads.funil_id/etapa_id = negócio principal (aberto mais recente; senão o mais
-- recente). Lead sem negócio fica com as duas colunas null (assim a FK das colunas legadas não barra excluir o funil
-- ou a etapa onde estava o último negócio).
create or replace function public.negocios_sincronizar_lead()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_lead uuid := case when tg_op = 'DELETE' then old.lead_id else new.lead_id end;
  v_funil uuid;
  v_etapa uuid;
begin
  select n.funil_id, n.etapa_id into v_funil, v_etapa
    from public.negocios n join public.etapas e on e.id = n.etapa_id
   where n.lead_id = v_lead
   order by (e.tipo = 'normal') desc, n.criado_em desc, n.id desc
   limit 1;
  if not found then
    v_funil := null;
    v_etapa := null;
  end if;
  update public.leads l
     set funil_id = v_funil, etapa_id = v_etapa
   where l.id = v_lead and (l.funil_id, l.etapa_id) is distinct from (v_funil, v_etapa);
  return null;
end;
$$;

-- Compatibilidade (sai na contração): lead inserido com etapa e sem negócio ao fim da transação (caminho da API
-- antiga) ganha um negócio nessa etapa. Os movimentos e eventos de etapa do lead ainda sem negócio passam a ele.
create or replace function public.leads_negocio_compat()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_lead public.leads%rowtype;
  v_tipo public.etapa_tipo;
  v_negocio uuid;
begin
  select * into v_lead from public.leads where id = new.id;
  if not found or v_lead.etapa_id is null
     or exists (select 1 from public.negocios n where n.lead_id = v_lead.id) then
    return null;
  end if;
  select e.tipo into v_tipo from public.etapas e where e.id = v_lead.etapa_id;
  insert into public.negocios (conta_id, lead_id, funil_id, etapa_id, fechado_em, criado_em)
  values (v_lead.conta_id, v_lead.id, v_lead.funil_id, v_lead.etapa_id,
          case when v_tipo in ('ganho', 'perdido') then now() end, v_lead.criado_em)
  returning id into v_negocio;
  update public.lead_movimentos set negocio_id = v_negocio
   where lead_id = v_lead.id and tipo = 'movimento' and negocio_id is null;
  update public.automacao_eventos set negocio_id = v_negocio
   where lead_id = v_lead.id and tipo = 'lead_entrou_etapa' and processado_em is null and negocio_id is null;
  return null;
end;
$$;

-- ---------------------------------------------------------------------------
-- Entrada e reentrada (regra 2 da decisão): por funil de entrada da conexão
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
    -- abertos em outros funis não contam.
    if not exists (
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

-- ---------------------------------------------------------------------------
-- Automações
-- ---------------------------------------------------------------------------
-- Gatilho de etapa é do negócio: o evento leva negocio_id (coluna e dados).
create or replace function public.automacao_evento_movimento()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.para_etapa_id is not null then
    insert into public.automacao_eventos (conta_id, tipo, lead_id, negocio_id, dados)
    values (new.conta_id, 'lead_entrou_etapa', new.lead_id, new.negocio_id, jsonb_build_object(
      'movimento_id', new.id,
      'negocio_id', new.negocio_id,
      'etapa_id', new.para_etapa_id,
      'de_etapa_id', new.de_etapa_id,
      'motivo', new.motivo
    ));
  end if;
  return null;
end;
$$;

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
  -- etapaFinal e saiuEtapaGatilho olham a etapa do negócio da execução; sem negócio, não se aplicam.
  select n.etapa_id, e.tipo into v_etapa, v_etapa_tipo
    from public.negocios n join public.etapas e on e.id = n.etapa_id
   where n.id = v_exec.negocio_id;

  if coalesce((v_saida ->> 'etapaFinal')::boolean, true) and not v_gatilho_final
     and v_exec.negocio_id is not null and v_etapa_tipo in ('ganho', 'perdido') then
    return 'etapa_final';
  end if;

  if v_gatilho = 'lead_entrou_etapa'
     and coalesce((v_saida ->> 'saiuEtapaGatilho')::boolean, true)
     and v_exec.negocio_id is not null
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

-- Nó "mover etapa": (1) execução com negócio e destino no mesmo funil → move esse negócio; (2) senão, o negócio
-- aberto do lead no funil do destino (o mais recente); (3) sem negócio aberto nesse funil → cria um já na etapa de
-- destino (criado_por null). A execução passa a apontar para o negócio movido/criado (salvo se outra execução ativa
-- do mesmo fluxo já aponta para ele: aí mantém o negócio e a etapa de referência atuais, para não ferir a unicidade
-- da execução ativa, e o passo registra 'negocio_em_outra_execucao').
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
  v_destino public.etapas%rowtype;
  v_negocio uuid;
  v_moveu boolean;
  v_troca_barrada boolean;
  v_detalhe text;
begin
  v_exec := public.automacao_travar_lead_da_execucao(p_conta_id, p_execucao_id);
  v_exec := public.automacao_conferir_lease(p_execucao_id, p_trava_token);

  select * into v_destino from public.etapas where id = p_etapa_id and conta_id = p_conta_id;
  if not found then
    raise exception 'etapa_invalida' using errcode = '22023';
  end if;

  if v_exec.negocio_id is not null then
    select n.id into v_negocio from public.negocios n
     where n.id = v_exec.negocio_id and n.funil_id = v_destino.funil_id;
  end if;
  if v_negocio is null then
    select n.id into v_negocio
      from public.negocios n join public.etapas e on e.id = n.etapa_id
     where n.lead_id = v_exec.lead_id and n.funil_id = v_destino.funil_id and e.tipo = 'normal'
     order by n.criado_em desc, n.id desc
     limit 1;
  end if;

  if v_negocio is null then
    v_negocio := public.inserir_negocio(p_conta_id, v_exec.lead_id, v_destino.id, null, null, 'automacao', null, null);
    v_moveu := true;
  else
    v_moveu := public.mover_negocio(p_conta_id, v_negocio, v_destino.id, 'automacao', null);
  end if;

  -- Outra execução ativa do mesmo fluxo já aponta para o negócio movido: esta não troca de negócio.
  v_troca_barrada := v_exec.negocio_id is distinct from v_negocio and exists (
    select 1 from public.automacao_execucoes o
     where o.automacao_id = v_exec.automacao_id and o.lead_id = v_exec.lead_id and o.negocio_id = v_negocio
       and o.status in ('ativa', 'esperando') and o.id <> v_exec.id
  );
  if v_exec.negocio_id is distinct from v_negocio and not v_troca_barrada then
    update public.automacao_execucoes x
       set negocio_id = v_negocio, atualizado_em = now()
     where x.id = v_exec.id;
  end if;

  v_detalhe := concat_ws(',',
    case when not v_moveu then 'ja_estava_na_etapa' end,
    case when v_troca_barrada then 'negocio_em_outra_execucao' end);

  -- Sem troca de negócio, a etapa de referência fica a do negócio da execução (null mantém a atual).
  perform public.automacao_avancar(
    p_execucao_id => p_execucao_id, p_trava_token => p_trava_token, p_proximo_no => p_proximo_no,
    p_status => case when p_proximo_no is null then 'concluida' else 'ativa' end::public.automacao_execucao_status,
    p_etapa_referencia => case when v_troca_barrada then null else p_etapa_id end, p_lease_segundos => p_lease_segundos,
    p_passo_no_id => p_no_id, p_passo_no_tipo => 'mover_etapa', p_passo_status => 'ok', p_passo_saida => 'padrao',
    p_passo_detalhe => nullif(v_detalhe, ''));
  return v_moveu;
end;
$$;

-- ---------------------------------------------------------------------------
-- Totais do lead (Ganho, Em aberto, Perdido). security_invoker: herda a RLS de negocios e etapas.
-- Parte de leads: lead sem negócio (ou sem negócio visível pela RLS) aparece com zeros, e a lista de Leads
-- ordenada por Ganho ou Em aberto não esconde ninguém. A RLS de leads decide quais linhas existem.
-- ---------------------------------------------------------------------------
create view public.lead_totais with (security_invoker = true) as
select l.id as lead_id,
       l.conta_id,
       coalesce(sum(n.valor) filter (where e.tipo = 'ganho'), 0)::numeric(14, 2) as ganho,
       coalesce(sum(n.valor) filter (where e.tipo = 'normal'), 0)::numeric(14, 2) as em_aberto,
       coalesce(sum(n.valor) filter (where e.tipo = 'perdido'), 0)::numeric(14, 2) as perdido
  from public.leads l
  left join (public.negocios n join public.etapas e on e.id = n.etapa_id)
    on n.lead_id = l.id and n.conta_id = l.conta_id
 group by l.id, l.conta_id;

-- Relacionamento calculado do PostgREST (`leads?select=…,totais:lead_totais(…)&order=totais(ganho).desc`).
-- A view parte de leads e não tem chave estrangeira para leads, então o PostgREST não liga as duas sozinho.
-- `rows 1` faz o embed ser para-um (o PostgREST ordena os leads por ele). Sem `set search_path`, como
-- aniversario_md: com ele a função deixa de ser inlinada; é security invoker e só usa nomes qualificados.
create function public.lead_totais(public.leads)
returns setof public.lead_totais
rows 1
language sql
stable
as $$
  select t.* from public.lead_totais t where t.lead_id = $1.id
$$;

-- ---------------------------------------------------------------------------
-- Dashboard (só service_role; a API confere dashboard.ver). Período [p_inicio, p_fim); dias no fuso America/Sao_Paulo.
-- p_funil_id filtra os números de negócio (null = todos os funis); os de atendimento são da conta inteira.
-- "Funil agora" usa p_funil_id ou, sem ele, o primeiro funil da conta. Formato em docs/decisoes/negocios.md (decisão 8):
-- {
--   "numeros": { "leads_novos", "atendimentos", "ganhos": { "quantidade", "valor" }, "perdidos",
--                "ticket_medio" (null sem ganho com valor), "conversao" (0–1; null sem fechados),
--                "em_aberto": { "quantidade", "valor" } },
--   "atendentes": [{ "usuario_id", "nome", "mensagens_enviadas", "conversas_atendidas",
--                    "ganhos": { "quantidade", "valor" }, "primeira_resposta_mediana_segundos" (null sem resposta) }],
--   "primeira_resposta": { "mediana_segundos" (null sem resposta), "respostas", "esperas" },
--   "por_dia": [{ "dia": "AAAA-MM-DD", "recebidas", "enviadas", "atendimentos" }],
--   "funil_agora": { "funil_id", "etapas": [{ "etapa_id", "nome", "posicao", "quantidade", "valor" }] }
-- }
-- Mensagem com status 'falhou' não conta como enviada nem como resposta.
-- ---------------------------------------------------------------------------
-- Defesa contra consulta cara: no máximo 366 dias (a API confere antes) e statement_timeout de 15s (o PostgREST
-- aplica o statement_timeout da função na transação do RPC).
create or replace function public.dashboard(p_conta_id uuid, p_inicio timestamptz, p_fim timestamptz, p_funil_id uuid)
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
  v_funil_agora := coalesce(p_funil_id, (
    select f.id from public.funis f where f.conta_id = p_conta_id order by f.criado_em, f.id limit 1));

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
  ),
  abertos as (
    select count(*) as quantidade, coalesce(sum(n.valor), 0) as valor
      from public.negocios n
      join public.etapas e on e.id = n.etapa_id
     where n.conta_id = p_conta_id
       and e.tipo = 'normal'
       and (p_funil_id is null or n.funil_id = p_funil_id)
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

-- ---------------------------------------------------------------------------
-- Catálogo de cargos: negocios.editar e negocios.excluir (grupo Funil), dashboard.ver (grupo Dashboard)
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
  'tags.gerenciar'
));

-- Supervisor e Atendente ganham negocios.editar.
create or replace function public.criar_cargos_padrao(p_conta_id uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_admin uuid;
  v_supervisor uuid;
  v_atendente uuid;
begin
  if not exists (select 1 from public.contas where id = p_conta_id) then
    raise exception 'conta_inexistente' using errcode = 'P0002';
  end if;

  insert into public.cargos (conta_id, nome, sistema, acesso_total)
    values (p_conta_id, 'Administrador', true, true)
    returning id into v_admin;

  insert into public.cargos (conta_id, nome) values (p_conta_id, 'Supervisor') returning id into v_supervisor;
  insert into public.cargo_permissoes (conta_id, cargo_id, chave)
  select p_conta_id, v_supervisor, k
    from unnest(array[
      'mensagens.ver', 'mensagens.enviar', 'conversas.ver_todas', 'conversas.iniciar', 'conversas.transferir',
      'funil.ver', 'funil.mover', 'negocios.editar', 'leads.ver', 'leads.editar', 'automacoes.ver'
    ]) k;

  insert into public.cargos (conta_id, nome) values (p_conta_id, 'Atendente') returning id into v_atendente;
  insert into public.cargo_permissoes (conta_id, cargo_id, chave)
  select p_conta_id, v_atendente, k
    from unnest(array[
      'mensagens.ver', 'mensagens.enviar', 'funil.ver', 'funil.mover', 'negocios.editar', 'leads.ver', 'leads.editar'
    ]) k;

  return v_admin;
end;
$$;

-- Migração: todo cargo com leads.editar ganha negocios.editar. Só onde o cargo já tem funil.ver (o "ver" do grupo é
-- pré-requisito das outras chaves: sem ele o cargo ficaria num estado que a API recusa ao salvar).
-- negocios.excluir e dashboard.ver não vão para ninguém (o Administrador tem por acesso total).
insert into public.cargo_permissoes (conta_id, cargo_id, chave)
select cp.conta_id, cp.cargo_id, 'negocios.editar'
  from public.cargo_permissoes cp
 where cp.chave = 'leads.editar'
   and exists (select 1 from public.cargo_permissoes v where v.cargo_id = cp.cargo_id and v.chave = 'funil.ver')
on conflict (cargo_id, chave) do nothing;

-- ---------------------------------------------------------------------------
-- Migração dos dados: cada lead vira um negócio no funil/etapa atual (título e valor vazios).
-- Lead em ganho/perdido: fechado_em = último movimento para essa etapa (senão criado_em do lead);
-- ganho_por = quem fez esse movimento (se ganho).
-- ---------------------------------------------------------------------------
insert into public.negocios (conta_id, lead_id, funil_id, etapa_id, fechado_em, ganho_por, ultima_mensagem_em, criado_em)
select l.conta_id, l.id, l.funil_id, l.etapa_id,
       case when e.tipo in ('ganho', 'perdido') then coalesce(mv.criado_em, l.criado_em) end,
       case when e.tipo = 'ganho' then mv.usuario_id end,
       l.ultima_mensagem_em,
       l.criado_em
  from public.leads l
  join public.etapas e on e.id = l.etapa_id
  left join lateral (
    select m.criado_em, m.usuario_id
      from public.lead_movimentos m
     where m.lead_id = l.id and m.tipo = 'movimento' and m.para_etapa_id = l.etapa_id
     order by m.criado_em desc
     limit 1
  ) mv on true;

update public.lead_movimentos lm
   set negocio_id = n.id
  from public.negocios n
 where n.lead_id = lm.lead_id and lm.tipo = 'movimento';

-- Execuções do gatilho de etapa (todas, não só as ativas: o histórico do lead é o do seu único negócio, o que mantém a
-- reentrada "uma_vez" por negócio) e eventos não processados vão para o negócio do lead. Execuções dos outros
-- gatilhos ficam sem negócio (decisão 3: nascem do lead).
update public.automacao_execucoes x
   set negocio_id = n.id
  from public.negocios n, public.automacao_versoes v
 where n.lead_id = x.lead_id
   and v.id = x.versao_id
   and v.gatilho_tipo = 'lead_entrou_etapa';

update public.automacao_eventos ev
   set negocio_id = n.id,
       dados = case when ev.tipo = 'lead_entrou_etapa' then ev.dados || jsonb_build_object('negocio_id', n.id) else ev.dados end
  from public.negocios n
 where n.lead_id = ev.lead_id and ev.processado_em is null;

-- Triggers de compatibilidade depois da carga (a carga já copia funil/etapa do lead).
create trigger negocios_sincronizar_lead after insert or delete or update of etapa_id, funil_id on public.negocios
  for each row execute function public.negocios_sincronizar_lead();
create constraint trigger leads_negocio_compat after insert on public.leads
  deferrable initially deferred
  for each row execute function public.leads_negocio_compat();

-- ---------------------------------------------------------------------------
-- Permissões (mesmo padrão das outras migrations)
-- ---------------------------------------------------------------------------
revoke all on public.negocios, public.negocio_arquivos, public.lead_totais from public, anon, authenticated;
grant select on public.negocios, public.negocio_arquivos, public.lead_totais to authenticated;
grant all on public.negocios, public.negocio_arquivos, public.lead_totais to service_role;
revoke execute on function public.lead_totais(public.leads) from public, anon;
grant execute on function public.lead_totais(public.leads) to authenticated, service_role;
-- Execuções: o front lê por coluna (o lease fica de fora); a coluna nova entra na lista.
grant select (negocio_id) on public.automacao_execucoes to authenticated;

-- Internas (só chamadas por funções security definer): nem service_role executa direto.
revoke execute on function public.responsavel_atual_do_lead(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.inserir_negocio(uuid, uuid, uuid, text, numeric, public.movimento_motivo, uuid, uuid)
  from public, anon, authenticated, service_role;
revoke execute on function public.criar_negocio(uuid, uuid, uuid, text, numeric, public.movimento_motivo, uuid)
  from public, anon, authenticated;
revoke execute on function public.mover_negocio(uuid, uuid, uuid, public.movimento_motivo, uuid) from public, anon, authenticated;
revoke execute on function public.excluir_negocio(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.excluir_lead(uuid, uuid, uuid[]) from public, anon, authenticated;
revoke execute on function public.dashboard(uuid, timestamptz, timestamptz, uuid) from public, anon, authenticated;
revoke execute on function public.negocios_copiar_ultima_mensagem() from public, anon, authenticated;
revoke execute on function public.leads_propagar_ultima_mensagem() from public, anon, authenticated;
revoke execute on function public.negocios_sincronizar_lead() from public, anon, authenticated;
revoke execute on function public.leads_negocio_compat() from public, anon, authenticated;

grant execute on function public.criar_negocio(uuid, uuid, uuid, text, numeric, public.movimento_motivo, uuid) to service_role;
grant execute on function public.mover_negocio(uuid, uuid, uuid, public.movimento_motivo, uuid) to service_role;
grant execute on function public.excluir_negocio(uuid, uuid) to service_role;
grant execute on function public.excluir_lead(uuid, uuid, uuid[]) to service_role;
grant execute on function public.dashboard(uuid, timestamptz, timestamptz, uuid) to service_role;
grant execute on function public.negocios_copiar_ultima_mensagem() to service_role;
grant execute on function public.leads_propagar_ultima_mensagem() to service_role;
grant execute on function public.negocios_sincronizar_lead() to service_role;
grant execute on function public.leads_negocio_compat() to service_role;

-- ---------------------------------------------------------------------------
-- RLS (somente leitura). Vê o negócio quem vê o lead: mesma regra de leads (pode_ver_lead), inline para o planner
-- virar junção (conversas passa pela própria policy). Arquivos seguem o negócio.
-- ---------------------------------------------------------------------------
alter table public.negocios enable row level security;
alter table public.negocio_arquivos enable row level security;

create policy negocios_select on public.negocios for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and ((select public.sou_admin()) or lead_id in (select c.lead_id from public.conversas c))
  );
create policy negocio_arquivos_select on public.negocio_arquivos for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and ((select public.sou_admin()) or negocio_id in (select n.id from public.negocios n))
  );

-- ---------------------------------------------------------------------------
-- Realtime (eventos DELETE chegam só com a chave primária; o front ignora ids que não conhece)
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.negocios, public.negocio_arquivos;

commit;
