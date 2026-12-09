begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

-- Conta A: admin, atendente 1 (acesso à conexão), atendente 2 (sem acesso e sem conversa). Conta B: admin.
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
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  ('00000000-0000-0000-0000-00000000c0a1', :'conta_a', 'Vendas', 'https://evo.example.test', 'vendas', :'funil_a');
insert into public.usuario_conexoes (conta_id, usuario_id, conexao_id)
  values (:'conta_a', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-00000000c0a1');

select conversa_id as conv1, lead_id as lead1 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c0a1', '5511988880001', 'Lead 1', 'X1', false, 'texto', 'oi') \gset
select conversa_id as conv2, lead_id as lead2 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c0a1', '5511988880002', 'Lead 2', 'X2', false, 'texto', 'oi') \gset
-- conv2 atribuída ao admin: o atendente 1 deixa de ver o lead 2
update public.conversas set responsavel_id = '00000000-0000-0000-0000-0000000000a1' where id = :'conv2';

insert into storage.objects (bucket_id, name) values
  ('fotos-leads', :'conta_a' || '/' || :'lead1' || '.jpg'),
  ('fotos-leads', :'conta_a' || '/' || :'lead2' || '.jpg'),
  ('fotos-leads', :'conta_a' || '/nao-uuid.jpg'),
  ('fotos-leads', :'conta_a' || '/' || :'lead1' || '/x.jpg');

select is(
  (select allowed_mime_types from storage.buckets where id = 'fotos-leads'),
  array['image/jpeg', 'image/png', 'image/webp'],
  'bucket aceita só jpeg, png e webp'
);
select is(
  (select (public, file_size_limit) from storage.buckets where id = 'fotos-leads'),
  (false, 2097152::bigint),
  'bucket privado com limite de 2 MB'
);

set local role authenticated;

-- Admin A: vê as fotos dos dois leads; nome fora do padrão não passa
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select is((select count(*)::int from storage.objects where bucket_id = 'fotos-leads'), 2, 'admin vê as fotos dos leads da conta');

-- Atendente 1: só a foto do lead visível
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select is((select count(*)::int from storage.objects where bucket_id = 'fotos-leads'), 1, 'atendente 1 vê só a foto do lead visível');
select is(
  (select name from storage.objects where bucket_id = 'fotos-leads'),
  :'conta_a' || '/' || :'lead1' || '.jpg',
  'é a foto do lead 1'
);

-- Atendente 2: nenhum lead visível
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
select is((select count(*)::int from storage.objects where bucket_id = 'fotos-leads'), 0, 'atendente sem acesso não vê foto');

-- Admin B: isolamento entre contas
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select is((select count(*)::int from storage.objects where bucket_id = 'fotos-leads'), 0, 'conta B não vê foto da A');

-- O front não grava as colunas novas
select throws_ok($$update public.leads set foto_path = 'x'$$, '42501', null, 'front não grava foto_path');

select * from finish();
rollback;
