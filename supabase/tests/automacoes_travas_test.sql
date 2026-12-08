-- Travas e falhas passageiras do motor de automações.
--  1. Concorrência real (duas conexões extras por dblink, com commit): pausar/ativar contra o consumidor não
--     fecham ciclo de travas. Os dados dessa parte são gravados e apagados pelas próprias conexões extras.
--  2. Falha passageira (deadlock, serialização, lock_timeout) num evento: o evento volta na próxima volta.
begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(22);

-- ---------------------------------------------------------------------------
-- 1. Concorrência (dblink). A sessão do teste não toca nesses dados: só observa.
-- ---------------------------------------------------------------------------
\set u_t '00000000-0000-0000-0000-0000000007a1'
\set c_t '00000000-0000-0000-0000-0000000007c1'
\set a_t '00000000-0000-0000-0000-0000000007f1'
\set e_t1 '00000000-0000-0000-0000-0000000007e1'
\set e_t2 '00000000-0000-0000-0000-0000000007e2'

-- Conexão por TCP com senha (dblink exige senha para quem não é superusuário). O pg_prove do Supabase CLI
-- conecta por TCP, então inet_server_addr() é o endereço do próprio banco.
select format('dbname=%s user=postgres password=postgres host=%s port=%s',
  current_database(), coalesce(host(inet_server_addr()), '127.0.0.1'), coalesce(inet_server_port(), 5432)) as conn \gset
select extensions.dblink_connect('b', :'conn');
select extensions.dblink_connect('c', :'conn');
select pid as pid_c from extensions.dblink('c', 'select pg_backend_pid()') as t(pid integer) \gset

create function pg_temp.esperando_trava(p_pid integer) returns boolean
language plpgsql as $f$
begin
  for i in 1..100 loop
    perform pg_stat_clear_snapshot();
    if exists (select 1 from pg_stat_activity where pid = p_pid and wait_event_type = 'Lock') then
      return true;
    end if;
    perform pg_sleep(0.05);
  end loop;
  return false;
end;
$f$;

-- Limpeza de uma rodada anterior que tenha caído no meio, e o cenário (gravado de verdade).
-- Lead 2 tem telefone "maior" e a execução dele é gravada antes (fica antes no heap), para a ordem física
-- do update em massa ser a oposta da ordem do consumidor.
select extensions.dblink_exec('b', format($q$
  delete from public.contas where id in (select conta_id from public.membros where usuario_id = %1$L);
  delete from auth.users where id = %1$L;
  do $d$
  declare v_conta uuid; v_funil uuid; v_l1 uuid; v_l2 uuid; v_versao uuid;
  begin
    insert into auth.users (id, email) values (%1$L, 'travas.automacoes@example.test');
    v_conta := public.criar_conta(%1$L, 'travas.automacoes@example.test', 'Conta Travas', 'Admin Travas');
    select id into v_funil from public.funis where conta_id = v_conta;
    insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id)
      values (%2$L, v_conta, 'Travas', 'https://evo.example.test', 'travas', v_funil);
    select lead_id into v_l1 from public.registrar_mensagem_recebida(%2$L, '5511955550001', 'L1', 'T1', false, 'texto', 'oi');
    select lead_id into v_l2 from public.registrar_mensagem_recebida(%2$L, '5511955550002', 'L2', 'T2', false, 'texto', 'oi');
    insert into public.automacoes (id, conta_id, nome) values (%3$L, v_conta, 'Travas');
    v_versao := public.publicar_automacao(v_conta, %3$L,
      '{"nos":[{"id":"g","tipo":"gatilho","config":{}},{"id":"n1","tipo":"esperar_tempo","config":{}}],"arestas":[{"id":"e1","origem":"g","saida":"padrao","destino":"n1"}]}',
      'manual', '{}', 'apos_terminar', '{}', %1$L);
    insert into public.automacao_execucoes (id, conta_id, automacao_id, versao_id, lead_id, status, no_atual, proximo_em)
      values (%5$L, v_conta, %3$L, v_versao, v_l2, 'ativa', 'n1', now() + interval '1 hour');
    insert into public.automacao_execucoes (id, conta_id, automacao_id, versao_id, lead_id, status, no_atual, proximo_em)
      values (%4$L, v_conta, %3$L, v_versao, v_l1, 'ativa', 'n1', now() + interval '1 hour');
    -- Os eventos do cenário não são deste teste: ficam fora da fila.
    update public.automacao_eventos set processado_em = now() where conta_id = v_conta;
  end
  $d$;
$q$, :'u_t', :'c_t', :'a_t', :'e_t1', :'e_t2'));

-- 1a. Consumidor (B) com a execução do lead 1 travada; pausar (C) trava o fluxo e espera essa execução.
--     B então pede key share no fluxo (releitura do status e FK da execução que ele grava). Com pausar usando
--     "for update" no fluxo, isso fecharia um ciclo (deadlock); com "for no key update", B segue.
select extensions.dblink_exec('b', 'begin');
select extensions.dblink_exec('b', $$set local lock_timeout = '3s'$$);
select extensions.dblink_exec('b', format($q$do $d$ begin
  perform 1 from public.automacao_execucoes where id = %L for no key update; end $d$$q$, :'e_t1'));
select extensions.dblink_send_query('c', format(
  'select (public.pausar_automacao((select conta_id from public.automacoes where id = %1$L), %1$L)).status::text', :'a_t'));
select ok(pg_temp.esperando_trava(:pid_c), 'pausar fica esperando a execução travada pelo consumidor');
select lives_ok(format($q$select extensions.dblink_exec('b', %L)$q$,
    format($q$do $d$ begin perform 1 from public.automacoes where id = %L for key share; end $d$$q$, :'a_t')),
  'consumidor relê o fluxo (key share) com pausar segurando o fluxo: sem deadlock');
select extensions.dblink_exec('b', 'commit');
select is((select s from extensions.dblink_get_result('c') as t(s text)), 'pausada', 'pausar termina depois que o consumidor solta');
select is((select count(*)::int from extensions.dblink_get_result('c') as t(s text)), 0, 'sem mais resultados em C');
select is((select count(*)::int from public.automacao_execucoes where automacao_id = :'a_t' and pausada), 2,
  'as duas execuções ficaram congeladas');

-- 1b. Ordem das execuções: B (consumidor) trava a do lead 1 e depois vai pegar a do lead 2 (ordem do telefone).
--     Ativar (C) trava as execuções na mesma ordem: espera a do lead 1 sem segurar a do lead 2.
select extensions.dblink_exec('b', 'begin');
select extensions.dblink_exec('b', $$set local lock_timeout = '3s'$$);
select extensions.dblink_exec('b', format($q$do $d$ begin
  perform 1 from public.automacao_execucoes where id = %L for no key update; end $d$$q$, :'e_t1'));
select extensions.dblink_send_query('c', format(
  'select (public.ativar_automacao((select conta_id from public.automacoes where id = %1$L), %1$L)).status::text', :'a_t'));
select ok(pg_temp.esperando_trava(:pid_c), 'ativar fica esperando a execução do lead 1');
select lives_ok(format($q$select extensions.dblink_exec('b', %L)$q$,
    format($q$do $d$ begin perform 1 from public.automacao_execucoes where id = %L for no key update; end $d$$q$, :'e_t2')),
  'consumidor pega a execução do lead 2 sem esperar ativar (mesma ordem de travas)');
select extensions.dblink_exec('b', 'commit');
select is((select s from extensions.dblink_get_result('c') as t(s text)), 'ativa', 'ativar termina depois que o consumidor solta');
select is((select count(*)::int from extensions.dblink_get_result('c') as t(s text)), 0, 'sem mais resultados em C');
select is((select count(*)::int from public.automacao_execucoes where automacao_id = :'a_t' and not pausada), 2,
  'as duas execuções voltaram para a fila');

-- 1c. Excluir (com o fluxo pausado) e publicar também não esperam a key share do consumidor.
select extensions.dblink_exec('c', format(
  $q$do $d$ begin perform public.pausar_automacao((select conta_id from public.automacoes where id = %1$L), %1$L); end $d$$q$, :'a_t'));
select extensions.dblink_exec('b', 'begin');
select extensions.dblink_exec('b', format($q$do $d$ begin
  perform 1 from public.automacoes where id = %L for key share; end $d$$q$, :'a_t'));
select lives_ok(format($q$select extensions.dblink_exec('c', %L)$q$, format($q$do $d$ begin
    set local lock_timeout = '2s';
    perform public.publicar_automacao((select conta_id from public.automacoes where id = %1$L), %1$L,
      '{"nos":[{"id":"g","tipo":"gatilho","config":{}}],"arestas":[]}', 'manual', '{}', 'apos_terminar', '{}', null);
  end $d$$q$, :'a_t')),
  'publicar com key share do consumidor no fluxo: não espera');
select lives_ok(format($q$select extensions.dblink_exec('c', %L)$q$, format($q$do $d$ begin
    set local lock_timeout = '2s';
    perform public.excluir_automacao((select conta_id from public.automacoes where id = %1$L), %1$L);
  end $d$$q$, :'a_t')),
  'excluir com key share do consumidor no fluxo: não espera');
select extensions.dblink_exec('b', 'commit');

-- Limpeza do que as conexões extras gravaram.
select extensions.dblink_exec('b', format($q$
  delete from public.contas where id in (select conta_id from public.membros where usuario_id = %1$L);
  delete from auth.users where id = %1$L;
$q$, :'u_t'));
select is((select count(*)::int from public.automacoes where id = :'a_t'), 0, 'cenário de concorrência apagado');
select extensions.dblink_disconnect('b');
select extensions.dblink_disconnect('c');

-- ---------------------------------------------------------------------------
-- 2. Falha passageira no consumo de um evento
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000008a1', 'falhas.automacoes@example.test');
select public.criar_conta('00000000-0000-0000-0000-0000000008a1', 'falhas.automacoes@example.test', 'Conta Falhas', 'Admin') as conta \gset
select id as funil from public.funis where conta_id = :'conta' \gset
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  ('00000000-0000-0000-0000-0000000008c1', :'conta', 'Falhas', 'https://evo.example.test', 'falhas', :'funil');
select lead_id as l1 from public.registrar_mensagem_recebida('00000000-0000-0000-0000-0000000008c1', '5511944440001', 'L1', 'F1', false, 'texto', 'oi') \gset
select lead_id as l2 from public.registrar_mensagem_recebida('00000000-0000-0000-0000-0000000008c1', '5511944440002', 'L2', 'F2', false, 'texto', 'oi') \gset
\set A '00000000-0000-0000-0000-0000000008f1'
insert into public.automacoes (id, conta_id, nome) values (:'A', :'conta', 'Manual');
select public.publicar_automacao(:'conta', :'A',
  '{"nos":[{"id":"g","tipo":"gatilho","config":{}},{"id":"n1","tipo":"esperar_tempo","config":{}}],"arestas":[{"id":"e1","origem":"g","saida":"padrao","destino":"n1"}]}',
  'manual', '{}', 'apos_terminar', '{}', null);
select public.automacoes_consumir_eventos(100);

-- Falha simulada ao criar a execução de um lead: o código vem de teste.falha_codigo.
create function pg_temp.falhar_execucao() returns trigger
language plpgsql as $f$
begin
  if new.lead_id::text = current_setting('teste.falha_lead', true) then
    raise exception 'falha simulada' using errcode = current_setting('teste.falha_codigo');
  end if;
  return new;
end;
$f$;
create trigger teste_falhar_execucao before insert on public.automacao_execucoes
  for each row execute function pg_temp.falhar_execucao();

select set_config('teste.falha_lead', :'l1', true);
select set_config('teste.falha_codigo', '40P01', true);
select public.disparar_automacao(:'conta', :'A', :'l1', null, null) as ev1 \gset
-- Evento seguinte do mesmo lead (não casa com fluxo nenhum): não pode passar na frente do ev1.
insert into public.automacao_eventos (conta_id, tipo, lead_id, dados)
  values (:'conta', 'tag_aplicada', :'l1', '{"tag_id": "00000000-0000-0000-0000-000000000000"}') returning id as ev1b \gset
select public.disparar_automacao(:'conta', :'A', :'l2', null, null) as ev2 \gset

select is(public.automacoes_consumir_eventos(100), 1, 'deadlock num evento: só o evento do outro lead conta como processado');
select is((select coalesce(processado_em::text, 'pendente') || ':' || tentativas || ':' || coalesce(erro, '-')
             from public.automacao_eventos where id = :ev1),
  'pendente:1:-', 'evento com deadlock fica pendente, com tentativas = 1 e sem erro');
select is((select coalesce(processado_em::text, 'pendente') from public.automacao_eventos where id = :ev1b), 'pendente',
  'o evento seguinte do mesmo lead espera a próxima volta');
select is((select count(*)::int from public.automacao_execucoes where automacao_id = :'A' and lead_id = :'l2'), 1,
  'o evento do outro lead cria a execução normalmente');

select public.automacoes_consumir_eventos(100);
select set_config('teste.falha_codigo', '40001', true);
select public.automacoes_consumir_eventos(100);
select set_config('teste.falha_codigo', '55P03', true);
select public.automacoes_consumir_eventos(100);
select is((select coalesce(processado_em::text, 'pendente') || ':' || tentativas from public.automacao_eventos where id = :ev1),
  'pendente:4', 'serialização (40001) e lock_timeout (55P03) também adiam o evento');
select public.automacoes_consumir_eventos(100);
select is((select (processado_em is not null) || ':' || tentativas || ':' || left(erro, 6) from public.automacao_eventos where id = :ev1),
  'true:5:55P03:', 'na 5ª falha passageira o evento fica processado com o erro');
select ok((select processado_em is not null from public.automacao_eventos where id = :ev1b),
  'o evento seguinte do mesmo lead é processado na mesma volta em que o anterior desiste');

-- Erro que não é passageiro: processado com erro na primeira vez.
select set_config('teste.falha_codigo', '22023', true);
select public.disparar_automacao(:'conta', :'A', :'l1', null, null) as ev3 \gset
select public.automacoes_consumir_eventos(100);
select is((select (processado_em is not null) || ':' || tentativas || ':' || left(erro, 6) from public.automacao_eventos where id = :ev3),
  'true:0:22023:', 'outro erro marca o evento com erro na hora, sem tentativas');

-- Sem a falha, o lead entra normalmente.
select set_config('teste.falha_lead', '', true);
select public.disparar_automacao(:'conta', :'A', :'l1', null, null) as ev4 \gset
select public.automacoes_consumir_eventos(100);
select is((select count(*)::int from public.automacao_execucoes where automacao_id = :'A' and lead_id = :'l1'), 1,
  'sem a falha, a execução do lead é criada');

select * from finish();
rollback;
