begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

-- Conta A: admin, atendente 1 (acesso à conexão), atendente 2 (sem acesso). Conta B: admin.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000009a1', 'admin.pa@example.test'),
  ('00000000-0000-0000-0000-0000000009a2', 'at1.pa@example.test'),
  ('00000000-0000-0000-0000-0000000009a3', 'at2.pa@example.test'),
  ('00000000-0000-0000-0000-0000000009b1', 'admin.pb@example.test');

select public.criar_conta('00000000-0000-0000-0000-0000000009a1', 'admin.pa@example.test', 'Conta PA', 'Admin PA') as conta_a \gset
select public.criar_conta('00000000-0000-0000-0000-0000000009b1', 'admin.pb@example.test', 'Conta PB', 'Admin PB') as conta_b \gset
select id as cargo_atendente from public.cargos where conta_id = :'conta_a' and nome = 'Atendente' \gset
insert into public.membros (conta_id, usuario_id, cargo_id, nome, email) values
  (:'conta_a', '00000000-0000-0000-0000-0000000009a2', :'cargo_atendente', 'At 1', 'at1.pa@example.test'),
  (:'conta_a', '00000000-0000-0000-0000-0000000009a3', :'cargo_atendente', 'At 2', 'at2.pa@example.test');

select id as funil_a from public.funis where conta_id = :'conta_a' \gset
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  ('00000000-0000-0000-0000-00000000c9a1', :'conta_a', 'Vendas', 'https://evo-pa.example.test', 'vendas-pa', :'funil_a');
insert into public.usuario_conexoes (conta_id, usuario_id, conexao_id)
  values (:'conta_a', '00000000-0000-0000-0000-0000000009a2', '00000000-0000-0000-0000-00000000c9a1');

select conversa_id as conv1, lead_id as lead1 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c9a1', '5511977770001', 'Lead 1', 'PA1', false, 'texto', 'oi') \gset
select conversa_id as conv2, lead_id as lead2 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c9a1', '5511977770002', 'Lead 2', 'PA2', false, 'texto', 'oi') \gset
-- conv2 atribuída ao admin: o atendente 1 deixa de ver o lead 2
update public.conversas set responsavel_id = '00000000-0000-0000-0000-0000000009a1' where id = :'conv2';

-- ---------------------------------------------------------------------------
-- Colunas e bucket
-- ---------------------------------------------------------------------------
select has_column('public', 'membros', 'foto_path', 'membros.foto_path existe');
select has_column('public', 'conversa_previas', 'tipo', 'conversa_previas.tipo existe');
select is(
  (select (public, file_size_limit, allowed_mime_types) from storage.buckets where id = 'avatares'),
  (false, 524288::bigint, array['image/webp']),
  'bucket avatares: privado, 512 KB, só webp'
);

select lives_ok(
  format($$update public.membros set foto_path = %L where usuario_id = '00000000-0000-0000-0000-0000000009a2'$$,
    :'conta_a' || '/avatares/00000000-0000-0000-0000-0000000009a2-0123456789ab.webp'),
  'foto_path no formato da própria conta é aceita'
);
select throws_ok(
  format($$update public.membros set foto_path = %L where usuario_id = '00000000-0000-0000-0000-0000000009a3'$$,
    :'conta_b' || '/avatares/00000000-0000-0000-0000-0000000009a3-0123456789ab.webp'),
  '23514', null, 'foto_path com a pasta de outra conta é recusada'
);
select throws_ok(
  format($$update public.membros set foto_path = %L where usuario_id = '00000000-0000-0000-0000-0000000009a3'$$,
    :'conta_a' || '/avatares/00000000-0000-0000-0000-0000000009a2-0123456789ab.webp'),
  '23514', null, 'foto_path com o id de outro membro é recusada'
);
select throws_ok(
  format($$update public.membros set foto_path = %L where usuario_id = '00000000-0000-0000-0000-0000000009a3'$$,
    :'conta_a' || '/avatares/../x.webp'),
  '23514', null, 'foto_path fora do padrão é recusada'
);

-- ---------------------------------------------------------------------------
-- Tipo da última mensagem
-- ---------------------------------------------------------------------------
select is((select tipo::text from public.conversa_previas where conversa_id = :'conv1'), 'texto', 'prévia de texto: tipo texto');
-- Na mesma transação now() não anda: as mensagens anteriores vão para trás antes de cada nova.
update public.mensagens set criado_em = criado_em - interval '1 minute' where conversa_id = :'conv1';
select public.registrar_mensagem_recebida('00000000-0000-0000-0000-00000000c9a1', '5511977770001', null, 'PA3', false,
  'imagem', 'foto do produto') \gset
select is((select tipo::text from public.conversa_previas where conversa_id = :'conv1'), 'imagem', 'imagem nova: tipo imagem');
update public.mensagens set criado_em = criado_em - interval '1 minute' where conversa_id = :'conv1';
-- Quem responde (atendente 1) vira o responsável: a conversa continua visível para ele.
select ok(
  public.registrar_mensagem_enviada(:'conta_a', :'conv1', '00000000-0000-0000-0000-0000000009a2', 'texto', 'resposta') is not null,
  'envio registrado'
);
select is((select tipo::text from public.conversa_previas where conversa_id = :'conv1'), 'texto', 'envio de texto: tipo volta a texto');
update public.mensagens set criado_em = criado_em - interval '1 minute' where conversa_id = :'conv1';
select public.registrar_mensagem_recebida('00000000-0000-0000-0000-00000000c9a1', '5511977770001', null, 'PA4', false,
  'audio', null) \gset
select is((select tipo::text from public.conversa_previas where conversa_id = :'conv1'), 'audio', 'áudio novo: tipo audio');

-- ---------------------------------------------------------------------------
-- Funções: search_path vazio, só service role
-- ---------------------------------------------------------------------------
select is(
  (select proconfig from pg_proc where proname = 'cancelar_troca_email'),
  array['search_path=""'],
  'cancelar_troca_email com search_path vazio'
);
select ok(
  (select prosecdef from pg_proc where proname = 'cancelar_troca_email'),
  'cancelar_troca_email é security definer'
);
select ok(not has_function_privilege('authenticated', 'public.cancelar_troca_email(uuid)', 'execute'),
  'authenticated não executa cancelar_troca_email');
select ok(not has_function_privilege('anon', 'public.cancelar_troca_email(uuid)', 'execute'),
  'anon não executa cancelar_troca_email');
select ok(has_function_privilege('service_role', 'public.cancelar_troca_email(uuid)', 'execute'),
  'service_role executa cancelar_troca_email');
select ok(not has_function_privilege('authenticated', 'public.sincronizar_email_membro()', 'execute'),
  'authenticated não executa sincronizar_email_membro');

-- Troca pendente: cancelar limpa os campos; sem troca, devolve false
update auth.users
   set email_change = 'novo.pa@example.test', email_change_token_new = 'token-de-teste', email_change_sent_at = now()
 where id = '00000000-0000-0000-0000-0000000009a2';
select ok(public.cancelar_troca_email('00000000-0000-0000-0000-0000000009a2'), 'cancelar com troca pendente devolve true');
select is(
  (select (email_change, email_change_token_new, email_change_sent_at is null)
     from auth.users where id = '00000000-0000-0000-0000-0000000009a2'),
  (''::varchar, ''::varchar, true),
  'troca pendente limpa (campos vazios, sem data de envio)'
);
select ok(not public.cancelar_troca_email('00000000-0000-0000-0000-0000000009a2'), 'sem troca pendente devolve false');

-- E-mail confirmado no Auth: membros.email acompanha
update auth.users set email = 'Novo.At1@example.test' where id = '00000000-0000-0000-0000-0000000009a2';
select is((select email from public.membros where usuario_id = '00000000-0000-0000-0000-0000000009a2'),
  'novo.at1@example.test', 'membros.email segue o e-mail do Auth (minúsculo)');

-- ---------------------------------------------------------------------------
-- Storage: avatares por conta, fotos de lead pela visibilidade do lead
-- ---------------------------------------------------------------------------
insert into storage.objects (bucket_id, name) values
  ('avatares', :'conta_a' || '/avatares/00000000-0000-0000-0000-0000000009a2-0123456789ab.webp'),
  ('avatares', :'conta_a' || '/avatares/00000000-0000-0000-0000-0000000009a1-0123456789ab.webp'),
  ('avatares', :'conta_a' || '/outra/x.webp'),
  ('avatares', :'conta_a' || '/avatares/sub/x.webp'),
  ('avatares', :'conta_b' || '/avatares/00000000-0000-0000-0000-0000000009b1-0123456789ab.webp'),
  ('fotos-leads', :'conta_a' || '/leads/' || :'lead1' || '.webp'),
  ('fotos-leads', :'conta_a' || '/leads/' || :'lead2' || '.webp'),
  ('fotos-leads', :'conta_a' || '/' || :'lead2' || '.jpg'),
  ('fotos-leads', :'conta_a' || '/leads/' || :'lead1' || '.jpg'),
  ('fotos-leads', :'conta_a' || '/outra/' || :'lead1' || '.webp');

set local role authenticated;

-- Admin A
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000009a1","role":"authenticated"}', true);
select is((select count(*)::int from storage.objects where bucket_id = 'avatares'), 2, 'admin A vê os avatares da conta A');
select is((select count(*)::int from storage.objects where bucket_id = 'fotos-leads'), 3,
  'admin A vê as fotos novas dos dois leads e a antiga (.jpg), não as fora do padrão');

-- Atendente 2 (sem conexão, sem conversa): vê os avatares da conta, nenhuma foto de lead
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000009a3","role":"authenticated"}', true);
select is((select count(*)::int from storage.objects where bucket_id = 'avatares'), 2,
  'qualquer membro da conta vê os avatares dela');
select is((select count(*)::int from storage.objects where bucket_id = 'fotos-leads'), 0, 'sem lead visível, sem foto de lead');

-- Atendente 1: só a foto do lead visível
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000009a2","role":"authenticated"}', true);
select is(
  (select array_agg(name) from storage.objects where bucket_id = 'fotos-leads'),
  array[:'conta_a' || '/leads/' || :'lead1' || '.webp'],
  'atendente 1 vê só a foto do lead 1'
);
select throws_ok(
  $$update public.membros set foto_path = null where usuario_id = '00000000-0000-0000-0000-0000000009a2'$$,
  '42501', null, 'o front não grava foto_path'
);
select throws_ok(
  format($$insert into storage.objects (bucket_id, name) values ('avatares', %L)$$,
    :'conta_a' || '/avatares/00000000-0000-0000-0000-0000000009a2-ffffffffffff.webp'),
  '42501', null, 'o front não sobe avatar'
);
select throws_ok(
  $$select public.cancelar_troca_email('00000000-0000-0000-0000-0000000009a2')$$,
  '42501', null, 'o front não cancela troca de e-mail pela função'
);

-- Admin B: isolamento entre contas
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000009b1","role":"authenticated"}', true);
select is(
  (select array_agg(name) from storage.objects where bucket_id = 'avatares'),
  array[:'conta_b' || '/avatares/00000000-0000-0000-0000-0000000009b1-0123456789ab.webp'],
  'conta B vê só o próprio avatar'
);
select is((select count(*)::int from storage.objects where bucket_id = 'fotos-leads'), 0, 'conta B não vê foto de lead da A');
select is((select count(*)::int from public.membros where foto_path is not null), 0, 'conta B não lê membros da A');

select * from finish();
rollback;
