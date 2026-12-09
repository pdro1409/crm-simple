begin;
create extension if not exists pgtap with schema extensions;
create extension if not exists dblink with schema extensions;
select plan(63);

-- Conta F: admin, supervisor (automacoes.ver), atendente (sem automações) e "editor" (só automacoes.editar).
-- Conta G: outra empresa, ligada, com horário seg 08:00–17:00. Horário de F: seg–sex 08:00–18:00 (America/Sao_Paulo).
-- Instantes simulados (p_agora) em janeiro de 2027: 04/01 é segunda.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000fa1', 'admin.f@example.test'),
  ('00000000-0000-0000-0000-000000000fa2', 'supervisor.f@example.test'),
  ('00000000-0000-0000-0000-000000000fa3', 'atendente.f@example.test'),
  ('00000000-0000-0000-0000-000000000fa4', 'editor.f@example.test'),
  ('00000000-0000-0000-0000-000000000fb1', 'admin.g@example.test');

select public.criar_conta('00000000-0000-0000-0000-000000000fa1', 'admin.f@example.test', 'Conta F', 'Admin F') as conta \gset
select id as cargo_supervisor from public.cargos where conta_id = :'conta' and nome = 'Supervisor' \gset
select id as cargo_atendente from public.cargos where conta_id = :'conta' and nome = 'Atendente' \gset
select public.salvar_cargo(:'conta', null, 'Editor de automações', array['automacoes.ver', 'automacoes.editar'])
  as cargo_editor \gset
insert into public.membros (conta_id, usuario_id, cargo_id, nome, email) values
  (:'conta', '00000000-0000-0000-0000-000000000fa2', :'cargo_supervisor', 'Sup F', 'supervisor.f@example.test'),
  (:'conta', '00000000-0000-0000-0000-000000000fa3', :'cargo_atendente', 'At F', 'atendente.f@example.test'),
  (:'conta', '00000000-0000-0000-0000-000000000fa4', :'cargo_editor', 'Ed F', 'editor.f@example.test');
select id as funil from public.funis where conta_id = :'conta' \gset
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  ('00000000-0000-0000-0000-00000000cfa1', :'conta', 'Vendas', 'https://evo-f.example.test', 'vendas-f', :'funil');
\set cx '00000000-0000-0000-0000-00000000cfa1'

select public.criar_conta('00000000-0000-0000-0000-000000000fb1', 'admin.g@example.test', 'Conta G', 'Admin G') as conta_g \gset
insert into public.respostas_fora_horario (conta_id, ativo) values (:'conta_g', true);

\set noite1 '2027-01-04 22:00:00-03'
\set noite1b '2027-01-04 23:30:00-03'
\set fecha1 '2027-01-04 18:00:00-03'
\set noite2 '2027-01-05 22:00:00-03'
\set fecha2 '2027-01-05 18:00:00-03'
\set aberto '2027-01-05 10:00:00-03'

-- Lead 1: escreve na segunda às 22:00.
select conversa_id as conv1, lead_id as lead1, mensagem_id as m1 from public.registrar_mensagem_recebida(
  :'cx', '5511955550001', 'Maria Silva', 'F1', false, 'texto', 'oi', p_criado_em => :'noite1') \gset
update public.conversas set nao_lidas = 3 where id = :'conv1';
select etapa_id as etapa1 from public.leads where id = :'lead1' \gset

-- ---------------------------------------------------------------------------
-- Desligado e sem faixas
-- ---------------------------------------------------------------------------
select is(public.periodo_resposta_fora_horario(:'conta', :'conv1', :'m1', :'noite1'), null,
  'sem configuração (desligado) não responde');
select is(public.ultimo_fechamento(:'conta', :'noite1'), null, 'sem faixas não há fechamento');

insert into public.respostas_fora_horario (conta_id, ativo) values (:'conta', true);
select is(
  (select mensagem from public.respostas_fora_horario where conta_id = :'conta'),
  'Olá, {nome}! Nosso horário de atendimento já encerrou. Voltamos {proxima_abertura} e respondemos assim que possível.',
  'texto padrão sugerido');
select is(public.periodo_resposta_fora_horario(:'conta', :'conv1', :'m1', :'noite1'), null,
  'ligado e sem nenhuma faixa nunca responde (horário vazio conta como sempre aberto)');
select is(public.registrar_resposta_fora_horario(:'conta', :'conv1', :'m1', :'fecha1', 'x', :'noite1'), null,
  'registrar também não responde sem faixas');

select public.salvar_horario_comercial(:'conta', '[
  {"diaSemana":1,"inicio":"08:00","fim":"18:00"},{"diaSemana":2,"inicio":"08:00","fim":"18:00"},
  {"diaSemana":3,"inicio":"08:00","fim":"18:00"},{"diaSemana":4,"inicio":"08:00","fim":"18:00"},
  {"diaSemana":5,"inicio":"08:00","fim":"18:00"}]'::jsonb);

update public.respostas_fora_horario set ativo = false where conta_id = :'conta';
select is(public.periodo_resposta_fora_horario(:'conta', :'conv1', :'m1', :'noite1'), null, 'desligado não responde');
select is((select count(*)::int from public.contexto_resposta_fora_horario(:'conta', :'conv1', :'m1', :'noite1')), 0,
  'desligado: contexto sem linhas');
update public.respostas_fora_horario set ativo = true, mensagem = 'Olá, {nome}! Voltamos {proxima_abertura}.'
 where conta_id = :'conta';

-- ---------------------------------------------------------------------------
-- Período fechado
-- ---------------------------------------------------------------------------
select is(public.ultimo_fechamento(:'conta', :'noite1'), :'fecha1'::timestamptz, 'segunda 22:00: fechou segunda 18:00');
select is(public.ultimo_fechamento(:'conta', '2027-01-05 07:00:00-03'), :'fecha1'::timestamptz,
  'terça 07:00: o período começou segunda 18:00');
select is(public.ultimo_fechamento(:'conta', '2027-01-09 10:00:00-03'), '2027-01-08 18:00:00-03'::timestamptz,
  'sábado: o período começou sexta 18:00');
select is(public.ultimo_fechamento(:'conta', :'fecha1'), :'fecha1'::timestamptz, 'no instante do fechamento, já é o período novo');

-- ---------------------------------------------------------------------------
-- Fechado envia uma vez
-- ---------------------------------------------------------------------------
select results_eq(
  format('select periodo_inicio, proxima_abertura, mensagem, lead_nome from public.contexto_resposta_fora_horario(%L, %L, %L, %L)',
    :'conta', :'conv1', :'m1', :'noite1'),
  format('values (%L::timestamptz, %L::timestamptz, %L, %L)',
    :'fecha1', '2027-01-05 08:00:00-03', 'Olá, {nome}! Voltamos {proxima_abertura}.', 'Maria Silva'),
  'contexto: período, próxima abertura, texto e nome do lead');

-- Entre contas: a conta G (ligada, com faixas, fechada às 22:00) não responde nem grava numa conversa da conta F,
-- mesmo com uma mensagem que a conta F responderia.
select public.salvar_horario_comercial(:'conta_g', '[{"diaSemana":1,"inicio":"08:00","fim":"17:00"}]'::jsonb);
select is(public.ultimo_fechamento(:'conta_g', :'noite1'), '2027-01-04 17:00:00-03'::timestamptz,
  'ultimo_fechamento usa só as faixas da conta informada');
select is(public.periodo_resposta_fora_horario(:'conta_g', :'conv1', :'m1', :'noite1'), null,
  'outra conta: periodo_resposta_fora_horario não vê a conversa');
select is((select count(*)::int from public.contexto_resposta_fora_horario(:'conta_g', :'conv1', :'m1', :'noite1')), 0,
  'outra conta: contexto sem linhas');
select throws_ok(
  format($$select public.registrar_resposta_fora_horario(%L, %L, %L, %L, 'x', %L)$$,
    :'conta_g', :'conv1', :'m1', '2027-01-04 17:00:00-03', :'noite1'),
  'P0002', 'conversa_inexistente', 'outra conta: registrar recusa a conversa');

select public.registrar_resposta_fora_horario(:'conta', :'conv1', :'m1', :'fecha1', 'Olá, Maria! Voltamos amanhã às 8h.', :'noite1')
  as r1 \gset
select isnt(:'r1'::uuid, null, 'fechado: registra a resposta');
select results_eq(
  format('select direcao::text, origem::text, tipo::text, texto, status::text, enviado_por from public.mensagens where id = %L', :'r1'),
  $$values ('saida', 'fora_horario', 'texto', 'Olá, Maria! Voltamos amanhã às 8h.', 'pendente', null::uuid)$$,
  'mensagem enviada, origem fora_horario, pendente, sem atendente');
select results_eq(
  format('select nao_lidas, responsavel_id from public.conversas where id = %L', :'conv1'),
  $$values (3, null::uuid)$$,
  'não zera as não lidas nem define responsável');
select is((select previa from public.conversa_previas where conversa_id = :'conv1'), 'Olá, Maria! Voltamos amanhã às 8h.',
  'a prévia passa a ser a resposta (regra da automação)');
select is((select etapa_id from public.leads where id = :'lead1'), :'etapa1'::uuid, 'não move o lead');
select is(
  (select count(*)::int from public.automacao_eventos where (dados ->> 'mensagem_id') = :'r1'), 0,
  'não gera evento de automação');
select results_eq(
  format('select periodo_inicio, mensagem_recebida_id, mensagem_id from public.respostas_fora_horario_envios where conversa_id = %L',
    :'conv1'),
  format('values (%L::timestamptz, %L::uuid, %L::uuid)', :'fecha1', :'m1', :'r1'),
  'controle gravado com o período, a mensagem do lead e a resposta');

-- Segunda mensagem no mesmo período: não envia.
select mensagem_id as m1b from public.registrar_mensagem_recebida(
  :'cx', '5511955550001', 'Maria Silva', 'F1B', false, 'texto', 'alguém?', p_criado_em => :'noite1b') \gset
select is((select count(*)::int from public.contexto_resposta_fora_horario(:'conta', :'conv1', :'m1b', :'noite1b')), 0,
  'segunda mensagem no mesmo período: contexto sem linhas');
select is(public.registrar_resposta_fora_horario(:'conta', :'conv1', :'m1b', :'fecha1', 'de novo', :'noite1b'), null,
  'segunda mensagem no mesmo período não envia');
select is((select count(*)::int from public.mensagens where conversa_id = :'conv1' and origem = 'fora_horario'), 1,
  'uma resposta só no período');

-- A própria resposta não conta como "atendente respondeu": o período seguinte envia.
select mensagem_id as m2 from public.registrar_mensagem_recebida(
  :'cx', '5511955550001', 'Maria Silva', 'F2', false, 'texto', 'e hoje?', p_criado_em => :'noite2') \gset
select is(public.periodo_resposta_fora_horario(:'conta', :'conv1', :'m2', :'noite2'), :'fecha2'::timestamptz,
  'noite seguinte: período novo');
select isnt(public.registrar_resposta_fora_horario(:'conta', :'conv1', :'m2', :'fecha2', 'Olá de novo', :'noite2'), null,
  'período seguinte envia');
select is((select count(*)::int from public.mensagens where conversa_id = :'conv1' and origem = 'fora_horario'), 2,
  'duas respostas, uma por noite');

-- Período desatualizado (a pré-checagem viu outro período): não grava.
select mensagem_id as m3 from public.registrar_mensagem_recebida(
  :'cx', '5511955550001', 'Maria Silva', 'F3', false, 'texto', 'sábado', p_criado_em => '2027-01-09 10:00:00-03') \gset
select is(public.registrar_resposta_fora_horario(:'conta', :'conv1', :'m3', :'fecha2', 'x', '2027-01-09 10:00:00-03'), null,
  'período informado diferente do atual não grava');

-- Mensagem antiga (de antes do fechamento, chegando atrasada) não responde.
select mensagem_id as m_velha from public.registrar_mensagem_recebida(
  :'cx', '5511955550001', 'Maria Silva', 'F0', false, 'texto', 'antiga', p_criado_em => '2027-01-04 17:00:00-03') \gset
select is(public.periodo_resposta_fora_horario(:'conta', :'conv1', :'m_velha', '2027-01-06 22:00:00-03'), null,
  'mensagem recebida antes do fechamento atual não responde');

-- ---------------------------------------------------------------------------
-- Aberto não envia
-- ---------------------------------------------------------------------------
select conversa_id as conv_ab, mensagem_id as m_ab from public.registrar_mensagem_recebida(
  :'cx', '5511955550002', 'João', 'A1', false, 'texto', 'oi', p_criado_em => :'aberto') \gset
select is(public.periodo_resposta_fora_horario(:'conta', :'conv_ab', :'m_ab', :'aberto'), null, 'aberto não responde');
select is(public.registrar_resposta_fora_horario(:'conta', :'conv_ab', :'m_ab', :'fecha1', 'x', :'aberto'), null,
  'aberto: registrar não grava');

-- ---------------------------------------------------------------------------
-- Atendente respondeu no período: não envia
-- ---------------------------------------------------------------------------
select conversa_id as conv_at, mensagem_id as m_at from public.registrar_mensagem_recebida(
  :'cx', '5511955550003', 'Ana', 'T1', false, 'texto', 'oi', p_criado_em => '2027-01-04 19:00:00-03') \gset
select public.registrar_mensagem_enviada(:'conta', :'conv_at', '00000000-0000-0000-0000-000000000fa1', 'texto', 'Já te respondo')
  as resp_at \gset
update public.mensagens set criado_em = '2027-01-04 19:30:00-03' where id = :'resp_at';
select mensagem_id as m_at2 from public.registrar_mensagem_recebida(
  :'cx', '5511955550003', 'Ana', 'T2', false, 'texto', 'obrigada', p_criado_em => :'noite1') \gset
select is(public.periodo_resposta_fora_horario(:'conta', :'conv_at', :'m_at2', :'noite1'), null,
  'atendente (CRM) respondeu no período: não responde');
select is(public.registrar_resposta_fora_horario(:'conta', :'conv_at', :'m_at2', :'fecha1', 'x', :'noite1'), null,
  'atendente respondeu: registrar não grava');
-- Resposta do atendente antes do fechamento não conta para o período atual.
update public.mensagens set criado_em = '2027-01-04 17:30:00-03' where id = :'resp_at';
select is(public.periodo_resposta_fora_horario(:'conta', :'conv_at', :'m_at2', :'noite1'), :'fecha1'::timestamptz,
  'resposta de antes do fechamento não bloqueia');
-- Pelo celular também conta como atendente.
select mensagem_id as cel from public.registrar_mensagem_recebida(
  :'cx', '5511955550003', null, 'T-CEL', true, 'texto', 'pelo celular', p_criado_em => '2027-01-04 20:00:00-03') \gset
select is(public.periodo_resposta_fora_horario(:'conta', :'conv_at', :'m_at2', :'noite1'), null,
  'resposta pelo celular no período: não responde');
-- Mensagem de automação não conta como atendente.
update public.mensagens set criado_em = '2027-01-04 17:00:00-03' where id = :'cel';
select public.registrar_mensagem_enviada(:'conta', :'conv_at', null, 'texto', 'Mensagem automática', p_origem => 'automacao')
  as auto_at \gset
update public.mensagens set criado_em = '2027-01-04 20:00:00-03' where id = :'auto_at';
select is(public.periodo_resposta_fora_horario(:'conta', :'conv_at', :'m_at2', :'noite1'), :'fecha1'::timestamptz,
  'mensagem de automação no período não bloqueia');

-- ---------------------------------------------------------------------------
-- Uma resposta por noite, mesmo se o horário muda com a empresa fechada
-- ---------------------------------------------------------------------------
-- Quarta 22:00: responde (período desde 18:00). O admin muda o fim de quarta para 17:00: o período passa a começar
-- às 17:00, mas a resposta das 22:00 vale para a noite toda.
select conversa_id as conv_mh, mensagem_id as m_mh1 from public.registrar_mensagem_recebida(
  :'cx', '5511955550004', 'Bia', 'MH1', false, 'texto', 'oi', p_criado_em => '2027-01-06 22:00:00-03') \gset
select isnt(public.registrar_resposta_fora_horario(:'conta', :'conv_mh', :'m_mh1', '2027-01-06 18:00:00-03', 'Voltamos amanhã',
  '2027-01-06 22:00:00-03'), null, 'quarta 22:00: responde');
select public.salvar_horario_comercial(:'conta', '[
  {"diaSemana":1,"inicio":"08:00","fim":"18:00"},{"diaSemana":2,"inicio":"08:00","fim":"18:00"},
  {"diaSemana":3,"inicio":"08:00","fim":"17:00"},{"diaSemana":4,"inicio":"08:00","fim":"18:00"},
  {"diaSemana":5,"inicio":"08:00","fim":"18:00"}]'::jsonb);
select is(public.ultimo_fechamento(:'conta', '2027-01-06 23:00:00-03'), '2027-01-06 17:00:00-03'::timestamptz,
  'com o fim em 17:00, o período passa a começar às 17:00');
select mensagem_id as m_mh2 from public.registrar_mensagem_recebida(
  :'cx', '5511955550004', 'Bia', 'MH2', false, 'texto', 'ainda aí?', p_criado_em => '2027-01-06 23:00:00-03') \gset
select is(public.periodo_resposta_fora_horario(:'conta', :'conv_mh', :'m_mh2', '2027-01-06 23:00:00-03'), null,
  'mudança de horário: a pré-checagem vê a resposta da noite');
select is((select count(*)::int from public.contexto_resposta_fora_horario(:'conta', :'conv_mh', :'m_mh2',
  '2027-01-06 23:00:00-03')), 0, 'mudança de horário: contexto sem linhas');
select is(public.registrar_resposta_fora_horario(:'conta', :'conv_mh', :'m_mh2', '2027-01-06 17:00:00-03', 'de novo',
  '2027-01-06 23:00:00-03'), null, 'mudança de horário: registrar não grava a segunda resposta');
select is((select count(*)::int from public.mensagens where conversa_id = :'conv_mh' and origem = 'fora_horario'), 1,
  'mudança de horário: uma resposta só na noite');
select public.salvar_horario_comercial(:'conta', '[
  {"diaSemana":1,"inicio":"08:00","fim":"18:00"},{"diaSemana":2,"inicio":"08:00","fim":"18:00"},
  {"diaSemana":3,"inicio":"08:00","fim":"18:00"},{"diaSemana":4,"inicio":"08:00","fim":"18:00"},
  {"diaSemana":5,"inicio":"08:00","fim":"18:00"}]'::jsonb);

-- ---------------------------------------------------------------------------
-- Envio: falha, eco e status aceitam fora_horario
-- ---------------------------------------------------------------------------
select public.falhar_envio(:'conta', :'r1', 'A Evolution respondeu 500.');
select is((select status::text from public.mensagens where id = :'r1'), 'falhou', 'falhar_envio aceita fora_horario');
select is(
  (select mensagem_id from public.registrar_mensagem_recebida(
    :'cx', '5511955550001', null, 'ECO-FH', true, 'texto', 'Olá, Maria! Voltamos amanhã às 8h.')),
  :'r1'::uuid, 'eco fromMe concilia com a resposta (não vira mensagem do celular)');
select results_eq(
  format('select status::text, externo_id from public.mensagens where id = %L', :'r1'),
  $$values ('enviada', 'ECO-FH')$$, 'a resposta fica enviada com o id do WhatsApp');
select is(public.atualizar_status_mensagem(:'cx', 'ECO-FH', 'lida'), 1, 'status do webhook vale para a resposta');

-- ---------------------------------------------------------------------------
-- Concorrência: duas transações para a mesma mensagem, uma resposta (conexões extras por dblink, com commit).
-- ---------------------------------------------------------------------------
\set u_c '00000000-0000-0000-0000-000000000fc1'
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

select extensions.dblink_exec('b', format($q$
  delete from public.contas where id in (select conta_id from public.membros where usuario_id = %1$L);
  delete from auth.users where id = %1$L;
  do $d$
  declare
    v_conta uuid;
    v_funil uuid;
  begin
    insert into auth.users (id, email) values (%1$L, 'concorrencia.fora@example.test');
    v_conta := public.criar_conta(%1$L, 'concorrencia.fora@example.test', 'Conta Concorrência', 'Admin');
    select id into v_funil from public.funis where conta_id = v_conta;
    insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id)
      values ('00000000-0000-0000-0000-00000000cfc1', v_conta, 'C', 'https://evo-c.example.test', 'c', v_funil);
    perform public.salvar_horario_comercial(v_conta, '[{"diaSemana":1,"inicio":"08:00","fim":"18:00"}]'::jsonb);
    insert into public.respostas_fora_horario (conta_id, ativo) values (v_conta, true);
    perform public.registrar_mensagem_recebida('00000000-0000-0000-0000-00000000cfc1', '5511955559999', 'Concorrente',
      'C1', false, 'texto', 'oi', p_criado_em => %2$L);
  end
  $d$;
$q$, :'u_c', :'noite1'));
select c.conta_id as conta_c, c.id as conv_c, m.id as m_c
  from public.conversas c join public.mensagens m on m.conversa_id = c.id
 where c.conexao_id = '00000000-0000-0000-0000-00000000cfc1' \gset

select extensions.dblink_exec('b', 'begin');
select extensions.dblink_exec('b', format($q$do $d$ begin
  perform public.registrar_resposta_fora_horario(%1$L, %2$L, %3$L, %4$L, 'resposta B', %5$L);
end $d$$q$, :'conta_c', :'conv_c', :'m_c', :'fecha1', :'noite1'));
select extensions.dblink_send_query('c', format(
  $q$select public.registrar_resposta_fora_horario(%1$L, %2$L, %3$L, %4$L, 'resposta C', %5$L)::text$q$,
  :'conta_c', :'conv_c', :'m_c', :'fecha1', :'noite1'));
select ok(pg_temp.esperando_trava(:pid_c), 'a segunda transação espera a trava da conversa');
select extensions.dblink_exec('b', 'commit');
select is((select v from extensions.dblink_get_result('c') as t(v text)), null, 'a segunda não responde');
select count(*) from extensions.dblink_get_result('c', false) as t(v text);
select results_eq(
  format($$select texto from public.mensagens where conversa_id = %L and origem = 'fora_horario'$$, :'conv_c'),
  $$values ('resposta B')$$,
  'duas mensagens simultâneas: uma resposta só');
select is((select count(*)::int from public.respostas_fora_horario_envios where conversa_id = :'conv_c'), 1,
  'um controle só para o período');

select extensions.dblink_exec('b', format($q$
  delete from public.contas where id in (select conta_id from public.membros where usuario_id = %1$L);
  delete from auth.users where id = %1$L;
$q$, :'u_c'));
select extensions.dblink_disconnect('b');
select extensions.dblink_disconnect('c');

-- A chave primária também barra um segundo controle no mesmo período.
select throws_ok(
  format($$insert into public.respostas_fora_horario_envios (conta_id, conversa_id, periodo_inicio) values (%L, %L, %L)$$,
    :'conta', :'conv1', :'fecha1'),
  '23505', null, 'controle duplicado no mesmo período é recusado');

-- ---------------------------------------------------------------------------
-- Permissões e RLS
-- ---------------------------------------------------------------------------
select ok(not has_function_privilege('authenticated',
  'public.registrar_resposta_fora_horario(uuid, uuid, uuid, timestamptz, text, timestamptz)', 'execute'),
  'authenticated não executa registrar_resposta_fora_horario');
select ok(not has_function_privilege('anon',
  'public.contexto_resposta_fora_horario(uuid, uuid, uuid, timestamptz)', 'execute'),
  'anon não executa contexto_resposta_fora_horario');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000fa1","role":"authenticated"}', true);
select results_eq('select conta_id, ativo from public.respostas_fora_horario',
  format('values (%L::uuid, true)', :'conta'), 'admin F lê só a configuração da conta F');
select throws_ok($$update public.respostas_fora_horario set ativo = false$$, '42501', null, 'admin não grava pelo front');
select throws_ok($$select * from public.respostas_fora_horario_envios$$, '42501', null, 'o controle não é lido pelo front');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000fa2","role":"authenticated"}', true);
select is((select count(*)::int from public.respostas_fora_horario), 1, 'supervisor (automacoes.ver) lê a configuração');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000fa4","role":"authenticated"}', true);
select is((select count(*)::int from public.respostas_fora_horario), 1, 'cargo com automacoes.editar lê a configuração');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000fa3","role":"authenticated"}', true);
select is((select count(*)::int from public.respostas_fora_horario), 0, 'atendente (sem automações) não lê');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000fb1","role":"authenticated"}', true);
select results_eq('select conta_id from public.respostas_fora_horario', format('values (%L::uuid)', :'conta_g'),
  'admin G lê só a da conta G');

reset role;
set local role anon;
select throws_ok('select count(*) from public.respostas_fora_horario', '42501', null, 'anon não lê');

select * from finish();
rollback;
