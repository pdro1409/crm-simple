begin;
create extension if not exists pgtap with schema extensions;
select plan(58);

-- Conta A: admin (a1). Conta B: admin (b1).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin.a@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'admin.b@example.test');
select public.criar_conta('00000000-0000-0000-0000-0000000000a1', 'admin.a@example.test', 'Conta A', 'Admin A') as conta_a \gset
select public.criar_conta('00000000-0000-0000-0000-0000000000b1', 'admin.b@example.test', 'Conta B', 'Admin B') as conta_b \gset
select id as funil_a from public.funis where conta_id = :'conta_a' \gset
select id as funil_b from public.funis where conta_id = :'conta_b' \gset

\set g1 '00000000-0000-0000-0000-00000000f001'
\set g2 '00000000-0000-0000-0000-00000000f002'
\set gb '00000000-0000-0000-0000-00000000f0b1'

-- ---------------------------------------------------------------------------
-- Estrutura
-- ---------------------------------------------------------------------------
select has_table('public', 'funil_grupos', 'tabela funil_grupos existe');
select col_not_null('public', 'funis', 'posicao', 'funis.posicao é obrigatória');
select col_is_null('public', 'funis', 'descricao', 'funis.descricao é opcional');
select col_is_null('public', 'funis', 'grupo_id', 'funis.grupo_id é opcional');
select col_not_null('public', 'etapas', 'cor', 'etapas.cor é obrigatória');
select has_index('public', 'leads', 'leads_etapa_criado_idx', 'índice leads (etapa_id, criado_em desc)');
select has_index('public', 'leads', 'leads_etapa_nome_idx', 'índice leads (etapa_id, nome)');
select is(
  (select array_agg(tablename::text order by tablename) from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename in ('funis', 'etapas', 'funil_grupos')),
  array['etapas', 'funil_grupos', 'funis'], 'funis, etapas e funil_grupos no Realtime');

-- ---------------------------------------------------------------------------
-- Paleta e cor padrão (a mesma de corDaEtapa no front antes da coluna)
-- ---------------------------------------------------------------------------
select is(
  (select array_agg(public.cor_padrao_etapa('normal', i) order by i) from generate_series(0, 11) i),
  array['azul', 'violeta', 'ambar', 'ciano', 'rosa', 'indigo', 'laranja', 'teal', 'roxo', 'celeste', 'azul', 'violeta'],
  'normal segue a rotação de 10 cores pelo índice 0-based');
select is(public.cor_padrao_etapa('ganho', 0), 'verde', 'ganho é verde');
select is(public.cor_padrao_etapa('perdido', 5), 'vermelho', 'perdido é vermelho');

select is(
  (select array_agg(cor order by posicao) from public.etapas where funil_id = :'funil_a'),
  array['azul', 'violeta', 'verde', 'vermelho'], 'criar_funil grava as cores das etapas padrão');

select throws_ok($$update public.etapas set cor = 'cinza' where funil_id = '$$ || :'funil_a' || $$'$$,
  '23514', null, 'cor fora da paleta é recusada');
select throws_ok($$update public.etapas set cor = '#ff0000' where funil_id = '$$ || :'funil_a' || $$'$$,
  '23514', null, 'hex não é cor da paleta');
select lives_ok($$update public.etapas set cor = 'celeste' where funil_id = '$$ || :'funil_a' || $$' and posicao = 1$$,
  'cor da paleta é aceita');
update public.etapas set cor = 'azul' where funil_id = :'funil_a' and posicao = 1;

-- Etapa inserida direto sem cor (como o backfill): pelo índice no funil, ou pelo tipo.
insert into public.etapas (conta_id, funil_id, nome, posicao, tipo) values
  (:'conta_a', :'funil_a', 'Quinta', 5, 'normal'),
  (:'conta_a', :'funil_a', 'Sexta', 6, 'ganho');
select is((select cor from public.etapas where funil_id = :'funil_a' and posicao = 5), 'rosa',
  'etapa sem cor no índice 4 recebe rosa');
select is((select cor from public.etapas where funil_id = :'funil_a' and posicao = 6), 'verde',
  'etapa ganho sem cor recebe verde');
delete from public.etapas where funil_id = :'funil_a' and posicao in (5, 6);

-- ---------------------------------------------------------------------------
-- Posição dos funis
-- ---------------------------------------------------------------------------
select is((select posicao from public.funis where id = :'funil_a'), 1, 'funil padrão da conta é o primeiro');
select public.criar_funil(:'conta_a', 'Pós-venda') as funil_a2 \gset
select public.criar_funil(:'conta_a', 'Suporte') as funil_a3 \gset
select is((select posicao from public.funis where id = :'funil_a3'), 3, 'criar_funil vai para o fim da conta');
select is((select posicao from public.funis where id = :'funil_b'), 1, 'a posição é por conta');
insert into public.funis (conta_id, nome) values (:'conta_a', 'Direto') returning id as funil_a4 \gset
select is((select posicao from public.funis where id = :'funil_a4'), 4, 'insert sem posição vai para o fim');

select throws_ok($$update public.funis set descricao = repeat('x', 201) where id = '$$ || :'funil_a' || $$'$$,
  '23514', null, 'descrição com mais de 200 caracteres é recusada');
select lives_ok($$update public.funis set descricao = repeat('x', 200) where id = '$$ || :'funil_a' || $$'$$,
  'descrição com 200 caracteres é aceita');

-- ---------------------------------------------------------------------------
-- reordenar_funis
-- ---------------------------------------------------------------------------
select lives_ok(format('select public.reordenar_funis(%L, array[%L, %L, %L, %L]::uuid[])',
  :'conta_a', :'funil_a3', :'funil_a', :'funil_a4', :'funil_a2'), 'reordena os funis da conta');
select is(
  (select array_agg(id order by posicao) from public.funis where conta_id = :'conta_a'),
  array[:'funil_a3', :'funil_a', :'funil_a4', :'funil_a2']::uuid[], 'nova ordem gravada');
select throws_ok(format('select public.reordenar_funis(%L, array[%L, %L, %L, %L]::uuid[])',
  :'conta_a', :'funil_a3', :'funil_a', :'funil_a4', :'funil_b'), '22023', 'ordem_invalida', 'funil de outra conta é recusado');
select throws_ok(format('select public.reordenar_funis(%L, array[%L, %L, %L]::uuid[])',
  :'conta_a', :'funil_a3', :'funil_a', :'funil_a4'), '22023', 'ordem_invalida', 'lista incompleta é recusada');
select throws_ok(format('select public.reordenar_funis(%L, array[%L, %L, %L, %L, %L]::uuid[])',
  :'conta_a', :'funil_a3', :'funil_a', :'funil_a4', :'funil_a2', :'funil_a2'), '22023', 'ordem_invalida', 'id repetido é recusado');

-- ---------------------------------------------------------------------------
-- Grupos
-- ---------------------------------------------------------------------------
insert into public.funil_grupos (id, conta_id, nome) values
  (:'g1', :'conta_a', 'Vendas'),
  (:'g2', :'conta_a', 'Pós-venda'),
  (:'gb', :'conta_b', 'Vendas');
select is((select array_agg(posicao order by posicao) from public.funil_grupos where conta_id = :'conta_a'),
  array[1, 2], 'grupos sem posição vão para o fim');
select throws_ok($$insert into public.funil_grupos (conta_id, nome) values ('$$ || :'conta_a' || $$', ' vENDAS ')$$,
  '23505', null, 'nome único por conta sem diferenciar maiúsculas nem espaços');
select throws_ok($$insert into public.funil_grupos (conta_id, nome) values ('$$ || :'conta_a' || $$', '  ')$$,
  '23514', null, 'nome vazio é recusado');
select throws_ok($$insert into public.funil_grupos (conta_id, nome) values ('$$ || :'conta_a' || $$', repeat('x', 61))$$,
  '23514', null, 'nome com mais de 60 caracteres é recusado');

update public.funis set grupo_id = :'g1' where id = :'funil_a';
select throws_ok($$update public.funis set grupo_id = '$$ || :'gb' || $$' where id = '$$ || :'funil_a2' || $$'$$,
  '23503', null, 'grupo de outra conta é recusado (FK composta)');

select throws_ok(format('select public.reordenar_funil_grupos(%L, array[%L, %L]::uuid[])', :'conta_a', :'g2', :'gb'),
  '22023', 'ordem_invalida', 'grupo de outra conta é recusado na ordem');
select lives_ok(format('select public.reordenar_funil_grupos(%L, array[%L, %L]::uuid[])', :'conta_a', :'g2', :'g1'),
  'reordena os grupos');
select is((select array_agg(id order by posicao) from public.funil_grupos where conta_id = :'conta_a'),
  array[:'g2', :'g1']::uuid[], 'nova ordem dos grupos gravada');

-- ---------------------------------------------------------------------------
-- duplicar_funil
-- ---------------------------------------------------------------------------
update public.funis set descricao = 'Funil principal' where id = :'funil_a';
update public.etapas set cor = 'teal' where funil_id = :'funil_a' and posicao = 2;
insert into public.leads (conta_id, telefone, nome, funil_id, etapa_id)
  select :'conta_a', '5511999990001', 'Maria', :'funil_a', id from public.etapas where funil_id = :'funil_a' and posicao = 1;
select public.duplicar_funil(:'conta_a', :'funil_a', ' Cópia ') as copia \gset
select is((select nome from public.funis where id = :'copia'), 'Cópia', 'nome da cópia aparado');
select is((select grupo_id from public.funis where id = :'copia'), :'g1'::uuid, 'cópia fica no mesmo grupo');
select is((select descricao from public.funis where id = :'copia'), 'Funil principal', 'cópia leva a descrição');
select is((select posicao from public.funis where id = :'copia'), 5, 'cópia vai para o fim da conta');
select results_eq(
  format('select nome, tipo::text, cor, posicao from public.etapas where funil_id = %L order by posicao', :'copia'),
  format('select nome, tipo::text, cor, posicao from public.etapas where funil_id = %L order by posicao', :'funil_a'),
  'etapas copiadas com nome, tipo, cor e posição');
-- Conjuntos de ids: a origem continua com as 4 etapas dela, a cópia tem 4 e nenhum id se repete entre os dois.
select ok(
  (select cardinality(o.ids) = 4 and cardinality(c.ids) = 4 and not (o.ids && c.ids)
     from (select array_agg(id) as ids from public.etapas where funil_id = :'funil_a') o,
          (select array_agg(id) as ids from public.etapas where funil_id = :'copia') c),
  'as etapas da cópia são linhas novas');
select is((select count(*)::int from public.leads where funil_id = :'copia'), 0, 'cópia sem leads');
select is((select count(*)::int from public.negocios where funil_id = :'copia'), 0, 'cópia sem negócios');
select throws_ok(format('select public.duplicar_funil(%L, %L, %L)', :'conta_b', :'funil_a', 'X'),
  'P0002', 'funil_inexistente', 'funil de outra conta não é duplicado');

-- ---------------------------------------------------------------------------
-- Apagar o grupo zera só grupo_id
-- ---------------------------------------------------------------------------
delete from public.funil_grupos where id = :'g1';
select is((select grupo_id from public.funis where id = :'funil_a'), null, 'apagar o grupo deixa o funil sem grupo');
select is((select conta_id from public.funis where id = :'funil_a'), :'conta_a'::uuid, 'o funil continua na conta');

-- ---------------------------------------------------------------------------
-- RLS e permissões
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select is((select count(*)::int from public.funil_grupos), 1, 'admin A vê só os grupos da conta A');
select throws_ok($$insert into public.funil_grupos (conta_id, nome) values (public.minha_conta(), 'x')$$, '42501', null,
  'authenticated não cria grupo');
select throws_ok($$update public.funil_grupos set nome = 'x'$$, '42501', null, 'authenticated não renomeia grupo');
select throws_ok($$delete from public.funil_grupos$$, '42501', null, 'authenticated não apaga grupo');
select throws_ok($$update public.funis set posicao = 1$$, '42501', null, 'authenticated não muda funis');
select throws_ok($$select public.reordenar_funis(public.minha_conta(), array[]::uuid[])$$, '42501', null,
  'authenticated não chama reordenar_funis');
select throws_ok($$select public.duplicar_funil(public.minha_conta(), gen_random_uuid(), 'x')$$, '42501', null,
  'authenticated não chama duplicar_funil');
select throws_ok($$select public.reordenar_funil_grupos(public.minha_conta(), array[]::uuid[])$$, '42501', null,
  'authenticated não chama reordenar_funil_grupos');
select throws_ok($$select public.criar_funil(public.minha_conta(), 'x')$$, '42501', null,
  'authenticated não chama criar_funil');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select is((select array_agg(id) from public.funil_grupos), array[:'gb']::uuid[], 'conta B não lê grupo da conta A');

reset role;
set local role anon;
select throws_ok('select count(*) from public.funil_grupos', '42501', null, 'anon não lê grupos');

select * from finish();
rollback;
