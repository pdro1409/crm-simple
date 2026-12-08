-- Locks na ordem da aplicação (leads antes de conversas), antes de qualquer DDL:
-- evita deadlock com o webhook/API em produção durante o deploy.
-- Transação explícita: garante que set local e lock table valham para o arquivo inteiro, seja qual for o aplicador.
begin;
set local lock_timeout = '5s';
lock table public.leads, public.conversas, public.mensagens, public.lead_movimentos, public.lead_tags, public.usuario_conexoes in access exclusive mode;

-- Permissões por usuário e por número (conexão).
-- A linha em usuario_conexoes continua sendo "ver conversas" (as do usuário e as sem responsável).
--   ver_todas:        vê também as conversas da conexão atribuídas a outros;
--   iniciar_conversa: manda a primeira mensagem por esta conexão para um lead sem conversa nela;
--   transferir:       passa conversas desta conexão para outra pessoa.
-- Admin tem tudo em todas as conexões (não depende das colunas).

alter table public.usuario_conexoes
  add column ver_todas boolean not null default false,
  add column iniciar_conversa boolean not null default false,
  add column transferir boolean not null default false;

-- ---------------------------------------------------------------------------
-- Helpers de acesso
-- ---------------------------------------------------------------------------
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
        or exists (
          select 1 from public.usuario_conexoes uc
          where uc.usuario_id = m.usuario_id
            and uc.conexao_id = c.conexao_id
            and (c.responsavel_id is null or uc.ver_todas)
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
              or exists (
                select 1 from public.usuario_conexoes uc
                where uc.usuario_id = m.usuario_id
                  and uc.conexao_id = c.conexao_id
                  and (c.responsavel_id is null or uc.ver_todas)
              )
            )
        )
      )
  );
$$;

-- ---------------------------------------------------------------------------
-- RLS: mesma regra, inline. mensagens/leads/movimentos/tags consultam conversas, que passam pela RLS.
-- ---------------------------------------------------------------------------
drop policy conversas_select on public.conversas;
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
      or conexao_id in (
        select uc.conexao_id from public.usuario_conexoes uc
        where uc.usuario_id = (select auth.uid()) and uc.ver_todas
      )
    )
  );

drop policy mensagens_select on public.mensagens;
create policy mensagens_select on public.mensagens for select to authenticated
  using (conta_id = (select public.minha_conta()) and conversa_id in (select c.id from public.conversas c));

drop policy leads_select on public.leads;
create policy leads_select on public.leads for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and ((select public.sou_admin()) or id in (select c.lead_id from public.conversas c))
  );

drop policy lead_movimentos_select on public.lead_movimentos;
create policy lead_movimentos_select on public.lead_movimentos for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and ((select public.sou_admin()) or lead_id in (select c.lead_id from public.conversas c))
  );

drop policy lead_tags_select on public.lead_tags;
create policy lead_tags_select on public.lead_tags for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and ((select public.sou_admin()) or lead_id in (select c.lead_id from public.conversas c))
  );

-- ---------------------------------------------------------------------------
-- Iniciar conversa por uma conexão (a permissão é checada na API).
-- Trava na mesma ordem das outras funções (advisory → lead → conversa).
-- Idempotente: se a conversa já existe, devolve a existente sem mudar o responsável.
-- ---------------------------------------------------------------------------
create or replace function public.iniciar_conversa(
  p_conta_id uuid,
  p_lead_id uuid,
  p_conexao_id uuid,
  p_usuario_id uuid
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_telefone text;
  v_conversa uuid;
begin
  select l.telefone into v_telefone from public.leads l where l.id = p_lead_id and l.conta_id = p_conta_id;
  if not found then
    raise exception 'lead_inexistente' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.conexoes x where x.id = p_conexao_id and x.conta_id = p_conta_id) then
    raise exception 'conexao_inexistente' using errcode = 'P0002';
  end if;

  perform public.travar_lead(p_conta_id, v_telefone);
  perform 1 from public.leads l where l.id = p_lead_id for update;

  select c.id into v_conversa from public.conversas c
   where c.lead_id = p_lead_id and c.conexao_id = p_conexao_id
   for update;
  if found then
    return v_conversa;
  end if;

  insert into public.conversas (conta_id, lead_id, conexao_id, responsavel_id)
    values (p_conta_id, p_lead_id, p_conexao_id, p_usuario_id)
    returning id into v_conversa;
  return v_conversa;
end;
$$;

revoke execute on function public.iniciar_conversa(uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.iniciar_conversa(uuid, uuid, uuid, uuid) to service_role;

commit;
