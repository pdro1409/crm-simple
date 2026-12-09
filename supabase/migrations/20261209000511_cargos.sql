-- Cargos e permissões (docs/plano-cargos.md).
-- O papel fixo (admin/atendente) e as permissões por número (ver_todas, iniciar_conversa, transferir em
-- usuario_conexoes) dão lugar a cargos configuráveis:
--   * cargos: um por conta é de sistema (Administrador, acesso_total), que não se edita nem se apaga;
--   * cargo_permissoes: chaves "tela.acao" do catálogo (apps/api/src/permissoes.ts e apps/web/src/lib/permissoes.ts);
--   * membros.cargo_id: um cargo por usuário;
--   * usuario_conexoes passa a dizer só quais números a pessoa atende. Efetivo = tem o número e o cargo tem a chave
--     (ou acesso_total).
-- Regra de acesso igual às outras migrations: authenticated só lê (RLS); toda escrita passa pela API (service role).
--
-- Expandir/contrair: membros.papel, o tipo papel_membro e as colunas ver_todas/iniciar_conversa/transferir de
-- usuario_conexoes FICAM (a API antiga em produção lê essas colunas em toda request até o release novo subir).
-- Nenhuma função nem policy desta migration as usa. Saem numa migration de um PR seguinte, depois que API e web
-- novos estiverem no ar (rascunho em docs/plano-cargos.md, "Depois do deploy").
-- As policies de storage.objects ficam na migration seguinte (_cargos_storage), com transação própria.

-- Transação explícita (padrão de 20261208160000_permissoes_conexao.sql): set local e lock table valem para o
-- arquivo inteiro, seja qual for o aplicador. Não espera indefinidamente por travas de tabelas em uso.
begin;
set local lock_timeout = '5s';
-- Travas antes de qualquer DDL, na ordem da aplicação:
--  * share row exclusive em contas (alvo de FK de cargos): não conflita com leitura nem com a checagem de FK
--    (key share) do webhook e da API; segura só a criação de conta, que grava contas antes de membros;
--  * access exclusive nas tabelas que ganham coluna, trocam de policy ou ganham trigger: conversas antes de mensagens
--    (como a aplicação), membros (alvo da FK de responsável, checada depois da conversa) e as tabelas de
--    automação cujas policies trocam.
lock table public.contas in share row exclusive mode;
lock table public.conversas, public.mensagens, public.membros in access exclusive mode;
lock table public.automacoes, public.automacao_rascunhos, public.automacao_versoes, public.automacao_gatilhos_ignorados
  in access exclusive mode;

-- ---------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------
create table public.cargos (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null references public.contas (id) on delete cascade,
  nome text not null check (length(trim(nome)) between 1 and 60),
  -- O Administrador: único por conta, com acesso total, imutável (trigger abaixo).
  sistema boolean not null default false,
  -- Curto-circuito na RLS e na API: não depende de linhas em cargo_permissoes.
  acesso_total boolean not null default false,
  criado_em timestamptz not null default now(),
  -- Atualizado por salvar_cargo a cada gravação: o front escuta o próprio cargo no Realtime.
  atualizado_em timestamptz not null default now(),
  unique (id, conta_id),
  constraint cargos_acesso_total_sistema check (acesso_total = sistema)
);
create unique index cargos_nome_unico on public.cargos (conta_id, lower(trim(nome)));
create unique index cargos_sistema_unico on public.cargos (conta_id) where sistema;

-- Permissão nova entra com a feature, numa migration que troca o check cargo_permissoes_chave_valida.
create table public.cargo_permissoes (
  conta_id uuid not null,
  cargo_id uuid not null,
  chave text not null,
  primary key (cargo_id, chave),
  foreign key (cargo_id, conta_id) references public.cargos (id, conta_id) on delete cascade,
  constraint cargo_permissoes_chave_valida check (chave in (
    'mensagens.ver',
    'mensagens.enviar',
    'conversas.ver_todas',
    'conversas.iniciar',
    'conversas.transferir',
    'funil.ver',
    'funil.mover',
    'leads.ver',
    'leads.editar',
    'leads.excluir',
    'automacoes.ver',
    'automacoes.editar',
    'conexoes.gerenciar',
    'funis.gerenciar',
    'tags.gerenciar'
  ))
);
create index cargo_permissoes_conta_idx on public.cargo_permissoes (conta_id);

-- Preenchida pela migração dos dados abaixo; vira not null e ganha a FK depois.
alter table public.membros add column cargo_id uuid;

-- ---------------------------------------------------------------------------
-- Cargos padrão
-- ---------------------------------------------------------------------------

-- Cria Administrador (sistema), Supervisor (atendimento: sem leads.excluir, automacoes.editar e Configurações) e
-- Atendente. Devolve o id do Administrador.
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
      'funil.ver', 'funil.mover', 'leads.ver', 'leads.editar', 'automacoes.ver'
    ]) k;

  insert into public.cargos (conta_id, nome) values (p_conta_id, 'Atendente') returning id into v_atendente;
  insert into public.cargo_permissoes (conta_id, cargo_id, chave)
  select p_conta_id, v_atendente, k
    from unnest(array['mensagens.ver', 'mensagens.enviar', 'funil.ver', 'funil.mover', 'leads.ver', 'leads.editar']) k;

  return v_admin;
end;
$$;

-- ---------------------------------------------------------------------------
-- Migração dos membros existentes
--   admin → Administrador;
--   atendente → pela união das flags em todos os seus números (sem número = tudo desligado):
--     tudo ligado → Supervisor; tudo desligado → Atendente;
--     parcial → "Atendente + <capacidades>" (um por combinação na conta), com as chaves do Atendente mais as da
--     combinação.
-- Consequência aceita: quem tinha a flag num número e não em outro passa a tê-la em todos os seus números.
-- ---------------------------------------------------------------------------
do $$
declare
  v record;
  v_cargo uuid;
  v_nome text;
  v_extras text[];
begin
  perform public.criar_cargos_padrao(c.id) from public.contas c order by c.id;

  for v in
    select m.conta_id, m.usuario_id, m.papel,
           coalesce(bool_or(uc.ver_todas), false) as ver_todas,
           coalesce(bool_or(uc.iniciar_conversa), false) as iniciar,
           coalesce(bool_or(uc.transferir), false) as transferir
      from public.membros m
      left join public.usuario_conexoes uc on uc.conta_id = m.conta_id and uc.usuario_id = m.usuario_id
     group by m.conta_id, m.usuario_id, m.papel
     order by m.conta_id, m.usuario_id
  loop
    if v.papel = 'admin' then
      select g.id into v_cargo from public.cargos g where g.conta_id = v.conta_id and g.sistema;
    elsif v.ver_todas and v.iniciar and v.transferir then
      select g.id into v_cargo from public.cargos g where g.conta_id = v.conta_id and g.nome = 'Supervisor';
    elsif not (v.ver_todas or v.iniciar or v.transferir) then
      select g.id into v_cargo from public.cargos g where g.conta_id = v.conta_id and g.nome = 'Atendente';
    else
      v_nome := 'Atendente'
        || case when v.ver_todas then ' + ver todas' else '' end
        || case when v.iniciar then ' + iniciar conversa' else '' end
        || case when v.transferir then ' + transferir' else '' end;
      v_extras := array_remove(array[
        case when v.ver_todas then 'conversas.ver_todas' end,
        case when v.iniciar then 'conversas.iniciar' end,
        case when v.transferir then 'conversas.transferir' end
      ], null);
      select g.id into v_cargo from public.cargos g where g.conta_id = v.conta_id and g.nome = v_nome;
      if not found then
        insert into public.cargos (conta_id, nome) values (v.conta_id, v_nome) returning id into v_cargo;
        insert into public.cargo_permissoes (conta_id, cargo_id, chave)
        select v.conta_id, v_cargo, cp.chave
          from public.cargo_permissoes cp
          join public.cargos a on a.id = cp.cargo_id
         where a.conta_id = v.conta_id and a.nome = 'Atendente'
        union
        select v.conta_id, v_cargo, x from unnest(v_extras) x;
      end if;
    end if;

    update public.membros set cargo_id = v_cargo where conta_id = v.conta_id and usuario_id = v.usuario_id;
  end loop;
end;
$$;

alter table public.membros
  alter column cargo_id set not null,
  add constraint membros_cargo_fk foreign key (cargo_id, conta_id) references public.cargos (id, conta_id) on delete restrict;
create index membros_cargo_idx on public.membros (cargo_id);

-- ---------------------------------------------------------------------------
-- Helpers de acesso (security definer, usados pela RLS)
-- ---------------------------------------------------------------------------

-- "Admin" = o cargo do usuário tem acesso total (o Administrador). As policies que já a usam continuam valendo.
create or replace function public.sou_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
      from public.membros m
      join public.cargos g on g.id = m.cargo_id
     where m.usuario_id = (select auth.uid()) and g.acesso_total
  );
$$;

-- O cargo do usuário tem a chave (ou acesso total)? Usar na RLS como (select public.tenho_permissao('x')).
create or replace function public.tenho_permissao(p_chave text)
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
         or exists (select 1 from public.cargo_permissoes cp where cp.cargo_id = g.id and cp.chave = p_chave)
       )
  );
$$;

-- Conversa visível: admin, ou tem algum "ver" (Mensagens, Funil ou Leads) e
-- [é o responsável, ou o número é dele e (a conversa está sem responsável ou o cargo tem conversas.ver_todas)].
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
            or exists (
              select 1 from public.usuario_conexoes uc
              where uc.usuario_id = m.usuario_id
                and uc.conexao_id = c.conexao_id
                and (c.responsavel_id is null or (select public.tenho_permissao('conversas.ver_todas')))
            )
          )
        )
      )
  );
$$;

-- Lead visível: admin, ou o lead tem alguma conversa visível (mesma regra de pode_ver_conversa).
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
                or exists (
                  select 1 from public.usuario_conexoes uc
                  where uc.usuario_id = m.usuario_id
                    and uc.conexao_id = c.conexao_id
                    and (c.responsavel_id is null or (select public.tenho_permissao('conversas.ver_todas')))
                )
              )
          )
        )
      )
  );
$$;

-- ---------------------------------------------------------------------------
-- Regras de negócio (chamadas só pela API com service role)
-- ---------------------------------------------------------------------------

-- Cria conta + cargos padrão + membro Administrador + funil padrão.
create or replace function public.criar_conta(p_usuario_id uuid, p_email text, p_nome_conta text, p_nome text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_conta uuid;
  v_admin uuid;
begin
  insert into public.contas (nome) values (trim(p_nome_conta)) returning id into v_conta;
  v_admin := public.criar_cargos_padrao(v_conta);
  -- papel = 'admin': compatibilidade com a API antiga durante o deploy (ela lê papel); sai na contração.
  insert into public.membros (conta_id, usuario_id, cargo_id, papel, nome, email)
    values (v_conta, p_usuario_id, v_admin, 'admin', trim(p_nome), p_email);
  perform public.criar_funil(v_conta, 'Atendimento');
  return v_conta;
end;
$$;

-- Cria (p_cargo_id null) ou edita um cargo e troca as chaves dele numa transação só.
-- Sempre atualiza atualizado_em (o front reconsulta as permissões quando o próprio cargo muda no Realtime).
-- O pré-requisito do "ver" de cada grupo é conferido pela API.
-- Erros: cargo_inexistente (P0002), cargo_sistema (55000), chave_invalida (22023),
--        nome inválido (23514) ou repetido na conta (23505).
create or replace function public.salvar_cargo(p_conta_id uuid, p_cargo_id uuid, p_nome text, p_chaves text[])
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_cargo public.cargos%rowtype;
begin
  if p_cargo_id is null then
    insert into public.cargos (conta_id, nome) values (p_conta_id, trim(p_nome)) returning * into v_cargo;
  else
    select * into v_cargo from public.cargos where id = p_cargo_id and conta_id = p_conta_id for update;
    if not found then
      raise exception 'cargo_inexistente' using errcode = 'P0002';
    end if;
    if v_cargo.sistema then
      raise exception 'cargo_sistema' using errcode = '55000';
    end if;
    update public.cargos set nome = trim(p_nome), atualizado_em = now() where id = v_cargo.id;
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

-- Apaga um cargo. Com membros, exige um substituto da mesma conta (e diferente) e move os membros para ele antes.
-- Devolve quantos membros foram movidos.
-- Erros: cargo_inexistente (P0002), cargo_sistema (55000), cargo_com_membros (23503), substituto_invalido (22023).
create or replace function public.excluir_cargo(p_conta_id uuid, p_cargo_id uuid, p_substituto_id uuid)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_cargo public.cargos%rowtype;
  v_movidos integer := 0;
begin
  -- for update: segura a atribuição concorrente de membros a este cargo (a checagem de FK pede key share).
  select * into v_cargo from public.cargos where id = p_cargo_id and conta_id = p_conta_id for update;
  if not found then
    raise exception 'cargo_inexistente' using errcode = 'P0002';
  end if;
  if v_cargo.sistema then
    raise exception 'cargo_sistema' using errcode = '55000';
  end if;

  if exists (select 1 from public.membros where cargo_id = v_cargo.id) then
    if p_substituto_id is null then
      raise exception 'cargo_com_membros' using errcode = '23503';
    end if;
    if p_substituto_id = v_cargo.id
       or not exists (select 1 from public.cargos where id = p_substituto_id and conta_id = p_conta_id) then
      raise exception 'substituto_invalido' using errcode = '22023';
    end if;
    update public.membros set cargo_id = p_substituto_id where conta_id = p_conta_id and cargo_id = v_cargo.id;
    get diagnostics v_movidos = row_count;
  end if;

  delete from public.cargos where id = v_cargo.id;
  return v_movidos;
end;
$$;

-- Apaga de vez um lead: conversas, mensagens, movimentos, tags, eventos, execuções (com os passos) e gatilhos
-- ignorados saem pelas FKs em cascata. Os arquivos no Storage ficam com a API: devolve as conversas apagadas
-- (midias/{conta}/{conversa}/) e o caminho da foto do lead (fotos-leads), se houver.
-- Travas: os eventos do lead primeiro (o consumidor de automações trava os eventos do lote antes da trava do lead),
-- depois a ordem de sempre: travar_lead (advisory) → lead → conversas → execuções → eventos de novo.
-- Isso reduz, mas não elimina, o ciclo com o consumidor: um evento gravado entre a primeira trava e a do lead pode
-- ser pego por um consumidor que então espera a trava do lead, e o Postgres derruba uma das duas com 40P01.
-- Se for esta, nada foi apagado e a API repete a chamada; se for o consumidor, ele adia o evento (já trata 40P01).
-- p_conversa_ids: as conversas que a API viu (e cuja visibilidade conferiu) antes de chamar. Sob as travas, se o
-- conjunto de conversas do lead for outro (uma conversa nova nasceu no meio), aborta sem apagar nada.
-- Erros: lead_inexistente (P0002), lead_conversas_mudaram (55000).
create or replace function public.excluir_lead(p_conta_id uuid, p_lead_id uuid, p_conversa_ids uuid[])
returns table (conversa_ids uuid[], foto_path text)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_variable
declare
  v_lead public.leads%rowtype;
  v_conversas uuid[];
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

  delete from public.leads l where l.id = v_lead.id;

  return query select v_conversas, v_lead.foto_path;
end;
$$;

-- ---------------------------------------------------------------------------
-- Automações: elegibilidade pelo cargo (substitui as versões de 20261208161254_automacoes.sql, que liam
-- membros.papel). Mesma regra do destino da transferência manual: cargo com acesso total, ou o número da conversa
-- em usuario_conexoes e o cargo com mensagens.ver. Corpo igual, trocando só a checagem de elegibilidade.
-- ---------------------------------------------------------------------------

-- Nó rodizio: round-robin sequencial por nó sob trava do ponteiro.
-- Pula quem não é membro da conta e quem não atende a conversa: elegível é cargo com acesso total, ou o número
-- da conversa e mensagens.ver no cargo.
-- Resultado: ('ok', usuario, null) | ('pulado', null, 'conversa_com_responsavel') |
--            ('erro', null, 'sem_conversa' | 'lista_vazia' | 'nenhum_elegivel').
-- Grava o passo e avança para p_proximo_no (null = conclui) na mesma transação do ponteiro.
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

-- Nó definir_responsavel. Elegível: cargo com acesso total, ou o número da conversa e mensagens.ver no cargo
-- (sem isso: 'sem_acesso_conexao').
-- Resultado: ('ok', usuario, null) | ('pulado', null, 'conversa_com_responsavel') |
--            ('erro', null, 'sem_conversa' | 'membro_inexistente' | 'sem_acesso_conexao').
-- 'membro_inexistente' é referência quebrada: o worker marca precisa_revisao.
-- Grava o passo e avança para p_proximo_no (null = conclui) na mesma transação.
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

-- ---------------------------------------------------------------------------
-- Prévia da última mensagem: sai de conversas (que quem tem só funil.ver ou leads.ver lê, inclusive pelo Realtime)
-- para conversa_previas, com a mesma regra de mensagens (conversa visível e mensagens.ver).
-- conversas.ultima_mensagem_previa fica null e sai na migration de contração ("Depois do deploy" no plano).
-- ---------------------------------------------------------------------------
create table public.conversa_previas (
  conversa_id uuid primary key,
  conta_id uuid not null,
  previa text,
  atualizado_em timestamptz not null default now(),
  foreign key (conversa_id, conta_id) references public.conversas (id, conta_id) on delete cascade
);
create index conversa_previas_conta_idx on public.conversa_previas (conta_id);

insert into public.conversa_previas (conversa_id, conta_id, previa, atualizado_em)
select c.id, c.conta_id, c.ultima_mensagem_previa, coalesce(c.ultima_mensagem_em, c.criado_em)
  from public.conversas c
 where c.ultima_mensagem_previa is not null;
update public.conversas set ultima_mensagem_previa = null where ultima_mensagem_previa is not null;

-- Funções que escreviam conversas.ultima_mensagem_previa (versões de 20261208161254_automacoes.sql).
-- Corpo igual, trocando só a prévia: passa a ir para conversa_previas.

-- REGRA CENTRAL (mesma regra de entrada/reentrada da fundação e das automações).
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
  p_criado_em timestamptz default now()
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
  if p_from_me and p_externo_id is not null then
    update public.mensagens m
       set externo_id = p_externo_id, status = 'enviada', erro = null
     where m.id = (
       select m2.id from public.mensagens m2
        where m2.conversa_id = v_conversa
          and m2.origem in ('crm', 'automacao')
          and m2.externo_id is null
          and m2.status in ('pendente', 'falhou')
          and m2.tipo = p_tipo
          and (p_tipo <> 'texto' or m2.texto is not distinct from p_texto)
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

  insert into public.mensagens
    (conta_id, conversa_id, direcao, origem, tipo, texto, midia_path, midia_mime, midia_nome, status, externo_id, criado_em)
  values
    (v_conexao.conta_id, v_conversa,
     case when p_from_me then 'saida' else 'entrada' end::public.mensagem_direcao,
     case when p_from_me then 'celular' else 'lead' end::public.mensagem_origem,
     p_tipo, p_texto, p_midia_path, p_midia_mime, p_midia_nome,
     case when p_from_me then 'enviada' else 'recebida' end::public.mensagem_status,
     p_externo_id, v_criado)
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

-- Registra mensagem enviada (status pendente) e atualiza a prévia e o horário da conversa.
--  * p_origem 'crm' (padrão): atribui o responsável se a conversa não tem um e zera nao_lidas.
--  * p_origem 'automacao': não mexe no responsável nem em nao_lidas; p_usuario_id pode ser nulo.
-- Trava na mesma ordem de registrar_mensagem_recebida (advisory → lead → conversa) para não haver deadlock.
create or replace function public.registrar_mensagem_enviada(
  p_conta_id uuid,
  p_conversa_id uuid,
  p_usuario_id uuid,
  p_tipo public.mensagem_tipo,
  p_texto text,
  p_midia_path text default null,
  p_midia_mime text default null,
  p_midia_nome text default null,
  p_origem public.mensagem_origem default 'crm'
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
begin
  if p_origem is null or p_origem not in ('crm', 'automacao') then
    raise exception 'origem_invalida' using errcode = '22023';
  end if;
  v_automacao := p_origem = 'automacao';

  select l.telefone into v_telefone
    from public.conversas c join public.leads l on l.id = c.lead_id
   where c.id = p_conversa_id and c.conta_id = p_conta_id;
  if not found then
    raise exception 'conversa_inexistente' using errcode = 'P0002';
  end if;

  perform public.travar_lead(p_conta_id, v_telefone);
  perform 1 from public.leads where conta_id = p_conta_id and telefone = v_telefone for update;
  select * into v_conversa from public.conversas where id = p_conversa_id for update;

  insert into public.mensagens
    (conta_id, conversa_id, direcao, origem, tipo, texto, midia_path, midia_mime, midia_nome, status, enviado_por)
  values
    (v_conversa.conta_id, v_conversa.id, 'saida', p_origem, p_tipo, p_texto, p_midia_path, p_midia_mime, p_midia_nome, 'pendente', p_usuario_id)
  returning id into v_msg;

  v_previa := public.previa_mensagem(p_tipo, p_texto);

  update public.conversas
     set ultima_mensagem_em = now(),
         nao_lidas = case when v_automacao then nao_lidas else 0 end,
         responsavel_id = case when v_automacao then responsavel_id else coalesce(responsavel_id, p_usuario_id) end
   where id = v_conversa.id;

  -- A prévia mora em conversa_previas (só quem tem mensagens.ver lê).
  insert into public.conversa_previas (conversa_id, conta_id, previa, atualizado_em)
  values (v_conversa.id, v_conversa.conta_id, v_previa, now())
  on conflict (conversa_id) do update set previa = excluded.previa, atualizado_em = excluded.atualizado_em;

  update public.leads
     set ultima_mensagem_em = now()
   where id = v_conversa.lead_id;

  return v_msg;
end;
$$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- A conta nunca fica sem membro no cargo de sistema (troca de cargo ou remoção do último Administrador).
-- Exceção: a própria conta sendo apagada (cascata; a linha da conta já não existe quando os membros saem).
-- Trava a linha do cargo de sistema (for no key update: não conflita com a key share da FK de membros), para duas
-- remoções simultâneas de Administradores diferentes não passarem juntas pela contagem.
create or replace function public.membros_garantir_administrador()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_sistema uuid;
begin
  if tg_op = 'UPDATE' and new.cargo_id is not distinct from old.cargo_id then
    return null;
  end if;
  if not exists (select 1 from public.cargos g where g.id = old.cargo_id and g.sistema) then
    return null;
  end if;
  if not exists (select 1 from public.contas c where c.id = old.conta_id) then
    return null;
  end if;
  select g.id into v_sistema from public.cargos g where g.conta_id = old.conta_id and g.sistema for no key update;
  if not exists (select 1 from public.membros m where m.conta_id = old.conta_id and m.cargo_id = v_sistema) then
    raise exception 'conta_sem_administrador' using errcode = '55000';
  end if;
  return null;
end;
$$;

create trigger membros_garantir_administrador
  after update of cargo_id or delete on public.membros
  for each row execute function public.membros_garantir_administrador();

-- Compatibilidade, sai na contração: entre esta migration e o release novo, a API antiga ainda lê e grava papel.
--  * insert sem cargo_id (convite da API antiga): o cargo vem do papel. admin → cargo de sistema da conta;
--    atendente → cargo "Atendente" da conta. Sem o cargo correspondente (Atendente renomeado ou apagado), erro claro
--    em vez de chutar;
--  * todo insert e toda troca de cargo_id: papel acompanha o cargo ('admin' no cargo de sistema, senão 'atendente'),
--    para um rollback para a API antiga não devolver admin a quem foi rebaixado (nem tirar de quem foi promovido).
create or replace function public.membros_cargo_por_papel()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_sistema boolean;
begin
  if tg_op = 'INSERT' and new.cargo_id is null then
    if new.papel = 'admin' then
      select g.id into new.cargo_id from public.cargos g where g.conta_id = new.conta_id and g.sistema;
    else
      select g.id into new.cargo_id from public.cargos g where g.conta_id = new.conta_id and g.nome = 'Atendente';
    end if;
    if new.cargo_id is null then
      raise exception 'cargo_padrao_inexistente' using errcode = 'P0002',
        detail = format('Membro sem cargo_id e a conta não tem o cargo correspondente ao papel %s.', new.papel);
    end if;
  end if;
  -- Cargo de outra conta ou inexistente: a FK recusa logo depois; aqui só não mexe no papel.
  select g.sistema into v_sistema from public.cargos g where g.id = new.cargo_id and g.conta_id = new.conta_id;
  if found then
    new.papel := case when v_sistema then 'admin' else 'atendente' end::public.papel_membro;
  end if;
  return new;
end;
$$;

create trigger membros_cargo_por_papel
  before insert or update of cargo_id on public.membros
  for each row execute function public.membros_cargo_por_papel();

-- Cargo de sistema: não muda sistema, acesso_total, nome nem conta; nenhum cargo vira de sistema;
-- não se apaga (exceto na cascata da conta, quando a linha da conta já não existe).
create or replace function public.cargos_proteger_sistema()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.sistema and exists (select 1 from public.contas c where c.id = old.conta_id) then
      raise exception 'cargo_sistema' using errcode = '55000';
    end if;
    return old;
  end if;
  if new.sistema is distinct from old.sistema
     or (old.sistema and (
       new.acesso_total is distinct from old.acesso_total
       or new.nome is distinct from old.nome
       or new.conta_id is distinct from old.conta_id
     )) then
    raise exception 'cargo_sistema' using errcode = '55000';
  end if;
  return new;
end;
$$;

create trigger cargos_proteger_sistema
  before update or delete on public.cargos
  for each row execute function public.cargos_proteger_sistema();

-- O cargo de sistema não recebe chaves (acesso_total já é tudo).
create or replace function public.cargo_permissoes_sem_sistema()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from public.cargos g where g.id = new.cargo_id and g.sistema) then
    raise exception 'cargo_sistema' using errcode = '55000';
  end if;
  return new;
end;
$$;

create trigger cargo_permissoes_sem_sistema
  before insert or update on public.cargo_permissoes
  for each row execute function public.cargo_permissoes_sem_sistema();

-- ---------------------------------------------------------------------------
-- Permissões (mesmo padrão da fundação)
-- ---------------------------------------------------------------------------
revoke all on public.cargos, public.cargo_permissoes, public.conversa_previas from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

grant select on public.cargos, public.cargo_permissoes, public.conversa_previas to authenticated;

grant execute on function
  public.minha_conta(), public.sou_admin(), public.tenho_permissao(text),
  public.pode_ver_conversa(uuid), public.pode_ver_lead(uuid)
to authenticated;

grant execute on all functions in schema public to service_role;
grant all on all tables in schema public to service_role;

-- ---------------------------------------------------------------------------
-- RLS (somente leitura)
-- ---------------------------------------------------------------------------
alter table public.cargos enable row level security;
alter table public.cargo_permissoes enable row level security;
alter table public.conversa_previas enable row level security;

create policy cargos_select on public.cargos for select to authenticated
  using (conta_id = (select public.minha_conta()));
create policy cargo_permissoes_select on public.cargo_permissoes for select to authenticated
  using (conta_id = (select public.minha_conta()));

-- Mesma regra de pode_ver_conversa, inline para o planner virar junção.
-- leads, lead_movimentos, lead_tags, automacao_execucoes e automacao_passos consultam conversas (que passa por esta
-- policy) e sou_admin (agora "acesso total"): continuam como estão.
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

-- Mensagens: além da conversa visível, exige mensagens.ver.
drop policy mensagens_select on public.mensagens;
create policy mensagens_select on public.mensagens for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and (select public.tenho_permissao('mensagens.ver'))
    and conversa_id in (select c.id from public.conversas c)
  );

-- Prévia da última mensagem: mesma regra de mensagens.
create policy conversa_previas_select on public.conversa_previas for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and (select public.tenho_permissao('mensagens.ver'))
    and conversa_id in (select c.id from public.conversas c)
  );

-- Automações: automacoes.ver no lugar de sou_admin(). Sem a chave, continua vendo os fluxos ativos e não excluídos
-- (disparo manual no painel do lead). Execuções e passos: sem mudança.
drop policy automacoes_select on public.automacoes;
create policy automacoes_select on public.automacoes for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and ((select public.tenho_permissao('automacoes.ver')) or (status = 'ativa' and excluido_em is null))
  );
drop policy automacao_rascunhos_select on public.automacao_rascunhos;
create policy automacao_rascunhos_select on public.automacao_rascunhos for select to authenticated
  using (conta_id = (select public.minha_conta()) and (select public.tenho_permissao('automacoes.ver')));
drop policy automacao_versoes_select on public.automacao_versoes;
create policy automacao_versoes_select on public.automacao_versoes for select to authenticated
  using (conta_id = (select public.minha_conta()) and (select public.tenho_permissao('automacoes.ver')));
drop policy automacao_gatilhos_ignorados_select on public.automacao_gatilhos_ignorados;
create policy automacao_gatilhos_ignorados_select on public.automacao_gatilhos_ignorados for select to authenticated
  using (conta_id = (select public.minha_conta()) and (select public.tenho_permissao('automacoes.ver')));

-- ---------------------------------------------------------------------------
-- Realtime: o front escuta o próprio cargo (salvar_cargo sempre atualiza atualizado_em). cargo_permissoes fica
-- de fora: a mudança de chaves chega pelo cargo. membros fica de fora: a troca de cargo o front percebe no foco
-- da janela e quando a API devolve 403. conversa_previas entra: a lista de conversas atualiza a prévia por ela
-- (com a RLS acima, só chega a quem tem mensagens.ver).
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.cargos, public.conversa_previas;

commit;
