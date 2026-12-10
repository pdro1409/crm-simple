-- IA no atendimento: "Melhorar texto", copiloto de respostas e transcrição dos áudios recebidos.
--
--   * mensagens.transcricao / transcricao_status: texto do áudio recebido, transcrito pela API em segundo plano
--     (Groq Whisper). Status null = não se aplica ou IA não configurada; 'pendente' enquanto transcreve; 'pronta';
--     'erro' (falha do provedor); 'limite' (cota diária de transcrição da empresa ou da conversa estourada). Leitura pela policy de
--     mensagens que já existe (o front faz select *); escrita só pela API (service role).
--   * ia_usos: um registro por uso de IA (melhorar, copiloto, transcricao). É o contador dos limites, em duas cotas
--     separadas (dia de America/Sao_Paulo, como o horário comercial):
--       - atendentes (melhorar + copiloto): por dia por empresa e por minuto por usuário;
--       - transcrição: por dia por empresa e por dia por conversa. Não gasta a cota dos atendentes.
--     O front não lê a tabela (o status da IA vem da API): RLS ligada, sem policy e sem grant para anon/authenticated.
--   * consumir_uso_ia (melhorar, copiloto) e consumir_uso_transcricao: conferem os limites e registram o uso numa
--     transação só, com advisory lock por conta (chamadas simultâneas não passam do limite). Os limites vêm da API.
--
-- Travas: conversas em share row exclusive (FK nova de ia_usos); mensagens em access exclusive, porque `add column` pede essa trava de qualquer jeito (colunas nulas sem
-- default: só catálogo, dura pouco). A check de tamanho entra `not valid` (as linhas atuais são todas nulas; vale
-- para as novas sem varrer a tabela). lock_timeout curto para não enfileirar leituras atrás da migration.
begin;
set local lock_timeout = '5s';
lock table public.conversas in share row exclusive mode;
lock table public.mensagens in access exclusive mode;

create type public.transcricao_status as enum ('pendente', 'pronta', 'erro', 'limite');
create type public.ia_uso_tipo as enum ('melhorar', 'copiloto', 'transcricao');

alter table public.mensagens
  add column transcricao text,
  add column transcricao_status public.transcricao_status;
alter table public.mensagens
  add constraint mensagens_transcricao_tamanho check (char_length(transcricao) <= 20000) not valid;

comment on column public.mensagens.transcricao is
  'Transcrição do áudio recebido (Groq Whisper), gravada pela API em segundo plano.';
comment on column public.mensagens.transcricao_status is
  'null = sem transcrição; pendente; pronta; erro (falha); limite (cota diária de transcrição da empresa ou da conversa).';

-- ---------------------------------------------------------------------------
-- Uso de IA (contador dos limites)
-- ---------------------------------------------------------------------------
create table public.ia_usos (
  id bigint generated always as identity primary key,
  conta_id uuid not null references public.contas (id) on delete cascade,
  -- null na transcrição
  usuario_id uuid references auth.users (id) on delete set null,
  -- só na transcrição (cota por conversa); conversa apagada leva o registro junto
  conversa_id uuid,
  tipo public.ia_uso_tipo not null,
  criado_em timestamptz not null default now(),
  foreign key (conversa_id, conta_id) references public.conversas (id, conta_id) on delete cascade,
  check ((tipo = 'transcricao') = (conversa_id is not null and usuario_id is null))
);
create index ia_usos_conta_idx on public.ia_usos (conta_id, tipo, criado_em);
create index ia_usos_usuario_idx on public.ia_usos (usuario_id, criado_em) where usuario_id is not null;
create index ia_usos_conversa_idx on public.ia_usos (conversa_id, criado_em) where conversa_id is not null;

comment on table public.ia_usos is
  'Um registro por uso de IA (melhorar, copiloto, transcricao). Contador dos limites diário (empresa) e por minuto (usuário). Só a API escreve.';

revoke all on public.ia_usos from public, anon, authenticated;
grant all on public.ia_usos to service_role;
alter table public.ia_usos enable row level security;

-- Limite nulo ou menor que 1: erro limite_invalido (22023), nas duas funções.
-- Cota dos atendentes (melhorar, copiloto). Devolve 'ok', 'limite_diario' ou 'limite_minuto' (nada é gravado nos
-- dois últimos). A transcrição tem função própria (consumir_uso_transcricao) e não entra nesta conta. Apaga, da mesma
-- conta, registros com mais de 40 dias (não servem para limite nenhum).
create or replace function public.consumir_uso_ia(
  p_conta_id uuid,
  p_usuario_id uuid,
  p_tipo public.ia_uso_tipo,
  p_limite_dia integer,
  p_limite_minuto integer
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inicio_dia timestamptz;
  v_total integer;
begin
  if p_limite_dia is null or p_limite_dia < 1 or p_limite_minuto is null or p_limite_minuto < 1 then
    raise exception 'limite_invalido' using errcode = '22023';
  end if;
  if p_tipo not in ('melhorar', 'copiloto') or p_usuario_id is null then
    raise exception 'uso_ia_invalido' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ia_usos:' || p_conta_id::text, 0));

  v_inicio_dia := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  select count(*) into v_total
    from public.ia_usos
   where conta_id = p_conta_id and tipo in ('melhorar', 'copiloto') and criado_em >= v_inicio_dia;
  if v_total >= p_limite_dia then
    return 'limite_diario';
  end if;

  select count(*) into v_total
    from public.ia_usos
   where usuario_id = p_usuario_id
     and conta_id = p_conta_id
     and criado_em > now() - interval '1 minute';
  if v_total >= p_limite_minuto then
    return 'limite_minuto';
  end if;

  insert into public.ia_usos (conta_id, usuario_id, tipo) values (p_conta_id, p_usuario_id, p_tipo);
  delete from public.ia_usos where conta_id = p_conta_id and criado_em < now() - interval '40 days';
  return 'ok';
end;
$$;

revoke all on function public.consumir_uso_ia(uuid, uuid, public.ia_uso_tipo, integer, integer) from public, anon, authenticated;
grant execute on function public.consumir_uso_ia(uuid, uuid, public.ia_uso_tipo, integer, integer) to service_role;

-- Cota da transcrição: por dia por empresa e por dia por conversa. Devolve 'ok', 'limite_diario' ou
-- 'limite_conversa' (nada é gravado nos dois últimos). A conversa precisa ser da conta (a FK composta garante).
create or replace function public.consumir_uso_transcricao(
  p_conta_id uuid,
  p_conversa_id uuid,
  p_limite_dia integer,
  p_limite_conversa integer
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inicio_dia timestamptz;
  v_total integer;
begin
  if p_limite_dia is null or p_limite_dia < 1 or p_limite_conversa is null or p_limite_conversa < 1 then
    raise exception 'limite_invalido' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ia_usos:' || p_conta_id::text, 0));

  v_inicio_dia := date_trunc('day', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  select count(*) into v_total
    from public.ia_usos
   where conta_id = p_conta_id and tipo = 'transcricao' and criado_em >= v_inicio_dia;
  if v_total >= p_limite_dia then
    return 'limite_diario';
  end if;

  select count(*) into v_total
    from public.ia_usos
   where conversa_id = p_conversa_id and conta_id = p_conta_id and criado_em >= v_inicio_dia;
  if v_total >= p_limite_conversa then
    return 'limite_conversa';
  end if;

  insert into public.ia_usos (conta_id, conversa_id, tipo) values (p_conta_id, p_conversa_id, 'transcricao');
  delete from public.ia_usos where conta_id = p_conta_id and criado_em < now() - interval '40 days';
  return 'ok';
end;
$$;

revoke all on function public.consumir_uso_transcricao(uuid, uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.consumir_uso_transcricao(uuid, uuid, integer, integer) to service_role;

commit;
