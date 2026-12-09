-- Dados do lead: e-mail, aniversário, documento (CPF/CNPJ), empresa, endereço, telefones extras e anotações.
-- Toda alteração vira evento no histórico do lead (lead_movimentos, estendida aqui com tipo e campo).
--
-- Documento: o front (authenticated) não lê a coluna leads.documento. O select de leads passa a ser por
-- coluna (privilégio de coluna): todas as colunas menos documento. O front lê documento_mascarado
-- (coluna gerada). O Realtime respeita o privilégio de coluna (realtime.apply_rls marca a coluna como não
-- selecionável e ela não vai no payload). Coluna nova em leads precisa entrar no grant de select abaixo
-- numa migration futura; o teste dados_lead_test.sql falha se documento ficar legível.
--
-- Endereço em colunas (cep, logradouro, numero, complemento, bairro, cidade, uf), não em jsonb: cada campo
-- tem o próprio check, entra tipado nos tipos gerados e cidade/UF ficam filtráveis. Cidade e UF do lead
-- são as do endereço (um par só).
--
-- Locks antes de qualquer DDL, na ordem da aplicação (leads → lead_movimentos); membros entra por causa da
-- FK de lead_anotacoes.autor_id (share row exclusive basta para criar a FK e não bloqueia leituras).
begin;
set local lock_timeout = '5s';
lock table public.leads, public.lead_movimentos in access exclusive mode;
lock table public.membros in share row exclusive mode;

-- ---------------------------------------------------------------------------
-- Campos no lead
-- ---------------------------------------------------------------------------
alter table public.leads
  add column email text
    check (email is null or (char_length(email) between 3 and 254 and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  add column aniversario_dia smallint check (aniversario_dia between 1 and 31),
  add column aniversario_mes smallint check (aniversario_mes between 1 and 12),
  add column aniversario_ano smallint check (aniversario_ano between 1900 and 2100),
  -- Só dígitos: 11 (CPF) ou 14 (CNPJ). O dígito verificador é conferido na API.
  add column documento text check (documento is null or documento ~ '^([0-9]{11}|[0-9]{14})$'),
  add column empresa text check (empresa is null or char_length(trim(empresa)) between 1 and 120),
  add column cep text check (cep is null or cep ~ '^[0-9]{8}$'),
  add column logradouro text check (logradouro is null or char_length(trim(logradouro)) between 1 and 200),
  add column numero text check (numero is null or char_length(trim(numero)) between 1 and 20),
  add column complemento text check (complemento is null or char_length(trim(complemento)) between 1 and 100),
  add column bairro text check (bairro is null or char_length(trim(bairro)) between 1 and 100),
  add column cidade text check (cidade is null or char_length(trim(cidade)) between 1 and 100),
  add column uf text check (uf is null or uf in (
    'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
    'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO')),
  -- Dia e mês juntos; ano só com dia e mês.
  add constraint leads_aniversario_completo check (
    (aniversario_dia is null) = (aniversario_mes is null) and (aniversario_ano is null or aniversario_dia is not null)
  ),
  -- Dia existe no mês; 29/02 com ano só em ano bissexto.
  add constraint leads_aniversario_valido check (
    aniversario_dia is null
    or (
      aniversario_dia <= case when aniversario_mes = 2 then 29 when aniversario_mes in (4, 6, 9, 11) then 30 else 31 end
      and not (
        aniversario_mes = 2 and aniversario_dia = 29 and aniversario_ano is not null
        and not ((aniversario_ano % 4 = 0 and aniversario_ano % 100 <> 0) or aniversario_ano % 400 = 0)
      )
    )
  );

-- Máscara que o front pode ler: CPF ***.456.789-**, CNPJ **.345.678/****-**.
alter table public.leads
  add column documento_mascarado text generated always as (
    case
      when documento is null then null
      when length(documento) = 11 then '***.' || substr(documento, 4, 3) || '.' || substr(documento, 7, 3) || '-**'
      else '**.' || substr(documento, 3, 3) || '.' || substr(documento, 6, 3) || '/****-**'
    end
  ) stored,
  -- mês * 100 + dia (ex.: 312 = 12 de março), para o filtro de aniversariantes.
  add column aniversario_md smallint generated always as (aniversario_mes * 100 + aniversario_dia) stored;

create unique index leads_documento_unico on public.leads (conta_id, documento) where documento is not null;
create index leads_aniversario_idx on public.leads (conta_id, aniversario_md) where aniversario_md is not null;

-- Privilégio de coluna: authenticated lê tudo de leads, menos documento.
revoke select on public.leads from authenticated;
grant select (
  id, conta_id, telefone, nome, funil_id, etapa_id, ultima_mensagem_em, criado_em, foto_path, foto_atualizada_em,
  email, aniversario_dia, aniversario_mes, aniversario_ano, aniversario_md, documento_mascarado, empresa,
  cep, logradouro, numero, complemento, bairro, cidade, uf
) on public.leads to authenticated;

-- ---------------------------------------------------------------------------
-- Histórico: lead_movimentos passa a guardar também eventos da ficha.
--   tipo 'movimento' = o que já existia (motivo e para_etapa_nome obrigatórios).
--   dado_alterado / documento_revelado: campo diz qual dado. Nunca o valor.
--   telefone_* e anotacao_*: só o fato e quem fez.
-- O trigger de automação (automacao_evento_movimento) só age com para_etapa_id, que é nulo nos eventos.
-- ---------------------------------------------------------------------------
create type public.lead_evento_tipo as enum (
  'movimento',
  'dado_alterado',
  'documento_revelado',
  'telefone_adicionado',
  'telefone_alterado',
  'telefone_removido',
  'anotacao_adicionada',
  'anotacao_editada',
  'anotacao_apagada'
);

alter table public.lead_movimentos
  add column tipo public.lead_evento_tipo not null default 'movimento',
  add column campo text check (campo is null or campo in ('nome', 'email', 'aniversario', 'cpf', 'cnpj', 'empresa', 'endereco')),
  alter column motivo drop not null,
  alter column para_etapa_nome drop not null,
  add constraint lead_movimentos_tipo_coerente check (
    case
      when tipo = 'movimento' then motivo is not null and para_etapa_nome is not null and campo is null
      when tipo in ('dado_alterado', 'documento_revelado') then
        campo is not null and motivo is null and para_etapa_nome is null and para_etapa_id is null and de_etapa_id is null
      else campo is null and motivo is null and para_etapa_nome is null and para_etapa_id is null and de_etapa_id is null
    end
  ),
  add constraint lead_movimentos_revelado_documento check (tipo <> 'documento_revelado' or campo in ('cpf', 'cnpj'));

-- ---------------------------------------------------------------------------
-- Telefones extras
-- ---------------------------------------------------------------------------
create table public.lead_telefones (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null,
  lead_id uuid not null,
  numero text not null check (numero ~ '^[0-9]{8,15}$'),
  rotulo text check (rotulo is null or char_length(trim(rotulo)) between 1 and 30),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  foreign key (lead_id, conta_id) references public.leads (id, conta_id) on delete cascade,
  constraint lead_telefones_numero_unico unique (lead_id, numero)
);
create index lead_telefones_conta_idx on public.lead_telefones (conta_id);

create trigger lead_telefones_atualizado_em
  before update on public.lead_telefones
  for each row execute function public.tocar_atualizado_em();

-- ---------------------------------------------------------------------------
-- Anotações. Autor removido da conta: autor_id fica nulo e a anotação continua.
-- ---------------------------------------------------------------------------
create table public.lead_anotacoes (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null,
  lead_id uuid not null,
  autor_id uuid,
  texto text not null check (char_length(trim(texto)) between 1 and 5000 and char_length(texto) <= 5000),
  criado_em timestamptz not null default now(),
  editado_em timestamptz,
  foreign key (lead_id, conta_id) references public.leads (id, conta_id) on delete cascade,
  foreign key (conta_id, autor_id) references public.membros (conta_id, usuario_id) on delete set null (autor_id)
);
create index lead_anotacoes_lead_idx on public.lead_anotacoes (lead_id, criado_em desc);
create index lead_anotacoes_autor_idx on public.lead_anotacoes (conta_id, autor_id) where autor_id is not null;

-- ---------------------------------------------------------------------------
-- Funções (só a API, com service role). A permissão de ver o lead é checada na API antes.
-- ---------------------------------------------------------------------------

-- Grava um evento da ficha no histórico.
create or replace function public.registrar_evento_lead(
  p_conta_id uuid,
  p_lead_id uuid,
  p_usuario_id uuid,
  p_tipo public.lead_evento_tipo,
  p_campo text default null
)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.lead_movimentos (conta_id, lead_id, tipo, campo, usuario_id)
  values (p_conta_id, p_lead_id, p_tipo, p_campo, p_usuario_id);
$$;

-- Atualiza os dados do lead. p_dados traz só as chaves que mudam (ausente = mantém; null = apaga):
-- nome, email, aniversario_dia, aniversario_mes, aniversario_ano, documento, empresa, cep, logradouro,
-- numero, complemento, bairro, cidade, uf. A API já validou e normalizou.
-- Gera um evento dado_alterado por campo que mudou de fato (endereço conta como um campo só) e devolve
-- os campos. Documento repetido na conta: unique_violation (23505) em leads_documento_unico.
create or replace function public.atualizar_dados_lead(
  p_conta_id uuid,
  p_lead_id uuid,
  p_usuario_id uuid,
  p_dados jsonb
)
returns text[]
language plpgsql security definer set search_path = ''
as $$
declare
  v_antes public.leads%rowtype;
  v_depois public.leads%rowtype;
  v_campos text[] := array[]::text[];
  v_campo text;
begin
  if p_dados is null or jsonb_typeof(p_dados) <> 'object' then
    raise exception 'dados_invalidos' using errcode = '22023';
  end if;

  select * into v_antes from public.leads where id = p_lead_id and conta_id = p_conta_id for update;
  if not found then
    raise exception 'lead_inexistente' using errcode = 'P0002';
  end if;

  update public.leads l set
    nome = case when p_dados ? 'nome' then nullif(trim(p_dados ->> 'nome'), '') else l.nome end,
    email = case when p_dados ? 'email' then nullif(lower(trim(p_dados ->> 'email')), '') else l.email end,
    aniversario_dia = case when p_dados ? 'aniversario_dia' then (p_dados ->> 'aniversario_dia')::smallint else l.aniversario_dia end,
    aniversario_mes = case when p_dados ? 'aniversario_mes' then (p_dados ->> 'aniversario_mes')::smallint else l.aniversario_mes end,
    aniversario_ano = case when p_dados ? 'aniversario_ano' then (p_dados ->> 'aniversario_ano')::smallint else l.aniversario_ano end,
    documento = case when p_dados ? 'documento' then nullif(p_dados ->> 'documento', '') else l.documento end,
    empresa = case when p_dados ? 'empresa' then nullif(trim(p_dados ->> 'empresa'), '') else l.empresa end,
    cep = case when p_dados ? 'cep' then nullif(p_dados ->> 'cep', '') else l.cep end,
    logradouro = case when p_dados ? 'logradouro' then nullif(trim(p_dados ->> 'logradouro'), '') else l.logradouro end,
    numero = case when p_dados ? 'numero' then nullif(trim(p_dados ->> 'numero'), '') else l.numero end,
    complemento = case when p_dados ? 'complemento' then nullif(trim(p_dados ->> 'complemento'), '') else l.complemento end,
    bairro = case when p_dados ? 'bairro' then nullif(trim(p_dados ->> 'bairro'), '') else l.bairro end,
    cidade = case when p_dados ? 'cidade' then nullif(trim(p_dados ->> 'cidade'), '') else l.cidade end,
    uf = case when p_dados ? 'uf' then nullif(upper(trim(p_dados ->> 'uf')), '') else l.uf end
  where l.id = v_antes.id
  returning * into v_depois;

  if v_antes.nome is distinct from v_depois.nome then v_campos := array_append(v_campos, 'nome'); end if;
  if v_antes.email is distinct from v_depois.email then v_campos := array_append(v_campos, 'email'); end if;
  if (v_antes.aniversario_dia, v_antes.aniversario_mes, v_antes.aniversario_ano)
     is distinct from (v_depois.aniversario_dia, v_depois.aniversario_mes, v_depois.aniversario_ano) then
    v_campos := array_append(v_campos, 'aniversario');
  end if;
  if v_antes.documento is distinct from v_depois.documento then
    -- Só o tipo (CPF ou CNPJ) vai para o histórico, nunca o número.
    v_campos := array_append(v_campos, case when length(coalesce(v_depois.documento, v_antes.documento)) = 14 then 'cnpj' else 'cpf' end);
  end if;
  if v_antes.empresa is distinct from v_depois.empresa then v_campos := array_append(v_campos, 'empresa'); end if;
  if (v_antes.cep, v_antes.logradouro, v_antes.numero, v_antes.complemento, v_antes.bairro, v_antes.cidade, v_antes.uf)
     is distinct from (v_depois.cep, v_depois.logradouro, v_depois.numero, v_depois.complemento, v_depois.bairro, v_depois.cidade, v_depois.uf) then
    v_campos := array_append(v_campos, 'endereco');
  end if;

  foreach v_campo in array v_campos loop
    perform public.registrar_evento_lead(p_conta_id, p_lead_id, p_usuario_id, 'dado_alterado', v_campo);
  end loop;
  return v_campos;
end;
$$;

-- Devolve o documento inteiro e registra quem revelou. Lead sem documento: null, sem evento.
create or replace function public.revelar_documento(p_conta_id uuid, p_lead_id uuid, p_usuario_id uuid)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_documento text;
begin
  select l.documento into v_documento from public.leads l where l.id = p_lead_id and l.conta_id = p_conta_id;
  if not found then
    raise exception 'lead_inexistente' using errcode = 'P0002';
  end if;
  if v_documento is null then
    return null;
  end if;
  perform public.registrar_evento_lead(
    p_conta_id, p_lead_id, p_usuario_id, 'documento_revelado',
    case when length(v_documento) = 14 then 'cnpj' else 'cpf' end);
  return v_documento;
end;
$$;

-- Telefones extras. Número repetido no lead: 23505 (lead_telefones_numero_unico). Até 10 por lead.
create or replace function public.adicionar_telefone_lead(
  p_conta_id uuid,
  p_lead_id uuid,
  p_usuario_id uuid,
  p_numero text,
  p_rotulo text
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform 1 from public.leads where id = p_lead_id and conta_id = p_conta_id for update;
  if not found then
    raise exception 'lead_inexistente' using errcode = 'P0002';
  end if;
  if (select count(*) from public.lead_telefones t where t.lead_id = p_lead_id) >= 10 then
    raise exception 'limite_telefones' using errcode = '55000';
  end if;
  insert into public.lead_telefones (conta_id, lead_id, numero, rotulo)
  values (p_conta_id, p_lead_id, p_numero, nullif(trim(p_rotulo), ''))
  returning id into v_id;
  perform public.registrar_evento_lead(p_conta_id, p_lead_id, p_usuario_id, 'telefone_adicionado');
  return v_id;
end;
$$;

create or replace function public.alterar_telefone_lead(
  p_conta_id uuid,
  p_telefone_id uuid,
  p_usuario_id uuid,
  p_numero text,
  p_rotulo text
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_antes public.lead_telefones%rowtype;
begin
  select * into v_antes from public.lead_telefones t where t.id = p_telefone_id and t.conta_id = p_conta_id for update;
  if not found then
    raise exception 'telefone_inexistente' using errcode = 'P0002';
  end if;
  update public.lead_telefones t
     set numero = p_numero, rotulo = nullif(trim(p_rotulo), '')
   where t.id = v_antes.id
     and (t.numero, t.rotulo) is distinct from (p_numero, nullif(trim(p_rotulo), ''));
  if found then
    perform public.registrar_evento_lead(p_conta_id, v_antes.lead_id, p_usuario_id, 'telefone_alterado');
  end if;
end;
$$;

create or replace function public.remover_telefone_lead(p_conta_id uuid, p_telefone_id uuid, p_usuario_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_lead uuid;
begin
  delete from public.lead_telefones t
   where t.id = p_telefone_id and t.conta_id = p_conta_id
  returning t.lead_id into v_lead;
  if v_lead is null then
    raise exception 'telefone_inexistente' using errcode = 'P0002';
  end if;
  perform public.registrar_evento_lead(p_conta_id, v_lead, p_usuario_id, 'telefone_removido');
end;
$$;

-- Anotações. Só o autor edita; o autor ou um admin da conta apaga. Senão, sem_permissao (42501).
create or replace function public.adicionar_anotacao(p_conta_id uuid, p_lead_id uuid, p_usuario_id uuid, p_texto text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform 1 from public.leads where id = p_lead_id and conta_id = p_conta_id;
  if not found then
    raise exception 'lead_inexistente' using errcode = 'P0002';
  end if;
  insert into public.lead_anotacoes (conta_id, lead_id, autor_id, texto)
  values (p_conta_id, p_lead_id, p_usuario_id, p_texto)
  returning id into v_id;
  perform public.registrar_evento_lead(p_conta_id, p_lead_id, p_usuario_id, 'anotacao_adicionada');
  return v_id;
end;
$$;

create or replace function public.editar_anotacao(p_conta_id uuid, p_anotacao_id uuid, p_usuario_id uuid, p_texto text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_nota public.lead_anotacoes%rowtype;
begin
  select * into v_nota from public.lead_anotacoes a where a.id = p_anotacao_id and a.conta_id = p_conta_id for update;
  if not found then
    raise exception 'anotacao_inexistente' using errcode = 'P0002';
  end if;
  if v_nota.autor_id is distinct from p_usuario_id then
    raise exception 'sem_permissao' using errcode = '42501';
  end if;
  if v_nota.texto = p_texto then
    return;
  end if;
  update public.lead_anotacoes a set texto = p_texto, editado_em = now() where a.id = v_nota.id;
  perform public.registrar_evento_lead(p_conta_id, v_nota.lead_id, p_usuario_id, 'anotacao_editada');
end;
$$;

create or replace function public.apagar_anotacao(p_conta_id uuid, p_anotacao_id uuid, p_usuario_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_nota public.lead_anotacoes%rowtype;
  v_admin boolean;
begin
  select * into v_nota from public.lead_anotacoes a where a.id = p_anotacao_id and a.conta_id = p_conta_id for update;
  if not found then
    raise exception 'anotacao_inexistente' using errcode = 'P0002';
  end if;
  select m.papel = 'admin' into v_admin from public.membros m where m.conta_id = p_conta_id and m.usuario_id = p_usuario_id;
  if v_nota.autor_id is distinct from p_usuario_id and not coalesce(v_admin, false) then
    raise exception 'sem_permissao' using errcode = '42501';
  end if;
  delete from public.lead_anotacoes a where a.id = v_nota.id;
  perform public.registrar_evento_lead(p_conta_id, v_nota.lead_id, p_usuario_id, 'anotacao_apagada');
end;
$$;

revoke execute on function public.registrar_evento_lead(uuid, uuid, uuid, public.lead_evento_tipo, text) from public, anon, authenticated;
revoke execute on function public.atualizar_dados_lead(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.revelar_documento(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.adicionar_telefone_lead(uuid, uuid, uuid, text, text) from public, anon, authenticated;
revoke execute on function public.alterar_telefone_lead(uuid, uuid, uuid, text, text) from public, anon, authenticated;
revoke execute on function public.remover_telefone_lead(uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.adicionar_anotacao(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.editar_anotacao(uuid, uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.apagar_anotacao(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.registrar_evento_lead(uuid, uuid, uuid, public.lead_evento_tipo, text) to service_role;
grant execute on function public.atualizar_dados_lead(uuid, uuid, uuid, jsonb) to service_role;
grant execute on function public.revelar_documento(uuid, uuid, uuid) to service_role;
grant execute on function public.adicionar_telefone_lead(uuid, uuid, uuid, text, text) to service_role;
grant execute on function public.alterar_telefone_lead(uuid, uuid, uuid, text, text) to service_role;
grant execute on function public.remover_telefone_lead(uuid, uuid, uuid) to service_role;
grant execute on function public.adicionar_anotacao(uuid, uuid, uuid, text) to service_role;
grant execute on function public.editar_anotacao(uuid, uuid, uuid, text) to service_role;
grant execute on function public.apagar_anotacao(uuid, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Permissões e RLS (somente leitura para authenticated, mesma regra de lead_tags)
-- ---------------------------------------------------------------------------
revoke all on public.lead_telefones, public.lead_anotacoes from anon, authenticated;
grant select on public.lead_telefones, public.lead_anotacoes to authenticated;
grant all on public.lead_telefones, public.lead_anotacoes to service_role;

alter table public.lead_telefones enable row level security;
alter table public.lead_anotacoes enable row level security;

create policy lead_telefones_select on public.lead_telefones for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and ((select public.sou_admin()) or lead_id in (select c.lead_id from public.conversas c))
  );
create policy lead_anotacoes_select on public.lead_anotacoes for select to authenticated
  using (
    conta_id = (select public.minha_conta())
    and ((select public.sou_admin()) or lead_id in (select c.lead_id from public.conversas c))
  );

-- ---------------------------------------------------------------------------
-- Realtime. Mesma limitação das outras tabelas: DELETE chega só com a chave primária (id), sem RLS.
-- ---------------------------------------------------------------------------
alter publication supabase_realtime add table public.lead_telefones, public.lead_anotacoes;

commit;
