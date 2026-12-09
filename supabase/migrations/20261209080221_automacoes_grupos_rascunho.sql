-- Automações, PR 2 (editor e lista): grupos de fluxos e detecção de conflito ao salvar o rascunho.
--
-- * automacao_grupos: pastas criadas por quem tem automacoes.editar (nome livre, único por conta sem diferenciar maiúsculas).
--   Cada fluxo fica em no máximo um grupo (automacoes.grupo_id); sem grupo = "Sem grupo". Apagar o grupo
--   devolve os fluxos para "Sem grupo" (on delete set null só da coluna grupo_id).
-- * automacao_rascunhos.atualizado_por: quem salvou o rascunho por último (mensagem "Fulano alterou este fluxo").
-- * salvar_rascunho_automacao: salva o rascunho com a comparação de versão (atualizado_em) sob a trava da
--   linha, sem ler-e-depois-gravar na API.
-- * publicar_automacao: ganha p_base_atualizado_em (o atualizado_em do rascunho que a API validou) e grava
--   atualizado_por no rascunho alinhado. Se o rascunho mudou entre a leitura da API e a publicação, recusa
--   (rascunho_alterado) em vez de publicar e sobrescrever o rascunho novo com o antigo.
--
-- "Alterações não publicadas" (lido pelo front pela RLS, só com automacoes.ver):
--   versao_publicada_id is not null and automacao_rascunhos.atualizado_em > automacao_versoes.publicado_em
-- publicar_automacao grava os dois com o mesmo now(); salvar_rascunho_automacao só muda atualizado_em quando o
-- conteúdo muda, e sempre para um instante maior que o anterior.

-- Transação explícita e travas antes de qualquer DDL (padrão de 20261208160000_permissoes_conexao.sql).
-- Só as tabelas que mudam: automacoes (coluna e FK novas) e automacao_rascunhos (coluna nova), na ordem de
-- publicar_automacao (fluxo antes do rascunho). contas (FK da tabela nova) e auth.users (FK de atualizado_por)
-- ficam com a trava que o próprio comando pede (share row exclusive), sob o mesmo lock_timeout.
begin;
set local lock_timeout = '5s';
lock table public.automacoes, public.automacao_rascunhos in access exclusive mode;

-- ---------------------------------------------------------------------------
-- Grupos
-- ---------------------------------------------------------------------------
create table public.automacao_grupos (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.contas (id) on delete cascade,
  nome text not null check (length(trim(nome)) between 1 and 60),
  criado_em timestamptz not null default now(),
  unique (id, conta_id)
);
create unique index automacao_grupos_nome_unico on public.automacao_grupos (conta_id, lower(trim(nome)));

alter table public.automacoes
  add column grupo_id uuid,
  add constraint automacoes_grupo_fk
    foreign key (grupo_id, conta_id) references public.automacao_grupos (id, conta_id) on delete set null (grupo_id);
create index automacoes_grupo_idx on public.automacoes (grupo_id) where grupo_id is not null;

-- ---------------------------------------------------------------------------
-- Rascunho: quem salvou por último
-- ---------------------------------------------------------------------------
alter table public.automacao_rascunhos
  add column atualizado_por uuid references auth.users (id) on delete set null;
create index automacao_rascunhos_atualizado_por_idx on public.automacao_rascunhos (atualizado_por)
  where atualizado_por is not null;

-- ---------------------------------------------------------------------------
-- Salvar o rascunho com detecção de conflito
-- ---------------------------------------------------------------------------
-- Parâmetros nulos (grafo, gatilho_tipo, reentrada, saida) mantêm o valor atual.
-- p_base_atualizado_em: o atualizado_em que o editor carregou. Se for informado, p_forcar não for true e o
-- rascunho tiver mudado desde então, nada é gravado e a função devolve { conflito: true, rascunho: <atual> }.
-- Sem base, salva como antes (compatível). Sucesso: { conflito: false, rascunho: <salvo> }.
-- Conteúdo igual ao atual não grava (atualizado_em não muda: o fluxo não ganha "alterações não publicadas").
-- Quando grava, atualizado_em = o maior entre clock_timestamp() e o anterior + 1 µs: sempre muda, e um
-- salvamento que esperou a trava de um publicar fica depois do publicado_em dele.
-- Trava só a linha do rascunho (publicar trava o fluxo e depois o rascunho; aqui não há segunda trava).
-- Erros: automacao_inexistente (P0002).
create or replace function public.salvar_rascunho_automacao(
  p_conta_id uuid,
  p_automacao_id uuid,
  p_usuario_id uuid,
  p_grafo jsonb default null,
  p_gatilho_tipo public.automacao_gatilho_tipo default null,
  p_reentrada public.automacao_reentrada default null,
  p_saida jsonb default null,
  p_base_atualizado_em timestamptz default null,
  p_forcar boolean default false
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_rasc public.automacao_rascunhos%rowtype;
begin
  select r.* into v_rasc
    from public.automacao_rascunhos r
    join public.automacoes a on a.id = r.automacao_id and a.conta_id = r.conta_id
   where r.automacao_id = p_automacao_id and r.conta_id = p_conta_id and a.excluido_em is null
   for no key update of r;
  if not found then
    raise exception 'automacao_inexistente' using errcode = 'P0002';
  end if;

  if p_base_atualizado_em is not null and not coalesce(p_forcar, false)
     and v_rasc.atualizado_em is distinct from p_base_atualizado_em then
    return jsonb_build_object('conflito', true, 'rascunho', to_jsonb(v_rasc));
  end if;

  if (p_grafo is not null and p_grafo is distinct from v_rasc.grafo)
     or (p_gatilho_tipo is not null and p_gatilho_tipo is distinct from v_rasc.gatilho_tipo)
     or (p_reentrada is not null and p_reentrada is distinct from v_rasc.reentrada)
     or (p_saida is not null and p_saida is distinct from v_rasc.saida) then
    update public.automacao_rascunhos
       set grafo = coalesce(p_grafo, grafo),
           gatilho_tipo = coalesce(p_gatilho_tipo, gatilho_tipo),
           reentrada = coalesce(p_reentrada, reentrada),
           saida = coalesce(p_saida, saida),
           atualizado_em = greatest(clock_timestamp(), v_rasc.atualizado_em + interval '1 microsecond'),
           atualizado_por = p_usuario_id
     where automacao_id = v_rasc.automacao_id
    returning * into v_rasc;
  end if;

  return jsonb_build_object('conflito', false, 'rascunho', to_jsonb(v_rasc));
end;
$$;

-- ---------------------------------------------------------------------------
-- Publicar: igual a 20261208161254_automacoes.sql, mais:
--  * p_base_atualizado_em (opcional): o atualizado_em do rascunho que a API leu e validou. Sob a trava do
--    fluxo e depois a do rascunho (a mesma ordem de antes), se o rascunho mudou desde então → erro
--    rascunho_alterado (55000 → 409), nada publicado. Sem base, como antes.
--  * o rascunho alinhado grava atualizado_por = quem publicou.
-- A assinatura muda (parâmetro novo): a antiga sai para não haver duas sobrecargas. Chamadas por nome
-- (PostgREST) com os 8 parâmetros antigos continuam valendo (o novo tem padrão).
-- Erros: automacao_inexistente (P0002), grafo_invalido (22023), rascunho_alterado (55000).
-- ---------------------------------------------------------------------------
drop function public.publicar_automacao(
  uuid, uuid, jsonb, public.automacao_gatilho_tipo, jsonb, public.automacao_reentrada, jsonb, uuid
);
create function public.publicar_automacao(
  p_conta_id uuid,
  p_automacao_id uuid,
  p_grafo jsonb,
  p_gatilho_tipo public.automacao_gatilho_tipo,
  p_gatilho_config jsonb,
  p_reentrada public.automacao_reentrada,
  p_saida jsonb,
  p_usuario_id uuid,
  p_base_atualizado_em timestamptz default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_auto public.automacoes%rowtype;
  v_numero integer;
  v_versao uuid;
  v_rasc_em timestamptz;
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

  if p_base_atualizado_em is not null then
    select r.atualizado_em into v_rasc_em from public.automacao_rascunhos r
     where r.automacao_id = v_auto.id
     for no key update;
    if found and v_rasc_em is distinct from p_base_atualizado_em then
      raise exception 'rascunho_alterado' using errcode = '55000';
    end if;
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

  insert into public.automacao_rascunhos
    (automacao_id, conta_id, grafo, gatilho_tipo, reentrada, saida, atualizado_em, atualizado_por)
  values
    (v_auto.id, v_auto.conta_id, p_grafo, p_gatilho_tipo, p_reentrada, coalesce(p_saida, '{}'::jsonb), now(),
     p_usuario_id)
  on conflict (automacao_id) do update
    set grafo = excluded.grafo, gatilho_tipo = excluded.gatilho_tipo, reentrada = excluded.reentrada,
        saida = excluded.saida, atualizado_em = excluded.atualizado_em, atualizado_por = excluded.atualizado_por;

  return v_versao;
end;
$$;

-- ---------------------------------------------------------------------------
-- Permissões (mesmo padrão): authenticated só lê, pela RLS; escrita só pela API (service role).
-- ---------------------------------------------------------------------------
revoke all on public.automacao_grupos from anon, authenticated;
revoke execute on function
  public.salvar_rascunho_automacao(uuid, uuid, uuid, jsonb, public.automacao_gatilho_tipo, public.automacao_reentrada,
    jsonb, timestamptz, boolean),
  public.publicar_automacao(uuid, uuid, jsonb, public.automacao_gatilho_tipo, jsonb, public.automacao_reentrada, jsonb, uuid,
    timestamptz)
from public, anon, authenticated;

grant select on public.automacao_grupos to authenticated;
grant all on public.automacao_grupos to service_role;
grant execute on function
  public.salvar_rascunho_automacao(uuid, uuid, uuid, jsonb, public.automacao_gatilho_tipo, public.automacao_reentrada,
    jsonb, timestamptz, boolean),
  public.publicar_automacao(uuid, uuid, jsonb, public.automacao_gatilho_tipo, jsonb, public.automacao_reentrada, jsonb, uuid,
    timestamptz)
to service_role;

-- ---------------------------------------------------------------------------
-- RLS (somente leitura)
-- ---------------------------------------------------------------------------
alter table public.automacao_grupos enable row level security;

-- Qualquer membro da conta vê os grupos, como os fluxos ativos (policy de automacoes em 20261209000511_cargos.sql:
-- sem automacoes.ver, só os ativos). O front esconde os grupos sem fluxo visível. O nome do grupo não é sensível.
create policy automacao_grupos_select on public.automacao_grupos for select to authenticated
  using (conta_id = (select public.minha_conta()));

-- ---------------------------------------------------------------------------
-- Realtime: a lista de automações e o editor acompanham o que outra pessoa muda (RLS vale no Realtime).
-- Mesma limitação da fundação: DELETE chega só com a chave primária; o front só invalida a consulta.
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table
  public.automacoes, public.automacao_grupos, public.automacao_rascunhos;

commit;
