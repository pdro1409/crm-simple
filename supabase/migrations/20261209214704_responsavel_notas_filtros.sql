-- Responsável automático, atendente principal do lead, nota interna com menções e filtros da lista de conversas.
-- Segue 20261209214702_perfil_conversas.sql.
--
--   * leads.responsavel_id (atendente principal do lead): FK composta para membros, como conversas.responsavel_id;
--     membro removido da conta vira null (on delete set null). Preenchido pelo trigger conversas_lead_responsavel
--     quando a conversa ganha responsável e o lead ainda não tem um (envio pelo CRM, assumir, transferência,
--     rodízio e nó definir_responsavel: todos gravam conversas.responsavel_id). Depois disso só muda pela ficha
--     (PATCH /api/leads/:id/responsavel). Backfill (na migration seguinte, 20261209214705): o responsável da
--     conversa mais recente que tem responsável.
--     O responsável da CONVERSA continua como estava: registrar_mensagem_enviada (versão de 20261209082402)
--     só atribui com origem 'crm' e só quando está vazio; automação, fora do horário (registrar_resposta_fora_horario)
--     e eco do celular (registrar_mensagem_recebida com p_from_me) nunca atribuem. Nenhuma função de envio muda aqui.
--   * conversa_previas.aguardando_resposta: filtros "Aguardando resposta" e "Respondidas", preenchida pelo mesmo
--     trigger que já preenche `tipo`. Só mensagem de pessoa (origem 'crm' ou 'celular') conta como resposta:
--     automação e fora do horário não tiram a conversa de "Aguardando resposta". As prévias que já existem são
--     preenchidas pela migration seguinte (20261209214705).
--   * notas_internas: tabela própria, fora de `mensagens`. Assim nada que lê mensagens a enxerga: prévia e tipo
--     (trigger conversa_previas_tipo), nao_lidas, ultima_mensagem_em, gatilhos de automação (automacao_evento_mensagem),
--     resposta fora do horário, eco/reconciliação do webhook, reenviar, som de nova mensagem e envio à Evolution.
--     Escrita só pela API (registrar_nota_interna, service role). Leitura: mesma regra de mensagens (conversa visível
--     e mensagens.ver).
--   * nota_mencoes: uma linha por membro mencionado, com lida_em. É o alerta do sino e o "@" da conversa na lista,
--     por usuário (nao_lidas da conversa não muda). Cada um lê só as próprias.
--
-- Travas: na ordem da aplicação (lead → conversa → prévia → membros), cada uma só a que o DDL exige.
--   * leads e conversa_previas: access exclusive, porque `add column` pede essa trava de qualquer jeito.
--   * conversas: share row exclusive (trigger novo e FKs das tabelas novas). Leituras continuam; só escritas esperam.
--   * membros: share row exclusive (FKs novas).
-- Os backfills (DML) ficam na migration seguinte, sem trava de tabela, para estas travas durarem só o DDL.
-- lock_timeout curto para não enfileirar leituras atrás da migration.
begin;
set local lock_timeout = '5s';
lock table public.leads in access exclusive mode;
lock table public.conversas in share row exclusive mode;
lock table public.conversa_previas in access exclusive mode;
lock table public.membros in share row exclusive mode;

-- ---------------------------------------------------------------------------
-- Atendente principal do lead
-- ---------------------------------------------------------------------------
alter table public.leads
  add column responsavel_id uuid,
  add constraint leads_responsavel_fk foreign key (conta_id, responsavel_id)
    references public.membros (conta_id, usuario_id) on delete set null (responsavel_id);
create index leads_responsavel_idx on public.leads (responsavel_id) where responsavel_id is not null;

comment on column public.leads.responsavel_id is
  'Atendente principal do lead. Recebe quem assumiu a primeira conversa (trigger conversas_lead_responsavel); depois só muda pela ficha (API). Null = sem atendente principal.';

-- A conversa ganhou responsável e o lead não tem atendente principal: quem assumiu vira o principal.
-- Olha antes sem travar: só a primeira atribuição do lead pega a trava da linha do lead. Todos os caminhos que
-- gravam conversas.responsavel_id já seguram o lead antes da conversa (registrar_mensagem_enviada, nós de
-- automação, iniciar_conversa e, a partir desta migration, assumir e transferir por atribuir_responsavel_conversa),
-- então a trava do lead aqui nunca inverte a ordem advisory → lead → conversa.
create or replace function public.lead_responsavel_da_conversa()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.responsavel_id is not null
     and exists (select 1 from public.leads l where l.id = new.lead_id and l.responsavel_id is null) then
    update public.leads
       set responsavel_id = new.responsavel_id
     where id = new.lead_id
       and conta_id = new.conta_id
       and responsavel_id is null;
  end if;
  return null;
end;
$$;

revoke all on function public.lead_responsavel_da_conversa() from public, anon, authenticated;

create trigger conversas_lead_responsavel
  after insert or update of responsavel_id on public.conversas
  for each row
  when (new.responsavel_id is not null)
  execute function public.lead_responsavel_da_conversa();

-- Assumir e transferir (API): antes eram update direto em conversas, que travava a conversa antes do lead e, com o
-- trigger acima, podia dar deadlock com o webhook. Agora seguem a ordem advisory → lead → conversa.
-- p_so_sem_responsavel (assumir): só grava se a conversa está sem responsável; senão devolve nenhuma linha.
-- Erros: conversa_inexistente (P0002).
create or replace function public.atribuir_responsavel_conversa(
  p_conta_id uuid,
  p_conversa_id uuid,
  p_usuario_id uuid,
  p_so_sem_responsavel boolean default false
)
returns setof public.conversas
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_telefone text;
begin
  select l.telefone into v_telefone
    from public.conversas c join public.leads l on l.id = c.lead_id
   where c.id = p_conversa_id and c.conta_id = p_conta_id;
  if not found then
    raise exception 'conversa_inexistente' using errcode = 'P0002';
  end if;

  perform public.travar_lead(p_conta_id, v_telefone);
  perform 1 from public.leads where conta_id = p_conta_id and telefone = v_telefone for update;
  perform 1 from public.conversas where id = p_conversa_id for update;

  return query
    update public.conversas c
       set responsavel_id = p_usuario_id
     where c.id = p_conversa_id
       and c.conta_id = p_conta_id
       and (not p_so_sem_responsavel or c.responsavel_id is null)
    returning c.*;
end;
$$;

revoke all on function public.atribuir_responsavel_conversa(uuid, uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.atribuir_responsavel_conversa(uuid, uuid, uuid, boolean) to service_role;

-- Backfill: leads sem atendente principal recebem o responsável da conversa mais recente (pela última mensagem)
-- que tem responsável. Função (só service role) para o pgTAP conferir a regra; devolve quantos leads mudaram.
-- Chamada na migration seguinte (20261209214705).
create or replace function public.preencher_responsavel_dos_leads()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_total integer;
begin
  update public.leads l
     set responsavel_id = c.responsavel_id
    from (
      select distinct on (c.lead_id) c.lead_id, c.responsavel_id
        from public.conversas c
       where c.responsavel_id is not null
       order by c.lead_id, c.ultima_mensagem_em desc nulls last, c.criado_em desc
    ) c
   where l.id = c.lead_id
     and l.responsavel_id is null;
  get diagnostics v_total = row_count;
  return v_total;
end;
$$;

revoke all on function public.preencher_responsavel_dos_leads() from public, anon, authenticated;
grant execute on function public.preencher_responsavel_dos_leads() to service_role;

-- ---------------------------------------------------------------------------
-- Aguardando resposta (filtros "Aguardando resposta" / "Respondidas")
-- ---------------------------------------------------------------------------
-- Só mensagem de pessoa é resposta: saída com origem 'crm' (enviada pelo CRM) ou 'celular' (eco do celular).
-- Automação e fora do horário não contam. Valores:
--   true  = existe mensagem do lead depois da última mensagem de pessoa (ou o lead escreveu e ninguém respondeu);
--   false = houve mensagem de pessoa e o lead não escreveu depois dela;
--   null  = nem uma coisa nem outra (sem mensagens, ou só saídas automáticas sem mensagem do lead).
alter table public.conversa_previas add column aguardando_resposta boolean;

comment on column public.conversa_previas.aguardando_resposta is
  'true = há mensagem do lead depois da última mensagem de pessoa (origem crm ou celular); false = pessoa respondeu e o lead não escreveu depois; null = nenhum dos dois. Automação e fora do horário não contam como resposta. Preenchida pelo trigger conversa_previas_tipo.';

-- Regra da coluna para uma conversa. Ordem igual à da prévia (criado_em, id). Usa mensagens_conversa_idx.
create or replace function public.conversa_aguardando_resposta(p_conversa_id uuid)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
declare
  v_pessoa_em timestamptz;
  v_pessoa_id uuid;
  v_lead_em timestamptz;
  v_lead_id uuid;
begin
  select m.criado_em, m.id into v_pessoa_em, v_pessoa_id
    from public.mensagens m
   where m.conversa_id = p_conversa_id
     and m.direcao = 'saida'
     and m.origem in ('crm', 'celular')
   order by m.criado_em desc, m.id desc
   limit 1;

  select m.criado_em, m.id into v_lead_em, v_lead_id
    from public.mensagens m
   where m.conversa_id = p_conversa_id
     and m.direcao = 'entrada'
   order by m.criado_em desc, m.id desc
   limit 1;

  if v_lead_id is null then
    return case when v_pessoa_id is null then null else false end;
  end if;
  if v_pessoa_id is null then
    return true;
  end if;
  return (v_lead_em, v_lead_id) > (v_pessoa_em, v_pessoa_id);
end;
$$;

revoke all on function public.conversa_aguardando_resposta(uuid) from public, anon, authenticated;
-- service_role: o trigger roda com o papel de quem grava a prévia (funções security definer ou a API).
grant execute on function public.conversa_aguardando_resposta(uuid) to service_role;

-- Mesmo trigger de 20261209214702 (antes de insert ou update da prévia), agora com aguardando_resposta.
create or replace function public.conversa_previa_tipo()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select m.tipo into new.tipo
    from public.mensagens m
   where m.conversa_id = new.conversa_id
   order by m.criado_em desc, m.id desc
   limit 1;
  new.aguardando_resposta := public.conversa_aguardando_resposta(new.conversa_id);
  return new;
end;
$$;

revoke all on function public.conversa_previa_tipo() from public, anon, authenticated;

-- Sem índice em aguardando_resposta: a lista parte de conversas (conta, ordem pela última mensagem) e chega à prévia
-- pela PK; a coluna tem três valores, e indexá-la tiraria o update HOT da prévia, que muda a cada mensagem.

-- ---------------------------------------------------------------------------
-- Notas internas
-- ---------------------------------------------------------------------------
create table public.notas_internas (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null,
  conversa_id uuid not null,
  -- Autor removido da conta: fica null e a nota continua ("Ex-membro").
  autor_id uuid,
  texto text not null check (char_length(trim(texto)) between 1 and 4000 and char_length(texto) <= 4000),
  -- Ids dos membros mencionados (só quem pode ver a conversa; a função filtra).
  mencoes uuid[] not null default '{}' check (cardinality(mencoes) <= 50),
  criado_em timestamptz not null default now(),
  unique (id, conta_id),
  foreign key (conversa_id, conta_id) references public.conversas (id, conta_id) on delete cascade,
  foreign key (conta_id, autor_id) references public.membros (conta_id, usuario_id) on delete set null (autor_id)
);
create index notas_internas_conversa_idx on public.notas_internas (conversa_id, criado_em desc);
create index notas_internas_autor_idx on public.notas_internas (autor_id) where autor_id is not null;

comment on table public.notas_internas is
  'Nota interna da equipe numa conversa. Nunca vai ao WhatsApp e não mexe em prévia, não lidas, responsável, funil nem automações. Só a API grava.';

-- id próprio: o DELETE do Realtime (que não passa pela RLS) entrega só a PK, sem expor usuario_id.
create table public.nota_mencoes (
  id uuid primary key default gen_random_uuid(),
  nota_id uuid not null,
  conta_id uuid not null,
  conversa_id uuid not null,
  usuario_id uuid not null,
  criado_em timestamptz not null default now(),
  lida_em timestamptz,
  unique (nota_id, usuario_id),
  foreign key (nota_id, conta_id) references public.notas_internas (id, conta_id) on delete cascade,
  foreign key (conversa_id, conta_id) references public.conversas (id, conta_id) on delete cascade,
  -- Membro removido: as menções dele saem junto.
  foreign key (conta_id, usuario_id) references public.membros (conta_id, usuario_id) on delete cascade
);
-- Sino e "@" da lista: menções não lidas do usuário.
create index nota_mencoes_usuario_idx on public.nota_mencoes (usuario_id, criado_em desc);
create index nota_mencoes_nao_lidas_idx on public.nota_mencoes (usuario_id, conversa_id) where lida_em is null;
create index nota_mencoes_conversa_idx on public.nota_mencoes (conversa_id);

comment on table public.nota_mencoes is
  'Menção de um membro numa nota interna (alerta do sino e "@" na lista). lida_em: abriu a conversa ou marcou como lida.';

-- O membro vê a conversa? Mesma regra de pode_ver_conversa, para um usuário qualquer (pode_ver_conversa usa
-- auth.uid()), mais mensagens.ver: a nota aparece no chat, que segue a regra de mensagens.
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
             or exists (
               select 1 from public.usuario_conexoes uc
                where uc.usuario_id = m.usuario_id
                  and uc.conexao_id = c.conexao_id
                  and (
                    c.responsavel_id is null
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

revoke all on function public.membro_ve_conversa(uuid, uuid) from public, anon, authenticated;
grant execute on function public.membro_ve_conversa(uuid, uuid) to service_role;

-- Membros da conta que podem ser mencionados numa nota da conversa (a lista do "@" no front).
create or replace function public.mencionaveis_da_conversa(p_conta_id uuid, p_conversa_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.usuario_id
    from public.membros m
   where m.conta_id = p_conta_id
     and exists (select 1 from public.conversas c where c.id = p_conversa_id and c.conta_id = p_conta_id)
     and public.membro_ve_conversa(m.usuario_id, p_conversa_id)
   order by m.nome;
$$;

revoke all on function public.mencionaveis_da_conversa(uuid, uuid) from public, anon, authenticated;
grant execute on function public.mencionaveis_da_conversa(uuid, uuid) to service_role;

-- Grava a nota e as menções. A API já conferiu que o autor vê a conversa e tem mensagens.ver.
-- Menção de quem não vê a conversa (ou não é da conta) é ignorada e devolvida em `ignoradas` (a API avisa).
-- O próprio autor mencionado fica na nota, mas sem alerta. Não toca em conversas, leads, mensagens nem prévia.
-- Erros: texto_invalido (22023), conversa_inexistente (P0002).
create or replace function public.registrar_nota_interna(
  p_conta_id uuid,
  p_conversa_id uuid,
  p_autor_id uuid,
  p_texto text,
  p_mencoes uuid[] default '{}'
)
returns table (nota_id uuid, mencionados uuid[], ignoradas uuid[])
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  v_nota uuid;
  v_validos uuid[] := '{}';
  v_ignorados uuid[] := '{}';
  v_usuario uuid;
begin
  if p_texto is null or char_length(trim(p_texto)) = 0 or char_length(p_texto) > 4000 then
    raise exception 'texto_invalido' using errcode = '22023';
  end if;
  if not exists (select 1 from public.conversas c where c.id = p_conversa_id and c.conta_id = p_conta_id) then
    raise exception 'conversa_inexistente' using errcode = 'P0002';
  end if;

  -- Sem repetidos, na ordem em que apareceram no texto.
  for v_usuario in
    select t.u
      from unnest(coalesce(p_mencoes, '{}')) with ordinality as t(u, ordem)
     where t.u is not null
     group by t.u
     order by min(t.ordem)
  loop
    if public.membro_ve_conversa(v_usuario, p_conversa_id) then
      v_validos := v_validos || v_usuario;
    else
      v_ignorados := v_ignorados || v_usuario;
    end if;
  end loop;

  insert into public.notas_internas (conta_id, conversa_id, autor_id, texto, mencoes)
  values (p_conta_id, p_conversa_id, p_autor_id, p_texto, v_validos)
  returning id into v_nota;

  insert into public.nota_mencoes (nota_id, conta_id, conversa_id, usuario_id)
  select v_nota, p_conta_id, p_conversa_id, u
    from unnest(v_validos) as u
   where u is distinct from p_autor_id;

  return query select v_nota, v_validos, v_ignorados;
end;
$$;

revoke all on function public.registrar_nota_interna(uuid, uuid, uuid, text, uuid[]) from public, anon, authenticated;
grant execute on function public.registrar_nota_interna(uuid, uuid, uuid, text, uuid[]) to service_role;

-- ---------------------------------------------------------------------------
-- Grants e RLS (somente leitura para o front)
-- ---------------------------------------------------------------------------
revoke all on public.notas_internas, public.nota_mencoes from anon, authenticated;
grant select on public.notas_internas, public.nota_mencoes to authenticated;
grant all on public.notas_internas, public.nota_mencoes to service_role;

alter table public.notas_internas enable row level security;
alter table public.nota_mencoes enable row level security;

-- Mesma regra de mensagens_select: conversa visível (a policy de conversas) e mensagens.ver.
create policy notas_internas_select on public.notas_internas for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and (select public.tenho_permissao('mensagens.ver'))
    and conversa_id in (select c.id from public.conversas c)
  );

-- Só as próprias menções, e só enquanto a conversa continua visível.
create policy nota_mencoes_select on public.nota_mencoes for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and usuario_id = (select auth.uid())
    and (select public.tenho_permissao('mensagens.ver'))
    and conversa_id in (select c.id from public.conversas c)
  );

-- ---------------------------------------------------------------------------
-- Realtime: notas no chat e menções no sino. DELETE não passa pela RLS (só a chave chega): o front ignora ids que
-- não conhece, como nas outras tabelas.
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.notas_internas, public.nota_mencoes;

commit;
