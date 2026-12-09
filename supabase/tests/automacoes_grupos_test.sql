begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(56);

-- Conta A: admin (a1), atendente (a2, cargo Atendente: sem automacoes.ver) e supervisor (a3, cargo Supervisor:
-- automacoes.ver sem automacoes.editar). Conta B: admin (b1).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin.a@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'at.a@example.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'sup.a@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'admin.b@example.test');
select public.criar_conta('00000000-0000-0000-0000-0000000000a1', 'admin.a@example.test', 'Conta A', 'Admin A') as conta_a \gset
select public.criar_conta('00000000-0000-0000-0000-0000000000b1', 'admin.b@example.test', 'Conta B', 'Admin B') as conta_b \gset
insert into public.membros (conta_id, usuario_id, cargo_id, nome, email) values
  (:'conta_a', '00000000-0000-0000-0000-0000000000a2',
   (select id from public.cargos where conta_id = :'conta_a' and nome = 'Atendente'), 'At A', 'at.a@example.test'),
  (:'conta_a', '00000000-0000-0000-0000-0000000000a3',
   (select id from public.cargos where conta_id = :'conta_a' and nome = 'Supervisor'), 'Sup A', 'sup.a@example.test');

\set a1 '00000000-0000-0000-0000-0000000000a1'
\set b1 '00000000-0000-0000-0000-0000000000b1'
\set g1 '00000000-0000-0000-0000-00000000e001'
\set g2 '00000000-0000-0000-0000-00000000e002'
\set gb '00000000-0000-0000-0000-00000000e0b1'
\set f1 '00000000-0000-0000-0000-00000000a001'
\set f2 '00000000-0000-0000-0000-00000000a002'
\set grafo '{"nos":[{"id":"g","tipo":"gatilho","config":{"tipo":"manual"}}],"arestas":[]}'

-- ---------------------------------------------------------------------------
-- Estrutura
-- ---------------------------------------------------------------------------
select has_table('public', 'automacao_grupos', 'tabela automacao_grupos existe');
select has_column('public', 'automacoes', 'grupo_id', 'automacoes.grupo_id existe');
select has_column('public', 'automacao_rascunhos', 'atualizado_por', 'automacao_rascunhos.atualizado_por existe');
select has_index('public', 'automacoes', 'automacoes_grupo_idx', 'índice de automacoes.grupo_id');

-- ---------------------------------------------------------------------------
-- Nome do grupo
-- ---------------------------------------------------------------------------
insert into public.automacao_grupos (id, conta_id, nome) values
  (:'g1', :'conta_a', 'Vendas'),
  (:'g2', :'conta_a', 'Pós-venda'),
  (:'gb', :'conta_b', 'Vendas');
select pass('o mesmo nome em outra conta é aceito');
select throws_ok($$insert into public.automacao_grupos (conta_id, nome) values ('$$ || :'conta_a' || $$', '  vENDAS ')$$,
  '23505', null, 'nome único por conta sem diferenciar maiúsculas nem espaços nas pontas');
select throws_ok($$insert into public.automacao_grupos (conta_id, nome) values ('$$ || :'conta_a' || $$', '   ')$$,
  '23514', null, 'nome vazio é recusado');
select throws_ok($$insert into public.automacao_grupos (conta_id, nome) values ('$$ || :'conta_a' || $$', repeat('x', 61))$$,
  '23514', null, 'nome com mais de 60 caracteres é recusado');
select lives_ok($$insert into public.automacao_grupos (conta_id, nome) values ('$$ || :'conta_a' || $$', repeat('y', 60))$$,
  'nome com 60 caracteres é aceito');

-- ---------------------------------------------------------------------------
-- Fluxos nos grupos
-- ---------------------------------------------------------------------------
insert into public.automacoes (id, conta_id, nome, grupo_id) values
  (:'f1', :'conta_a', 'Fluxo 1', :'g1'),
  (:'f2', :'conta_a', 'Fluxo 2', null);
insert into public.automacao_rascunhos (automacao_id, conta_id, grafo, gatilho_tipo) values
  (:'f1', :'conta_a', :'grafo'::jsonb, 'manual'),
  (:'f2', :'conta_a', :'grafo'::jsonb, 'manual');
select is((select grupo_id from public.automacoes where id = :'f1'), :'g1'::uuid, 'fluxo no grupo');
select throws_ok($$update public.automacoes set grupo_id = '$$ || :'gb' || $$' where id = '$$ || :'f2' || $$'$$,
  '23503', null, 'grupo de outra conta é recusado (FK composta)');
select throws_ok($$update public.automacoes set grupo_id = gen_random_uuid() where id = '$$ || :'f2' || $$'$$,
  '23503', null, 'grupo inexistente é recusado');

delete from public.automacao_grupos where id = :'g1';
select is((select grupo_id from public.automacoes where id = :'f1'), null, 'apagar o grupo deixa o fluxo sem grupo');
select is((select conta_id from public.automacoes where id = :'f1'), :'conta_a'::uuid, 'o fluxo continua na conta (set null só de grupo_id)');
select is((select count(*)::int from public.automacoes where id = :'f1' and excluido_em is null), 1, 'o fluxo não é apagado');
update public.automacoes set grupo_id = :'g2' where id = :'f1';

-- ---------------------------------------------------------------------------
-- salvar_rascunho_automacao: conflito, forçar, sem base, conteúdo igual
-- ---------------------------------------------------------------------------
select atualizado_em as base0 from public.automacao_rascunhos where automacao_id = :'f1' \gset

select is((public.salvar_rascunho_automacao(:'conta_a', :'f1', :'a1', p_reentrada => 'uma_vez',
  p_base_atualizado_em => :'base0') ->> 'conflito')::boolean, false, 'salva com a base certa');
select is((select reentrada::text from public.automacao_rascunhos where automacao_id = :'f1'), 'uma_vez', 'reentrada gravada');
select is((select atualizado_por from public.automacao_rascunhos where automacao_id = :'f1'), :'a1'::uuid, 'atualizado_por gravado');
select ok((select atualizado_em > :'base0'::timestamptz from public.automacao_rascunhos where automacao_id = :'f1'),
  'atualizado_em avança');
select atualizado_em as base1 from public.automacao_rascunhos where automacao_id = :'f1' \gset

select is(public.salvar_rascunho_automacao(:'conta_a', :'f1', :'b1', p_reentrada => 'reiniciar',
  p_base_atualizado_em => :'base0') -> 'conflito', 'true'::jsonb, 'base antiga → conflito');
select is(public.salvar_rascunho_automacao(:'conta_a', :'f1', :'b1', p_reentrada => 'reiniciar',
  p_base_atualizado_em => :'base0') #>> '{rascunho,atualizado_em}' ,
  (select to_jsonb(atualizado_em) #>> '{}' from public.automacao_rascunhos where automacao_id = :'f1'),
  'o conflito devolve o atualizado_em atual');
select is((select reentrada::text from public.automacao_rascunhos where automacao_id = :'f1'), 'uma_vez',
  'conflito não grava nada');

select is((public.salvar_rascunho_automacao(:'conta_a', :'f1', :'a1', p_reentrada => 'reiniciar',
  p_base_atualizado_em => :'base0', p_forcar => true) ->> 'conflito')::boolean, false, 'forçar grava mesmo com base antiga');
select is((select reentrada::text from public.automacao_rascunhos where automacao_id = :'f1'), 'reiniciar', 'forçado gravou');

select is((public.salvar_rascunho_automacao(:'conta_a', :'f1', :'a1', p_reentrada => 'apos_terminar') ->> 'conflito')::boolean,
  false, 'sem base salva como antes');
select atualizado_em as base2 from public.automacao_rascunhos where automacao_id = :'f1' \gset
select is((public.salvar_rascunho_automacao(:'conta_a', :'f1', :'a1', p_reentrada => 'apos_terminar', p_grafo => :'grafo'::jsonb,
  p_base_atualizado_em => :'base2') ->> 'conflito')::boolean, false, 'conteúdo igual com a base certa: ok');
select is((select atualizado_em from public.automacao_rascunhos where automacao_id = :'f1'), :'base2'::timestamptz,
  'conteúdo igual não muda atualizado_em');
select throws_ok($$select public.salvar_rascunho_automacao('$$ || :'conta_b' || $$', '$$ || :'f1' || $$', null)$$,
  'P0002', 'automacao_inexistente', 'fluxo de outra conta → automacao_inexistente');

-- ---------------------------------------------------------------------------
-- Publicar: base, atualizado_por e "alterações não publicadas"
-- ---------------------------------------------------------------------------
select throws_ok($$select public.publicar_automacao('$$ || :'conta_a' || $$', '$$ || :'f1' || $$', '$$ || :'grafo' ||
  $$'::jsonb, 'manual', '{}', 'apos_terminar', '{}', null, '$$ || :'base0' || $$')$$,
  '55000', 'rascunho_alterado', 'publicar com base antiga → rascunho_alterado');
select is((select count(*)::int from public.automacao_versoes where automacao_id = :'f1'), 0, 'nada publicado');
select lives_ok($$select public.publicar_automacao('$$ || :'conta_a' || $$', '$$ || :'f1' || $$', '$$ || :'grafo' ||
  $$'::jsonb, 'manual', '{}', 'apos_terminar', '{}', '$$ || :'b1' || $$', '$$ || :'base2' || $$')$$,
  'publicar com a base certa');
select is((select atualizado_por from public.automacao_rascunhos where automacao_id = :'f1'), :'b1'::uuid,
  'publicar grava atualizado_por');
select ok((select r.atualizado_em = v.publicado_em
             from public.automacoes a
             join public.automacao_rascunhos r on r.automacao_id = a.id
             join public.automacao_versoes v on v.id = a.versao_publicada_id
            where a.id = :'f1'), 'logo depois de publicar: rascunho.atualizado_em = versão.publicado_em (sem alterações)');
select public.salvar_rascunho_automacao(:'conta_a', :'f1', :'a1', p_reentrada => 'uma_vez');
select ok((select r.atualizado_em > v.publicado_em
             from public.automacoes a
             join public.automacao_rascunhos r on r.automacao_id = a.id
             join public.automacao_versoes v on v.id = a.versao_publicada_id
            where a.id = :'f1'), 'depois de salvar: rascunho.atualizado_em > versão.publicado_em (alterações não publicadas)');

-- ---------------------------------------------------------------------------
-- Concorrência entre salvar e publicar (duas conexões extras por dblink, com commit).
-- A sessão do teste só observa; o cenário é gravado e apagado pelas conexões extras.
-- ---------------------------------------------------------------------------
\set u_c '00000000-0000-0000-0000-0000000009a1'
\set a_c '00000000-0000-0000-0000-0000000009f1'
\set grafo_c1 '{"nos":[{"id":"g","tipo":"gatilho","config":{"tipo":"manual"}}],"arestas":[]}'
\set grafo_c2 '{"nos":[{"id":"g","tipo":"gatilho","config":{"tipo":"manual"}},{"id":"n","tipo":"esperar_horario_comercial","config":{}}],"arestas":[]}'
\set grafo_c3 '{"nos":[{"id":"g","tipo":"gatilho","config":{"tipo":"manual"}},{"id":"t","tipo":"esperar_tempo","config":{}}],"arestas":[]}'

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

-- Cenário: uma conta e um fluxo já publicado (o publicar cria o rascunho).
select extensions.dblink_exec('b', format($q$
  delete from public.contas where id in (select conta_id from public.membros where usuario_id = %1$L);
  delete from auth.users where id = %1$L;
  do $d$
  declare v_conta uuid;
  begin
    insert into auth.users (id, email) values (%1$L, 'concorrencia.rascunho@example.test');
    v_conta := public.criar_conta(%1$L, 'concorrencia.rascunho@example.test', 'Conta Concorrência', 'Admin');
    insert into public.automacoes (id, conta_id, nome) values (%2$L, v_conta, 'Concorrência');
    perform public.publicar_automacao(v_conta, %2$L, %3$L, 'manual', '{}', 'apos_terminar', '{}', %1$L);
  end
  $d$;
$q$, :'u_c', :'a_c', :'grafo_c1'));
select conta_id as conta_c from public.automacoes where id = :'a_c' \gset

-- A. Publicar (B) segura o fluxo e o rascunho; salvar (C) espera e, ao gravar, fica depois do publicado_em.
select extensions.dblink_exec('b', 'begin');
select extensions.dblink_exec('b', format($q$do $d$ begin
  perform public.publicar_automacao(%1$L, %2$L, %3$L, 'manual', '{}', 'apos_terminar', '{}', %4$L,
    (select atualizado_em from public.automacao_rascunhos where automacao_id = %2$L));
end $d$$q$, :'conta_c', :'a_c', :'grafo_c1', :'u_c'));
select extensions.dblink_send_query('c', format(
  $q$select (public.salvar_rascunho_automacao(%1$L, %2$L, %3$L, %4$L::jsonb) ->> 'conflito')$q$,
  :'conta_c', :'a_c', :'u_c', :'grafo_c2'));
select ok(pg_temp.esperando_trava(:pid_c), 'salvar fica esperando o publicar em andamento');
select extensions.dblink_exec('b', 'commit');
select is((select v from extensions.dblink_get_result('c') as t(v text)), 'false', 'salvar termina sem conflito depois do publicar');
select is((select count(*)::int from extensions.dblink_get_result('c') as t(v text)), 0, 'sem mais resultados em C');
select ok(
  (select r.atualizado_em > v.publicado_em
     from public.automacao_rascunhos r
     join public.automacoes a on a.id = r.automacao_id
     join public.automacao_versoes v on v.id = a.versao_publicada_id
    where r.automacao_id = :'a_c'),
  'o rascunho salvo depois de esperar fica depois do publicado_em (alterações não publicadas)');

-- B. Salvar (B) segura o rascunho; publicar (C) com a base de antes espera e então recusa.
select atualizado_em as base_c from public.automacao_rascunhos where automacao_id = :'a_c' \gset
select extensions.dblink_exec('b', 'begin');
select extensions.dblink_exec('b', format($q$do $d$ begin
  perform public.salvar_rascunho_automacao(%1$L, %2$L, %3$L, %4$L::jsonb);
end $d$$q$, :'conta_c', :'a_c', :'u_c', :'grafo_c3'));
select extensions.dblink_send_query('c', format(
  $q$select public.publicar_automacao(%1$L, %2$L, %3$L, 'manual', '{}', 'apos_terminar', '{}', %4$L, %5$L)::text$q$,
  :'conta_c', :'a_c', :'grafo_c2', :'u_c', :'base_c'));
select ok(pg_temp.esperando_trava(:pid_c), 'publicar fica esperando o salvar em andamento');
select extensions.dblink_exec('b', 'commit');
select throws_ok($$select * from extensions.dblink_get_result('c') as t(v text)$$, '55000', 'rascunho_alterado',
  'publicar com a base de antes do salvar recusa com rascunho_alterado');
select count(*) from extensions.dblink_get_result('c', false) as t(v text);
select is((select grafo from public.automacao_rascunhos where automacao_id = :'a_c'), :'grafo_c3'::jsonb,
  'o rascunho salvo não foi sobrescrito pelo publicar recusado');

-- Limpeza do que as conexões extras gravaram.
select extensions.dblink_exec('b', format($q$
  delete from public.contas where id in (select conta_id from public.membros where usuario_id = %1$L);
  delete from auth.users where id = %1$L;
$q$, :'u_c'));
select extensions.dblink_disconnect('b');
select extensions.dblink_disconnect('c');

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select is((select count(*)::int from public.automacao_grupos), 2, 'admin A vê os grupos da conta A');
select is((select grupo_id from public.automacoes where id = :'f1'), :'g2'::uuid, 'admin lê automacoes.grupo_id');
select is((select atualizado_por from public.automacao_rascunhos where automacao_id = :'f1'), :'a1'::uuid,
  'admin lê automacao_rascunhos.atualizado_por');
select throws_ok($$insert into public.automacao_grupos (conta_id, nome) values (public.minha_conta(), 'x')$$, '42501', null,
  'admin não cria grupo pelo front');
select throws_ok($$update public.automacao_grupos set nome = 'x'$$, '42501', null, 'admin não renomeia grupo pelo front');
select throws_ok($$delete from public.automacao_grupos$$, '42501', null, 'admin não apaga grupo pelo front');
select throws_ok($$select public.salvar_rascunho_automacao(public.minha_conta(), gen_random_uuid(), null)$$, '42501', null,
  'authenticated não salva rascunho pela função');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select is((select count(*)::int from public.automacao_grupos), 2, 'atendente vê os grupos da conta');
select is((select count(*)::int from public.automacao_rascunhos), 0, 'atendente (sem automacoes.ver) não vê rascunhos');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
select is((select count(*)::int from public.automacao_grupos), 2, 'supervisor vê os grupos da conta');
select is((select atualizado_por from public.automacao_rascunhos where automacao_id = :'f1'), :'a1'::uuid,
  'supervisor (automacoes.ver) lê automacao_rascunhos.atualizado_por');
select throws_ok($$insert into public.automacao_grupos (conta_id, nome) values (public.minha_conta(), 'x')$$, '42501', null,
  'supervisor não cria grupo pelo front');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select is((select count(*)::int from public.automacao_grupos), 1, 'admin B vê só os grupos da conta B');
select is((select nome from public.automacao_grupos), 'Vendas', 'é o grupo da conta B');

reset role;
set local role anon;
select throws_ok('select count(*) from public.automacao_grupos', '42501', null, 'anon não lê grupos');

select * from finish();
rollback;
