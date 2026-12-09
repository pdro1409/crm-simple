begin;
create extension if not exists pgtap with schema extensions;
select plan(42);

-- Conta A: admin, atendente 1 (acesso à conexão), atendente 2 (sem acesso). Conta B: admin.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin.a@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'at1.a@example.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'at2.a@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'admin.b@example.test');

select public.criar_conta('00000000-0000-0000-0000-0000000000a1', 'admin.a@example.test', 'Conta A', 'Admin A') as conta_a \gset
select public.criar_conta('00000000-0000-0000-0000-0000000000b1', 'admin.b@example.test', 'Conta B', 'Admin B') as conta_b \gset
insert into public.membros (conta_id, usuario_id, papel, nome, email) values
  (:'conta_a', '00000000-0000-0000-0000-0000000000a2', 'atendente', 'At 1', 'at1.a@example.test'),
  (:'conta_a', '00000000-0000-0000-0000-0000000000a3', 'atendente', 'At 2', 'at2.a@example.test');

select id as funil_a from public.funis where conta_id = :'conta_a' \gset
select id as funil_b from public.funis where conta_id = :'conta_b' \gset
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  ('00000000-0000-0000-0000-00000000c0a1', :'conta_a', 'Vendas', 'https://evo.example.test', 'vendas', :'funil_a'),
  ('00000000-0000-0000-0000-00000000c0b1', :'conta_b', 'Loja B', 'https://evo.example.test', 'loja-b', :'funil_b');
insert into public.usuario_conexoes (conta_id, usuario_id, conexao_id)
  values (:'conta_a', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-00000000c0a1');

select lead_id as lead1 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c0a1', '5511988880001', 'Lead 1', 'X1', false, 'texto', 'oi') \gset
select lead_id as lead2 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c0a1', '5511988880002', 'Lead 2', 'X2', false, 'texto', 'oi') \gset
select lead_id as lead_b from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c0b1', '5511988880009', 'Lead B', 'XB', false, 'texto', 'oi') \gset

-- ---------------------------------------------------------------------------
-- Atualização, histórico e documento
-- ---------------------------------------------------------------------------
select is(
  public.atualizar_dados_lead(:'conta_a', :'lead1', '00000000-0000-0000-0000-0000000000a2', jsonb_build_object(
    'email', ' Maria@Example.test ', 'documento', '52998224725', 'aniversario_dia', 12, 'aniversario_mes', 3,
    'empresa', 'Loja da Maria', 'cep', '01310100', 'cidade', 'São Paulo', 'uf', 'sp')),
  array['email', 'aniversario', 'cpf', 'empresa', 'endereco'],
  'atualizar_dados_lead devolve os campos alterados'
);
select is((select email from public.leads where id = :'lead1'), 'maria@example.test', 'e-mail sem espaços e em minúsculas');
select is((select uf from public.leads where id = :'lead1'), 'SP', 'UF em maiúsculas');
select is((select documento_mascarado from public.leads where id = :'lead1'), '***.982.247-**', 'CPF mascarado');
select is((select aniversario_md from public.leads where id = :'lead1'), 312::smallint, 'aniversario_md = mês * 100 + dia');
select is(
  (select count(*)::int from public.lead_movimentos where lead_id = :'lead1' and tipo = 'dado_alterado'),
  5, 'um evento por campo alterado'
);
select is(
  public.atualizar_dados_lead(:'conta_a', :'lead1', '00000000-0000-0000-0000-0000000000a2', jsonb_build_object('email', 'maria@example.test')),
  array[]::text[], 'sem mudança de fato: nenhum campo e nenhum evento'
);
select is(
  (select count(*)::int from public.lead_movimentos where lead_id = :'lead1' and tipo = 'dado_alterado'),
  5, 'continua com 5 eventos'
);
select is(
  (select count(*)::int from public.automacao_eventos where lead_id = :'lead1' and tipo = 'lead_entrou_etapa'),
  1, 'evento da ficha não dispara lead_entrou_etapa'
);

select throws_ok(
  format('select public.atualizar_dados_lead(%L, %L, null, %L)', :'conta_a', :'lead2', '{"documento":"52998224725"}'),
  '23505', null, 'documento repetido na mesma conta: unique_violation'
);
select lives_ok(
  format('select public.atualizar_dados_lead(%L, %L, null, %L)', :'conta_b', :'lead_b', '{"documento":"52998224725"}'),
  'o mesmo documento em outra conta é permitido'
);
select lives_ok(
  format('select public.atualizar_dados_lead(%L, %L, null, %L)', :'conta_a', :'lead2', '{"documento":"11222333000181"}'),
  'CNPJ aceito'
);
select is((select documento_mascarado from public.leads where id = :'lead2'), '**.222.333/****-**', 'CNPJ mascarado');
select throws_ok(
  format('select public.atualizar_dados_lead(%L, %L, null, %L)', :'conta_a', :'lead2', '{"documento":"123"}'),
  '23514', null, 'documento com tamanho errado: check'
);
select throws_ok(
  format('select public.atualizar_dados_lead(%L, %L, null, %L)', :'conta_a', :'lead2', '{"aniversario_dia":29,"aniversario_mes":2,"aniversario_ano":2023}'),
  '23514', null, '29/02 em ano não bissexto: check'
);
select lives_ok(
  format('select public.atualizar_dados_lead(%L, %L, null, %L)', :'conta_a', :'lead2', '{"aniversario_dia":29,"aniversario_mes":2,"aniversario_ano":2024}'),
  '29/02 em ano bissexto'
);
select throws_ok(
  format('select public.atualizar_dados_lead(%L, %L, null, %L)', :'conta_a', :'lead2', '{"aniversario_dia":31,"aniversario_mes":4}'),
  '23514', null, '31/04 não existe'
);
select throws_ok(
  format('select public.atualizar_dados_lead(%L, %L, null, %L)', :'conta_a', :'lead2', '{"aniversario_dia":null,"aniversario_mes":null}'),
  '23514', null, 'ano sem dia e mês: check'
);
select throws_ok(
  format('select public.atualizar_dados_lead(%L, %L, null, %L)', :'conta_b', :'lead1', '{"nome":"X"}'),
  'P0002', 'lead_inexistente', 'lead de outra conta não é atualizado'
);

select is(
  public.revelar_documento(:'conta_a', :'lead1', '00000000-0000-0000-0000-0000000000a2'),
  '52998224725', 'revelar_documento devolve o número inteiro'
);
select is(
  (select campo from public.lead_movimentos where lead_id = :'lead1' and tipo = 'documento_revelado'),
  'cpf', 'revelar registra o evento com o tipo do documento'
);
select is(
  (select count(*)::int from public.lead_movimentos m
    where m.lead_id in (:'lead1', :'lead2')
      and (row(m.*)::text like '%52998224725%' or row(m.*)::text like '%11222333000181%' or row(m.*)::text like '%982.247%')),
  0, 'o histórico nunca guarda o número do documento'
);

-- ---------------------------------------------------------------------------
-- Telefones e anotações
-- ---------------------------------------------------------------------------
select public.adicionar_telefone_lead(:'conta_a', :'lead1', '00000000-0000-0000-0000-0000000000a2', '5511333330000', 'Trabalho') as tel1 \gset
select throws_ok(
  format('select public.adicionar_telefone_lead(%L, %L, null, %L, null)', :'conta_a', :'lead1', '5511333330000'),
  '23505', null, 'telefone repetido no lead'
);
select public.adicionar_telefone_lead(:'conta_b', :'lead_b', null, '5511444440000', null) as tel_b \gset

select public.adicionar_anotacao(:'conta_a', :'lead1', '00000000-0000-0000-0000-0000000000a2', 'Prefere contato à tarde.') as nota1 \gset
select public.adicionar_anotacao(:'conta_b', :'lead_b', '00000000-0000-0000-0000-0000000000b1', 'Nota B') as nota_b \gset
select throws_ok(
  format('select public.editar_anotacao(%L, %L, %L, %L)', :'conta_a', :'nota1', '00000000-0000-0000-0000-0000000000a1', 'outro texto'),
  '42501', 'sem_permissao', 'admin não edita a anotação de outro'
);
select lives_ok(
  format('select public.editar_anotacao(%L, %L, %L, %L)', :'conta_a', :'nota1', '00000000-0000-0000-0000-0000000000a2', 'Prefere contato de manhã.'),
  'o autor edita a própria anotação'
);
select isnt((select editado_em from public.lead_anotacoes where id = :'nota1'), null, 'editado_em preenchido');
select throws_ok(
  format('select public.apagar_anotacao(%L, %L, %L)', :'conta_a', :'nota1', '00000000-0000-0000-0000-0000000000a3'),
  '42501', 'sem_permissao', 'atendente que não é autor não apaga'
);
select throws_ok(
  format('select public.editar_anotacao(%L, %L, %L, %L)', :'conta_a', :'nota_b', '00000000-0000-0000-0000-0000000000a1', 'x'),
  'P0002', 'anotacao_inexistente', 'anotação de outra conta não existe para a conta A'
);
select throws_ok(
  format('select public.adicionar_anotacao(%L, %L, null, %L)', :'conta_a', :'lead1', repeat('a', 5001)),
  '23514', null, 'anotação com mais de 5000 caracteres'
);
select is(
  (select array_agg(tipo::text order by tipo::text) from public.lead_movimentos
    where lead_id = :'lead1' and tipo in ('telefone_adicionado', 'anotacao_adicionada', 'anotacao_editada')),
  array['anotacao_adicionada', 'anotacao_editada', 'telefone_adicionado'], 'telefone e anotações entram no histórico'
);

-- ---------------------------------------------------------------------------
-- Privilégios e RLS
-- ---------------------------------------------------------------------------
select ok(not has_column_privilege('authenticated', 'public.leads', 'documento', 'select'), 'authenticated sem select em leads.documento');
select ok(has_column_privilege('authenticated', 'public.leads', 'documento_mascarado', 'select'), 'authenticated lê documento_mascarado');
select is(
  (select array_agg(a.attname::text order by a.attname) from pg_attribute a
    where a.attrelid = 'public.leads'::regclass and a.attnum > 0 and not a.attisdropped
      and not has_column_privilege('authenticated', 'public.leads', a.attname, 'select')),
  array['documento'], 'documento é a única coluna de leads fora do alcance do front'
);
select ok(
  (select count(*) = 2 from pg_publication_tables where pubname = 'supabase_realtime'
    and schemaname = 'public' and tablename in ('lead_telefones', 'lead_anotacoes')),
  'tabelas novas no Realtime'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select throws_ok('select documento from public.leads', '42501', null, 'admin (authenticated) não lê a coluna documento');
select throws_ok('select * from public.leads', '42501', null, 'select * em leads também é negado');
select is((select count(*)::int from public.lead_telefones), 1, 'admin A vê os telefones da conta');
select is((select count(*)::int from public.lead_anotacoes), 1, 'admin A vê as anotações da conta, não as da conta B');
select throws_ok(
  format('insert into public.lead_anotacoes (conta_id, lead_id, texto) values (%L, %L, %L)', :'conta_a', :'lead1', 'x'),
  '42501', null, 'authenticated não insere anotação'
);

-- Atendente 1 vê o lead 1 (conversa sem responsável na conexão dele).
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select is((select count(*)::int from public.lead_anotacoes where lead_id = :'lead1'), 1, 'atendente com acesso vê a anotação');

-- Atendente 2 não tem a conexão: não vê telefones nem anotações.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
select is((select count(*)::int from public.lead_telefones) + (select count(*)::int from public.lead_anotacoes), 0,
  'atendente sem acesso não vê telefones nem anotações');

-- Conta B: só o que é dela.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select is((select array_agg(id) from public.lead_telefones), array[:'tel_b'::uuid], 'conta B vê só o próprio telefone');

reset role;
select * from finish();
rollback;
