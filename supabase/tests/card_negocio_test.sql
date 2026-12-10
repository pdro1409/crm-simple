begin;
create extension if not exists pgtap with schema extensions;
select plan(97);

-- ---------------------------------------------------------------------------
-- Setup: conta A com admin (a1), atendente a2 (acesso à conexão Vendas) e a3 (sem acesso). Conta B (b1).
-- Funil padrão (Vendas) e Pós-venda (Suporte).
-- ---------------------------------------------------------------------------
\set a1 '00000000-0000-0000-0000-0000000000a1'
\set a2 '00000000-0000-0000-0000-0000000000a2'
\set a3 '00000000-0000-0000-0000-0000000000a3'
\set b1 '00000000-0000-0000-0000-0000000000b1'
\set c1 '00000000-0000-0000-0000-00000000c001'
\set c2 '00000000-0000-0000-0000-00000000c002'
\set cb '00000000-0000-0000-0000-00000000c0b1'

insert into auth.users (id, email) values
  (:'a1', 'admin.card@example.test'),
  (:'a2', 'at2.card@example.test'),
  (:'a3', 'at3.card@example.test'),
  (:'b1', 'admin.b.card@example.test');
select public.criar_conta(:'a1', 'admin.card@example.test', 'Conta A', 'Admin A') as conta \gset
select public.criar_conta(:'b1', 'admin.b.card@example.test', 'Conta B', 'Admin B') as conta_b \gset
select id as cargo_atendente from public.cargos where conta_id = :'conta' and nome = 'Atendente' \gset
insert into public.membros (conta_id, usuario_id, cargo_id, nome, email) values
  (:'conta', :'a2', :'cargo_atendente', 'At 2', 'at2.card@example.test'),
  (:'conta', :'a3', :'cargo_atendente', 'At 3', 'at3.card@example.test');

select id as funil from public.funis where conta_id = :'conta' \gset
select id as novo from public.etapas where funil_id = :'funil' and posicao = 1 \gset
select public.criar_funil(:'conta', 'Pós-venda') as funil2 \gset
select id as novo2 from public.etapas where funil_id = :'funil2' and posicao = 1 \gset
select id as funil_b from public.funis where conta_id = :'conta_b' \gset

insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  (:'c1', :'conta', 'Vendas', 'https://evo.example.test', 'vendas', :'funil'),
  (:'c2', :'conta', 'Suporte', 'https://evo.example.test', 'suporte', :'funil2'),
  (:'cb', :'conta_b', 'B', 'https://evo.example.test', 'b', :'funil_b');
insert into public.usuario_conexoes (conta_id, usuario_id, conexao_id) values (:'conta', :'a2', :'c1');

-- ---------------------------------------------------------------------------
-- 1. Numeração por conta
-- ---------------------------------------------------------------------------
-- Lead 1 na Vendas (a2 vê); lead 2 só na Suporte (a2 não vê).
select * from public.registrar_mensagem_recebida(:'c1', '5511977770001', 'Ana', 'K1', false, 'texto', 'oi') \gset l1_
select * from public.registrar_mensagem_recebida(:'c2', '5511977770002', 'Bia', 'K2', false, 'texto', 'oi') \gset l2_
select * from public.registrar_mensagem_recebida(:'cb', '5511977770003', 'Caio', 'K3', false, 'texto', 'oi') \gset lb_
select id as n1 from public.negocios where lead_id = :'l1_lead_id' \gset
select id as n2 from public.negocios where lead_id = :'l2_lead_id' \gset
select id as nb from public.negocios where lead_id = :'lb_lead_id' \gset

select is((select numero from public.negocios where id = :'n1'), 1, 'primeiro negócio da conta é o #1');
select is((select numero from public.negocios where id = :'n2'), 2, 'segundo negócio da conta é o #2');
select is((select numero from public.negocios where id = :'nb'), 1, 'outra conta tem sequência própria');

-- Vários inserts no mesmo comando: números seguidos, distintos, ignorando o numero passado.
insert into public.negocios (conta_id, lead_id, funil_id, etapa_id, numero)
select :'conta', :'l1_lead_id', :'funil2', :'novo2', 999 from generate_series(1, 3);
select is(
  (select array_agg(numero order by numero) from public.negocios where lead_id = :'l1_lead_id' and funil_id = :'funil2'),
  array[3, 4, 5], 'inserts no mesmo comando ganham números seguidos e o numero passado é ignorado');
select is((select ultimo_negocio from public.conta_contadores where conta_id = :'conta'), 5, 'contador guarda o último número');

select id as n5 from public.negocios where conta_id = :'conta' and numero = 5 \gset
select public.excluir_negocio(:'conta', :'n5');
select public.criar_negocio(:'conta', :'l1_lead_id', :'novo2', null, null, 'manual', :'a1') as n6 \gset
select is((select numero from public.negocios where id = :'n6'), 6, 'número de negócio excluído não é reaproveitado');

select throws_ok(format('update public.negocios set numero = 1 where id = %L', :'n2'), '23505', null,
  'número único por conta');
select ok((select attnotnull from pg_attribute where attrelid = 'public.negocios'::regclass and attname = 'numero'),
  'numero é not null');
select throws_ok(format('update public.negocios set numero = 0 where id = %L', :'n2'), '23514', null,
  'numero 0 (default) nunca fica gravado');
select is(
  (select count(*)::int from public.contas c
    where coalesce((select max(n.numero) from public.negocios n where n.conta_id = c.id), 0)
          > coalesce((select k.ultimo_negocio from public.conta_contadores k where k.conta_id = c.id), 0)),
  0, 'nenhuma conta com número acima do contador (backfill e numeração coerentes)');

-- ---------------------------------------------------------------------------
-- 2. Produtos
-- ---------------------------------------------------------------------------
insert into public.produtos (conta_id, nome, preco) values (:'conta', 'Plano anual', 100) returning id as p1 \gset
insert into public.produtos (conta_id, nome, preco) values (:'conta', 'Setup', 50) returning id as p2 \gset
insert into public.produtos (conta_id, nome, preco) values (:'conta_b', 'Produto B', 10) returning id as pb \gset

select throws_ok(format($q$insert into public.produtos (conta_id, nome, preco) values (%L, ' plano ANUAL ', 1)$q$, :'conta'),
  '23505', null, 'nome de produto ativo não repete na conta (sem caixa nem espaços)');
select lives_ok(format($q$insert into public.produtos (conta_id, nome, preco) values (%L, 'Plano anual', 1)$q$, :'conta_b'),
  'mesmo nome em outra conta');
select throws_ok(format($q$insert into public.produtos (conta_id, nome, preco) values (%L, '  ', 1)$q$, :'conta'),
  '23514', null, 'nome vazio recusado');
select throws_ok(format($q$insert into public.produtos (conta_id, nome, preco) values (%L, 'Neg', -1)$q$, :'conta'),
  '23514', null, 'preço negativo recusado');
select throws_ok(format($q$insert into public.produtos (conta_id, nome, preco) values (%L, %L, 1)$q$, :'conta', repeat('x', 121)),
  '23514', null, 'nome acima de 120 recusado');

-- ---------------------------------------------------------------------------
-- 3. Itens e soma
-- ---------------------------------------------------------------------------
select is((select valor_manual from public.negocios where id = :'n1'), false, 'negócio de entrada nasce automático');
select public.criar_negocio(:'conta', :'l1_lead_id', :'novo', 'Com valor', 30, 'manual', :'a1') as nv \gset
select is((select valor_manual from public.negocios where id = :'nv'), true, 'negócio criado com valor nasce manual');

insert into public.negocio_itens (conta_id, negocio_id, produto_id, quantidade, preco)
values (:'conta', :'n1', :'p1', 2, 100) returning id as i1 \gset
select is((select valor from public.negocios where id = :'n1'), 200.00, 'automático: valor = soma dos itens');
insert into public.negocio_itens (conta_id, negocio_id, produto_id, quantidade, preco)
values (:'conta', :'n1', :'p2', 1, 45) returning id as i2 \gset
select is((select valor from public.negocios where id = :'n1'), 245.00, 'incluir item soma');
update public.negocio_itens set quantidade = 3, preco = 90 where id = :'i1';
select is((select valor from public.negocios where id = :'n1'), 315.00, 'alterar item recalcula');
delete from public.negocio_itens where id = :'i2';
select is((select valor from public.negocios where id = :'n1'), 270.00, 'remover item recalcula');
delete from public.negocio_itens where id = :'i1';
select is((select valor from public.negocios where id = :'n1'), 270.00, 'remover o último item: valor fica como está');
select is((select valor_manual from public.negocios where id = :'n1'), false, 'e continua automático');

-- Manual: a soma não sobrescreve.
insert into public.negocio_itens (conta_id, negocio_id, produto_id, quantidade, preco)
values (:'conta', :'nv', :'p1', 1, 100) returning id as i3 \gset
select is((select valor from public.negocios where id = :'nv'), 30.00, 'manual: incluir item não mexe no valor');
update public.negocio_itens set quantidade = 2 where id = :'i3';
select is((select valor from public.negocios where id = :'nv'), 30.00, 'manual: alterar item não mexe no valor');
select is(public.usar_soma_negocio(:'conta', :'nv'), 200.00, 'usar_soma_negocio devolve a soma');
select ok((select valor = 200 and not valor_manual from public.negocios where id = :'nv'), 'usar soma: volta a automático');
insert into public.negocio_itens (conta_id, negocio_id, produto_id, quantidade, preco) values (:'conta', :'nv', :'p2', 1, 50);
select is((select valor from public.negocios where id = :'nv'), 250.00, 'depois de usar soma, itens voltam a valer');

select throws_ok(format('select public.usar_soma_negocio(%L, %L)', :'conta', :'n2'), '55000', 'sem_itens',
  'usar soma sem itens: sem_itens');
select throws_ok(format('select public.usar_soma_negocio(%L, %L)', :'conta_b', :'nv'), 'P0002', 'negocio_inexistente',
  'usar soma confere a conta');

select throws_ok(format('insert into public.negocio_itens (conta_id, negocio_id, produto_id, quantidade, preco) values (%L, %L, %L, 1, 1)',
  :'conta', :'nv', :'p1'), '23505', null, 'produto não repete no mesmo negócio');
select throws_ok(format('insert into public.negocio_itens (conta_id, negocio_id, produto_id, quantidade, preco) values (%L, %L, %L, 1, 1)',
  :'conta', :'n2', :'pb'), '23503', null, 'produto de outra conta recusado');
select throws_ok(format('insert into public.negocio_itens (conta_id, negocio_id, produto_id, quantidade, preco) values (%L, %L, %L, 1, 1)',
  :'conta_b', :'n2', :'pb'), '23503', null, 'item com conta diferente da do negócio recusado');
select throws_ok(format('insert into public.negocio_itens (conta_id, negocio_id, produto_id, quantidade, preco) values (%L, %L, %L, 0, 1)',
  :'conta', :'n2', :'p1'), '23514', null, 'quantidade 0 recusada');
select throws_ok(format('insert into public.negocio_itens (conta_id, negocio_id, produto_id, quantidade, preco) values (%L, %L, %L, 100000, 1)',
  :'conta', :'n2', :'p1'), '23514', null, 'quantidade acima de 99999 recusada');
select throws_ok(format('insert into public.negocio_itens (conta_id, negocio_id, produto_id, quantidade, preco) values (%L, %L, %L, 1, -1)',
  :'conta', :'n2', :'p1'), '23514', null, 'preço negativo no item recusado');

-- Produto em uso não se apaga; arquivado continua nos itens e libera o nome.
select throws_ok(format('delete from public.produtos where id = %L', :'p1'), '23503', null, 'produto em uso não se apaga');
update public.produtos set arquivado_em = now(), preco = 999 where id = :'p1';
select is((select count(*)::int from public.negocio_itens where produto_id = :'p1'), 1, 'arquivado continua nos itens');
select is((select preco from public.negocio_itens where id = :'i3'), 100.00, 'mudar preço do produto não mexe no item');
select lives_ok(format($q$insert into public.produtos (conta_id, nome, preco) values (%L, 'Plano anual', 1)$q$, :'conta'),
  'nome de produto arquivado pode ser reusado');
insert into public.produtos (conta_id, nome, preco) values (:'conta', 'Avulso', 5) returning id as p3 \gset
select lives_ok(format('delete from public.produtos where id = %L', :'p3'), 'produto sem itens se apaga');

-- ---------------------------------------------------------------------------
-- 4. Atividades
-- ---------------------------------------------------------------------------
insert into public.negocio_atividades (conta_id, negocio_id, titulo, vence_em, responsavel_id, criado_por)
values (:'conta', :'n1', 'Ligar', now() + interval '1 day', :'a3', :'a1') returning id as at1 \gset
insert into public.negocio_atividades (conta_id, negocio_id, titulo, vence_em, responsavel_id)
values (:'conta', :'n2', 'Visita', now() + interval '2 days', :'a1');
select throws_ok(format('insert into public.negocio_atividades (conta_id, negocio_id, titulo, vence_em, responsavel_id) values (%L, %L, %L, now(), %L)',
  :'conta', :'n1', 'X', :'b1'), '23503', null, 'responsável de outra conta recusado');
select throws_ok(format('insert into public.negocio_atividades (conta_id, negocio_id, titulo, vence_em) values (%L, %L, %L, now())',
  :'conta', :'n1', '  '), '23514', null, 'título vazio recusado');
select throws_ok(format('insert into public.negocio_atividades (conta_id, negocio_id, titulo, vence_em) values (%L, %L, %L, now())',
  :'conta', :'n1', repeat('x', 201)), '23514', null, 'título acima de 200 recusado');
select throws_ok(format('insert into public.negocio_atividades (conta_id, negocio_id, titulo, vence_em) values (%L, %L, %L, null)',
  :'conta', :'n1', 'Sem data'), '23502', null, 'vencimento obrigatório');
select throws_ok(format('insert into public.negocio_atividades (conta_id, negocio_id, titulo, vence_em) values (%L, %L, %L, now())',
  :'conta_b', :'n1', 'X'), '23503', null, 'atividade com conta diferente da do negócio recusada');
delete from public.usuario_conexoes where usuario_id = :'a3';
delete from public.membros where conta_id = :'conta' and usuario_id = :'a3';
select ok((select responsavel_id is null and titulo = 'Ligar' from public.negocio_atividades where id = :'at1'),
  'membro removido: atividade fica sem responsável');
insert into public.membros (conta_id, usuario_id, cargo_id, nome, email) values
  (:'conta', :'a3', :'cargo_atendente', 'At 3', 'at3.card@example.test');

-- ---------------------------------------------------------------------------
-- 5. Campos adicionais
-- ---------------------------------------------------------------------------
insert into public.funil_campos (conta_id, funil_id, nome, tipo, opcoes, posicao)
values (:'conta', :'funil', 'Origem', 'lista', array['Site', 'Indicação'], 0) returning id as cp1 \gset
insert into public.funil_campos (conta_id, funil_id, nome, tipo, posicao)
values (:'conta', :'funil', 'Observação', 'texto', 1) returning id as cp2 \gset
insert into public.funil_campos (conta_id, funil_id, nome, tipo)
values (:'conta', :'funil2', 'Contrato', 'sim_nao') returning id as cp3 \gset
insert into public.funil_campos (conta_id, funil_id, nome, tipo)
values (:'conta_b', :'funil_b', 'Campo B', 'numero') returning id as cpb \gset

select throws_ok(format($q$insert into public.funil_campos (conta_id, funil_id, nome, tipo) values (%L, %L, ' ORIGEM', 'texto')$q$,
  :'conta', :'funil'), '23505', null, 'nome de campo não repete no funil');
select lives_ok(format($q$insert into public.funil_campos (conta_id, funil_id, nome, tipo) values (%L, %L, 'Origem', 'data')$q$,
  :'conta', :'funil2'), 'mesmo nome em outro funil');
select throws_ok(format($q$insert into public.funil_campos (conta_id, funil_id, nome, tipo) values (%L, %L, 'X', 'cor')$q$,
  :'conta', :'funil'), '23514', null, 'tipo fora da lista recusado');
select throws_ok(format($q$insert into public.funil_campos (conta_id, funil_id, nome, tipo) values (%L, %L, 'X', 'lista')$q$,
  :'conta', :'funil'), '23514', null, 'lista sem opções recusada');
select throws_ok(format($q$insert into public.funil_campos (conta_id, funil_id, nome, tipo, opcoes) values (%L, %L, 'X', 'lista', '{}')$q$,
  :'conta', :'funil'), '23514', null, 'lista com opções vazias recusada');
select throws_ok(format($q$insert into public.funil_campos (conta_id, funil_id, nome, tipo, opcoes) values (%L, %L, 'X', 'texto', array['a'])$q$,
  :'conta', :'funil'), '23514', null, 'campo que não é lista não tem opções');
select throws_ok(format($q$insert into public.funil_campos (conta_id, funil_id, nome, tipo, opcoes) values (%L, %L, 'X', 'lista', array['a', 'a'])$q$,
  :'conta', :'funil'), '23514', null, 'opção repetida recusada');
select throws_ok(format($q$insert into public.funil_campos (conta_id, funil_id, nome, tipo, opcoes) values (%L, %L, 'X', 'lista', array['a', ' '])$q$,
  :'conta', :'funil'), '23514', null, 'opção vazia recusada');
select throws_ok(format($q$insert into public.funil_campos (conta_id, funil_id, nome, tipo, opcoes) values (%L, %L, 'X', 'lista', array['a', null])$q$,
  :'conta', :'funil'), '23514', null, 'opção nula recusada');
select throws_ok(format($q$insert into public.funil_campos (conta_id, funil_id, nome, tipo, opcoes) values (%L, %L, 'X', 'lista', array[%L])$q$,
  :'conta', :'funil', repeat('x', 61)), '23514', null, 'opção acima de 60 recusada');
select throws_ok(format($q$insert into public.funil_campos (conta_id, funil_id, nome, tipo, opcoes) values (%L, %L, 'X', 'lista', (select array_agg(g::text) from generate_series(1, 51) g))$q$,
  :'conta', :'funil'), '23514', null, 'mais de 50 opções recusadas');
select lives_ok(format($q$insert into public.funil_campos (conta_id, funil_id, nome, tipo, opcoes) values (%L, %L, 'Cinquenta', 'lista', (select array_agg(g::text) from generate_series(1, 50) g))$q$,
  :'conta', :'funil'), '50 opções aceitas');
select throws_ok(format($q$insert into public.funil_campos (conta_id, funil_id, nome, tipo) values (%L, %L, 'X', 'texto')$q$,
  :'conta_b', :'funil'), '23503', null, 'campo com conta diferente da do funil recusado');

insert into public.negocio_campo_valores (conta_id, negocio_id, campo_id, valor) values
  (:'conta', :'n1', :'cp1', '"Site"'),
  (:'conta', :'n1', :'cp2', '"anotação"'),
  (:'conta', :'n2', :'cp3', 'true');
select throws_ok(format($q$insert into public.negocio_campo_valores (conta_id, negocio_id, campo_id, valor) values (%L, %L, %L, '{"a": 1}')$q$,
  :'conta', :'nv', :'cp2'), '23514', null, 'valor precisa ser escalar');
select throws_ok(format($q$insert into public.negocio_campo_valores (conta_id, negocio_id, campo_id, valor) values (%L, %L, %L, 'null')$q$,
  :'conta', :'nv', :'cp2'), '23514', null, 'valor null em JSON recusado');
select throws_ok(format($q$insert into public.negocio_campo_valores (conta_id, negocio_id, campo_id, valor) values (%L, %L, %L, '1')$q$,
  :'conta', :'nv', :'cpb'), '23503', null, 'campo de outra conta recusado');
select throws_ok(format($q$insert into public.negocio_campo_valores (conta_id, negocio_id, campo_id, valor) values (%L, %L, %L, '1')$q$,
  :'conta_b', :'nv', :'cpb'), '23503', null, 'valor com conta diferente da do negócio recusado');

-- Mudar de funil guarda os valores do funil anterior.
select public.mover_negocio(:'conta', :'n1', :'novo2', 'manual', :'a1');
select is((select count(*)::int from public.negocio_campo_valores where negocio_id = :'n1'), 2,
  'negócio que muda de funil mantém os valores do funil anterior');

-- Cascatas: excluir campo apaga os valores; excluir funil apaga campos e valores.
delete from public.funil_campos where id = :'cp2';
select is((select count(*)::int from public.negocio_campo_valores where campo_id = :'cp2'), 0, 'excluir campo apaga os valores');
select public.criar_funil(:'conta', 'Temporário') as funil3 \gset
insert into public.funil_campos (conta_id, funil_id, nome, tipo) values (:'conta', :'funil3', 'T', 'texto');
delete from public.funis where id = :'funil3';
select is((select count(*)::int from public.funil_campos where funil_id = :'funil3'), 0, 'excluir funil apaga os campos');

-- ---------------------------------------------------------------------------
-- 6. RLS
-- ---------------------------------------------------------------------------
-- n1: lead 1 (Vendas, a2 vê). n2: lead 2 (Suporte, a2 não vê). Item e atividade em cada.
insert into public.negocio_itens (conta_id, negocio_id, produto_id, quantidade, preco) values
  (:'conta', :'n1', :'p2', 1, 50),
  (:'conta', :'n2', :'p2', 1, 50);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select is((select count(*)::int from public.negocio_itens), 4, 'admin vê todos os itens da conta');
select is((select count(*)::int from public.negocio_atividades), 2, 'admin vê todas as atividades da conta');
select is((select count(*)::int from public.negocio_campo_valores), 2, 'admin vê todos os valores da conta');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select is((select count(*)::int from public.produtos), 3, 'atendente vê o catálogo de produtos da conta (com arquivados)');
select is((select count(*)::int from public.funil_campos), 4, 'atendente vê os campos de todos os funis da conta');
select is((select array_agg(distinct negocio_id) from public.negocio_itens where negocio_id in (:'n1', :'n2')),
  array[:'n1'::uuid], 'atendente vê itens só do negócio visível');
select is((select count(*)::int from public.negocio_atividades where negocio_id = :'n2'), 0,
  'atendente não vê atividade de negócio invisível');
select is((select count(*)::int from public.negocio_atividades where negocio_id = :'n1'), 1, 'atendente vê atividade do negócio visível');
select is((select count(*)::int from public.negocio_campo_valores where negocio_id = :'n2'), 0,
  'atendente não vê valores de negócio invisível');
select is((select count(*)::int from public.negocio_campo_valores where negocio_id = :'n1'), 1, 'atendente vê valores do negócio visível');
select is((select numero from public.negocios where id = :'n1'), 1, 'front lê o número do negócio');
select throws_ok('select * from public.conta_contadores', '42501', null, 'front não lê o contador');
select throws_ok(format($q$insert into public.produtos (conta_id, nome, preco) values (%L, 'Front', 1)$q$, :'conta'),
  '42501', null, 'front não cria produto');
select throws_ok($$update public.negocio_itens set quantidade = 9$$, '42501', null, 'front não altera item');
select throws_ok($$delete from public.negocio_atividades$$, '42501', null, 'front não apaga atividade');
select throws_ok($$delete from public.negocio_campo_valores$$, '42501', null, 'front não apaga valor de campo');
select throws_ok($$update public.funil_campos set nome = 'x'$$, '42501', null, 'front não altera campo');
select throws_ok(format('select public.usar_soma_negocio(%L, %L)', :'conta', :'nv'), '42501', null,
  'authenticated não executa usar_soma_negocio');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
select is((select count(*)::int from public.negocio_itens) + (select count(*)::int from public.negocio_atividades)
          + (select count(*)::int from public.negocio_campo_valores), 0,
  'atendente sem acesso não vê itens, atividades nem valores');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select is((select array_agg(nome order by nome) from public.produtos), array['Plano anual', 'Produto B'],
  'outra conta vê só os próprios produtos');
select is((select count(*)::int from public.funil_campos), 1, 'outra conta vê só os próprios campos');
select is((select count(*)::int from public.negocio_itens), 0, 'outra conta não vê itens');
reset role;

select ok(not has_table_privilege('service_role', 'public.conta_contadores', 'select'), 'nem service_role lê o contador');

-- ---------------------------------------------------------------------------
-- 7. Cascatas de negócio e lead
-- ---------------------------------------------------------------------------
select public.excluir_negocio(:'conta', :'n2');
select is((select count(*)::int from public.negocio_itens where negocio_id = :'n2')
          + (select count(*)::int from public.negocio_atividades where negocio_id = :'n2')
          + (select count(*)::int from public.negocio_campo_valores where negocio_id = :'n2'), 0,
  'excluir negócio apaga itens, atividades e valores');
select public.excluir_lead(:'conta', :'l1_lead_id',
  (select array_agg(id) from public.conversas where lead_id = :'l1_lead_id'));
select is((select count(*)::int from public.negocio_itens where conta_id = :'conta')
          + (select count(*)::int from public.negocio_atividades where conta_id = :'conta')
          + (select count(*)::int from public.negocio_campo_valores where conta_id = :'conta'), 0,
  'excluir lead apaga itens, atividades e valores dos negócios dele');
select is((select count(*)::int from public.produtos where id = :'p1'), 1, 'produtos ficam quando o lead sai');

-- ---------------------------------------------------------------------------
-- 8. Catálogo de cargos e Realtime
-- ---------------------------------------------------------------------------
select lives_ok(format($q$select public.salvar_cargo(%L, null, 'Comercial', array['produtos.gerenciar'])$q$, :'conta'),
  'produtos.gerenciar aceita no catálogo');
select is((select count(*)::int from public.cargo_permissoes cp join public.cargos g on g.id = cp.cargo_id
            where cp.chave = 'produtos.gerenciar' and g.nome <> 'Comercial'), 0,
  'cargos padrão não ganham produtos.gerenciar');
select is(
  (select array_agg(tablename::text order by tablename) from pg_publication_tables
    where pubname = 'supabase_realtime'
      and tablename in ('produtos', 'negocio_itens', 'negocio_atividades', 'funil_campos', 'negocio_campo_valores', 'conta_contadores')),
  array['funil_campos', 'negocio_atividades', 'negocio_campo_valores', 'negocio_itens', 'produtos'],
  'tabelas novas no Realtime (menos o contador)');

-- Exclusão da conta com produto em uso: a FK de itens → produtos é no action (checada no fim do comando, depois das
-- cascatas), então a ordem dos triggers de cascata não importa.
insert into public.negocio_itens (conta_id, negocio_id, produto_id, quantidade, preco) values (:'conta_b', :'nb', :'pb', 1, 10);
select lives_ok(format('delete from public.contas where id = %L', :'conta_b'), 'excluir conta com produto em uso funciona');

select * from finish();
rollback;
