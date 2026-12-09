begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

-- Conta: admin, atendente 1 (cargo Atendente), atendente 2 (cargo com conversas.ver_todas), atendente 3 (responsável
-- da conversa). Os três atendem Vendas; o ver_todas vem do cargo e vale só nos números da pessoa.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000001a1', 'admin.p@example.test'),
  ('00000000-0000-0000-0000-0000000001a2', 'at1.p@example.test'),
  ('00000000-0000-0000-0000-0000000001a3', 'at2.p@example.test'),
  ('00000000-0000-0000-0000-0000000001a4', 'at3.p@example.test'),
  ('00000000-0000-0000-0000-0000000001b1', 'admin.q@example.test');

select public.criar_conta('00000000-0000-0000-0000-0000000001a1', 'admin.p@example.test', 'Conta P', 'Admin P') as conta \gset
select id as cargo_atendente from public.cargos where conta_id = :'conta' and nome = 'Atendente' \gset
insert into public.membros (conta_id, usuario_id, cargo_id, nome, email) values
  (:'conta', '00000000-0000-0000-0000-0000000001a2', :'cargo_atendente', 'At 1', 'at1.p@example.test'),
  (:'conta', '00000000-0000-0000-0000-0000000001a3', public.salvar_cargo(:'conta', null, 'Atendente + ver todas', array[
    'mensagens.ver', 'mensagens.enviar', 'funil.ver', 'funil.mover', 'leads.ver', 'leads.editar', 'conversas.ver_todas']),
   'At 2', 'at2.p@example.test'),
  (:'conta', '00000000-0000-0000-0000-0000000001a4', :'cargo_atendente', 'At 3', 'at3.p@example.test');
select id as funil from public.funis where conta_id = :'conta' \gset
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  ('00000000-0000-0000-0000-0000000c01a1', :'conta', 'Vendas', 'https://evo-p.example.test', 'vendas', :'funil'),
  ('00000000-0000-0000-0000-0000000c01a2', :'conta', 'Suporte', 'https://evo-p.example.test', 'suporte', :'funil');
insert into public.usuario_conexoes (conta_id, usuario_id, conexao_id) values
  (:'conta', '00000000-0000-0000-0000-0000000001a2', '00000000-0000-0000-0000-0000000c01a1'),
  (:'conta', '00000000-0000-0000-0000-0000000001a3', '00000000-0000-0000-0000-0000000c01a1'),
  (:'conta', '00000000-0000-0000-0000-0000000001a4', '00000000-0000-0000-0000-0000000c01a1');

select conversa_id as conv, lead_id as lead from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-0000000c01a1', '5511977770001', 'Lead P', 'P1', false, 'texto', 'oi') \gset
update public.conversas set responsavel_id = '00000000-0000-0000-0000-0000000001a4' where id = :'conv';

-- Lead que só existe no Suporte, com conversa atribuída ao atendente 3 (ver_todas do atendente 2 é só em Vendas).
select conversa_id as conv_sup, lead_id as lead_sup from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-0000000c01a2', '5511977770002', 'Lead Suporte', 'P2', false, 'texto', 'oi') \gset
update public.conversas set responsavel_id = '00000000-0000-0000-0000-0000000001a4' where id = :'conv_sup';

-- Tag e foto do lead de Vendas (atribuído ao atendente 3).
insert into public.tags (id, conta_id, nome, cor) values ('00000000-0000-0000-0000-0000000001f1', :'conta', 'VIP', 'azul');
insert into public.lead_tags (conta_id, lead_id, tag_id) values (:'conta', :'lead', '00000000-0000-0000-0000-0000000001f1');
insert into storage.objects (bucket_id, name) values ('fotos-leads', :'conta' || '/' || :'lead' || '.jpg');
select count(*)::int as movs from public.lead_movimentos where lead_id = :'lead' \gset

-- Outra conta, com uma conexão própria.
select public.criar_conta('00000000-0000-0000-0000-0000000001b1', 'admin.q@example.test', 'Conta Q', 'Admin Q') as conta_q \gset
select id as funil_q from public.funis where conta_id = :'conta_q' \gset
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  ('00000000-0000-0000-0000-0000000c01b1', :'conta_q', 'Q', 'https://evo-q.example.test', 'q', :'funil_q');

-- iniciar_conversa (service role): cria uma vez e devolve a mesma depois.
select public.iniciar_conversa(:'conta', :'lead', '00000000-0000-0000-0000-0000000c01a2',
  '00000000-0000-0000-0000-0000000001a2') as nova \gset
select is(
  (select responsavel_id from public.conversas where id = :'nova'),
  '00000000-0000-0000-0000-0000000001a2'::uuid,
  'iniciar_conversa cria a conversa com quem iniciou como responsável');
select is(
  public.iniciar_conversa(:'conta', :'lead', '00000000-0000-0000-0000-0000000c01a2', '00000000-0000-0000-0000-0000000001a3'),
  :'nova'::uuid,
  'iniciar_conversa é idempotente (devolve a existente)');
select is(
  (select count(*)::int from public.conversas where lead_id = :'lead'), 2, 'não duplicou a conversa');
select is(
  (select responsavel_id from public.conversas where id = :'nova'),
  '00000000-0000-0000-0000-0000000001a2'::uuid,
  'repetir não troca o responsável');
select throws_ok(
  format('select public.iniciar_conversa(gen_random_uuid(), %L, %L, %L)', :'lead',
    '00000000-0000-0000-0000-0000000c01a2', '00000000-0000-0000-0000-0000000001a2'),
  'P0002', null, 'iniciar_conversa confere a conta');
select throws_ok(
  format('select public.iniciar_conversa(%L, %L, %L, %L)', :'conta', :'lead',
    '00000000-0000-0000-0000-0000000c01b1', '00000000-0000-0000-0000-0000000001a2'),
  'P0002', null, 'iniciar_conversa recusa conexão de outra conta');
-- a conversa nova é do atendente 1, fora do teste de visibilidade abaixo
delete from public.conversas where id = :'nova';

-- Atendente 1 (sem ver_todas): não vê a conversa atribuída ao atendente 3.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000001a2","role":"authenticated"}', true);
select is((select count(*)::int from public.conversas), 0, 'sem ver_todas: não vê a conversa de outro');
select is(public.pode_ver_conversa(:'conv'), false, 'pode_ver_conversa: false sem ver_todas');
select throws_ok(
  format('select public.iniciar_conversa(%L, %L, %L, %L)', :'conta', :'lead',
    '00000000-0000-0000-0000-0000000c01a2', '00000000-0000-0000-0000-0000000001a2'),
  '42501', null, 'authenticated não executa iniciar_conversa');

-- Atendente 2 (ver_todas): vê a conversa, o lead e as mensagens.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000001a3","role":"authenticated"}', true);
select is((select count(*)::int from public.conversas), 1, 'com ver_todas: vê a conversa de outro');
select is((select count(*)::int from public.leads), 1, 'com ver_todas: vê o lead');
select is((select count(*)::int from public.mensagens), 1, 'com ver_todas: vê as mensagens');
select ok(public.pode_ver_lead(:'lead') and public.pode_ver_conversa(:'conv'), 'helpers seguem ver_todas');
select ok(:movs > 0, 'o lead de Vendas tem movimentos');
select is((select count(*)::int from public.lead_movimentos), :movs, 'com ver_todas: vê os movimentos do lead de outro');
select is((select count(*)::int from public.lead_tags), 1, 'com ver_todas: vê as tags do lead de outro');
select is(
  (select name from storage.objects where bucket_id = 'fotos-leads'),
  :'conta' || '/' || :'lead' || '.jpg',
  'com ver_todas: vê a foto do lead de outro');

-- ver_todas vale só para a própria conexão: nada do Suporte atribuído a outro.
select is((select count(*)::int from public.conversas where id = :'conv_sup'), 0, 'ver_todas em Vendas não vê conversa de outro no Suporte');
select is((select count(*)::int from public.leads where id = :'lead_sup'), 0, 'nem o lead que só aparece no Suporte');
select is((select count(*)::int from public.mensagens where conversa_id = :'conv_sup'), 0, 'nem as mensagens');
select is(public.pode_ver_conversa(:'conv_sup'), false, 'pode_ver_conversa: false em outra conexão');
select is(public.pode_ver_lead(:'lead_sup'), false, 'pode_ver_lead: false em outra conexão');

select * from finish();
rollback;
