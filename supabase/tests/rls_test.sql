begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

-- Conta A: admin, atendente 1 (acesso à conexão Vendas), atendente 2 (sem acesso). Conta B: admin.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin.a@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'at1.a@example.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'at2.a@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'admin.b@example.test');

select public.criar_conta('00000000-0000-0000-0000-0000000000a1', 'admin.a@example.test', 'Conta A', 'Admin A') as conta_a \gset
select public.criar_conta('00000000-0000-0000-0000-0000000000b1', 'admin.b@example.test', 'Conta B', 'Admin B') as conta_b \gset
select id as cargo_atendente from public.cargos where conta_id = :'conta_a' and nome = 'Atendente' \gset
insert into public.membros (conta_id, usuario_id, cargo_id, nome, email) values
  (:'conta_a', '00000000-0000-0000-0000-0000000000a2', :'cargo_atendente', 'At 1', 'at1.a@example.test'),
  (:'conta_a', '00000000-0000-0000-0000-0000000000a3', :'cargo_atendente', 'At 2', 'at2.a@example.test');

select id as funil_a from public.funis where conta_id = :'conta_a' \gset
select id as funil_b from public.funis where conta_id = :'conta_b' \gset
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  ('00000000-0000-0000-0000-00000000c0a1', :'conta_a', 'Vendas', 'https://evo.example.test', 'vendas', :'funil_a'),
  ('00000000-0000-0000-0000-00000000c0b1', :'conta_b', 'B', 'https://evo.example.test', 'b', :'funil_b');
insert into public.conexao_segredos (conexao_id, conta_id, token_cifrado, webhook_token_hash)
  values ('00000000-0000-0000-0000-00000000c0a1', :'conta_a', 'cifrado', 'hash');
insert into public.tags (id, conta_id, nome, cor) values ('00000000-0000-0000-0000-0000000000f1', :'conta_a', 'VIP', 'azul');
insert into public.usuario_conexoes (conta_id, usuario_id, conexao_id)
  values (:'conta_a', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-00000000c0a1');

select conversa_id as conv1, lead_id as lead1 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c0a1', '5511988880001', 'Lead 1', 'X1', false, 'texto', 'oi') \gset
select conversa_id as conv2, lead_id as lead2 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c0a1', '5511988880002', 'Lead 2', 'X2', false, 'texto', 'oi') \gset
select public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c0b1', '5511988880003', 'Lead B', 'X3', false, 'texto', 'oi');
-- conv2 atribuída ao atendente 2 (que não tem acesso à conexão)
update public.conversas set responsavel_id = '00000000-0000-0000-0000-0000000000a3' where id = :'conv2';
insert into public.lead_tags (conta_id, lead_id, tag_id) values
  (:'conta_a', :'lead1', '00000000-0000-0000-0000-0000000000f1'),
  (:'conta_a', :'lead2', '00000000-0000-0000-0000-0000000000f1');
insert into storage.objects (bucket_id, name) values
  ('midias', :'conta_a' || '/' || :'conv1' || '/a.jpg'),
  ('midias', :'conta_a' || '/' || :'conv2' || '/b.jpg'),
  ('midias', :'conta_a' || '/nao-uuid/c.jpg');

-- Admin A
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select is((select count(*)::int from public.conversas), 2, 'admin vê todas as conversas da conta');
select is((select count(*)::int from public.leads), 2, 'admin vê todos os leads da conta');
select is((select count(*)::int from public.contas), 1, 'admin vê só a própria conta');
select throws_ok('select count(*) from public.conexao_segredos', '42501', null, 'segredos inacessíveis até para admin');
select throws_ok($$insert into public.tags (conta_id, nome, cor) values (public.minha_conta(), 'x', 'azul')$$,
  '42501', null, 'front não grava');
select throws_ok($$update public.leads set nome = 'hack'$$, '42501', null, 'front não atualiza');

-- Atendente 1: vê a conversa sem responsável da conexão que acessa; não vê a do atendente 2
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select is((select count(*)::int from public.conversas), 1, 'atendente 1 vê só a conversa sem responsável');
select is((select id from public.conversas), :'conv1'::uuid, 'é a conversa 1');
select is((select count(*)::int from public.mensagens), 1, 'atendente 1 vê só mensagens da conversa visível');
select is((select count(*)::int from public.leads), 1, 'atendente 1 vê só o lead da conversa visível');
select is((select count(*)::int from public.lead_movimentos), 1, 'movimentos seguem a visibilidade do lead');
select is((select count(*)::int from public.funis), 1, 'atendente vê funis da conta');
select is((select count(*)::int from public.lead_tags), 1, 'lead_tags segue a visibilidade do lead');
select is((select count(*)::int from storage.objects where bucket_id = 'midias'), 1, 'storage: só a mídia da conversa visível');
select throws_ok($$select public.registrar_mensagem_recebida(gen_random_uuid(), '1', null, null, false, 'texto', 'x')$$,
  '42501', null, 'authenticated não executa a regra central');
select throws_ok($$select public.mover_lead(gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'manual', null)$$,
  '42501', null, 'authenticated não move lead');
select throws_ok($$select public.criar_conta(gen_random_uuid(), 'x', 'x', 'x')$$,
  '42501', null, 'authenticated não cria conta pela função');

-- Atendente 2: sem acesso à conexão, mas é responsável pela conv2
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
select is((select count(*)::int from public.conversas), 1, 'atendente 2 vê a conversa em que é responsável');
select is((select id from public.conversas), :'conv2'::uuid, 'é a conversa 2');

-- Admin B: isolamento entre contas
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select is((select count(*)::int from public.leads), 1, 'conta B vê só o próprio lead');
select is((select count(*)::int from public.conexoes), 1, 'conta B vê só a própria conexão');
select is((select count(*)::int from public.conversas), 1, 'conta B vê só a própria conversa');
select is((select count(*)::int from public.mensagens), 1, 'conta B vê só a própria mensagem');
select is((select count(*)::int from public.tags), 0, 'conta B não vê tags da A');
select is((select count(*)::int from public.lead_tags), 0, 'conta B não vê lead_tags da A');
select is((select count(*)::int from public.membros), 1, 'conta B vê só os próprios membros');
select is((select count(*)::int from public.usuario_conexoes), 0, 'conta B não vê acessos da A');
select is((select count(*)::int from public.lead_movimentos), 1, 'conta B vê só os próprios movimentos');
select is((select count(*)::int from storage.objects where bucket_id = 'midias'), 0, 'conta B não vê mídia da A');

-- Anônimo
reset role;
set local role anon;
select throws_ok('select count(*) from public.leads', '42501', null, 'anon não lê nada');
select throws_ok($$select public.registrar_mensagem_recebida(gen_random_uuid(), '1', null, null, false, 'texto', 'x')$$,
  '42501', null, 'anon não executa a regra central');

select * from finish();
rollback;
