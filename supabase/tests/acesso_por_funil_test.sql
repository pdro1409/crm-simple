begin;
create extension if not exists pgtap with schema extensions;
select plan(89);

-- Conta A: admin (0a1) e pessoas com cargos de alcance diferente. Conta B: admin (0b1).
--   0a2 "Todos"      : alcance todos/todos (o padrão)
--   0a3 "Restrito"   : funis proprios, leads todos; está no funil F1
--   0a4 "Restrito"   : sem funil nenhum
--   0a5 "Dos funis"  : funis proprios, leads funis; está no F1
--   0a6 "Só meus"    : funis todos, leads meus; atendente principal do lead 3
--   0a7 "Gestor"     : funis proprios + funis.gerenciar; sem funil
--   0a8 "Restrito"   : sem funil e sem conexão (não vê conversa nenhuma)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000a01', 'admin.af@example.test'),
  ('00000000-0000-0000-0000-000000000a02', 'todos.af@example.test'),
  ('00000000-0000-0000-0000-000000000a03', 'restrito.af@example.test'),
  ('00000000-0000-0000-0000-000000000a04', 'semfunil.af@example.test'),
  ('00000000-0000-0000-0000-000000000a05', 'dosfunis.af@example.test'),
  ('00000000-0000-0000-0000-000000000a06', 'meus.af@example.test'),
  ('00000000-0000-0000-0000-000000000a07', 'gestor.af@example.test'),
  ('00000000-0000-0000-0000-000000000a08', 'semconexao.af@example.test'),
  ('00000000-0000-0000-0000-000000000b01', 'admin.bf@example.test');

select public.criar_conta('00000000-0000-0000-0000-000000000a01', 'admin.af@example.test', 'Conta AF', 'Admin AF') as conta_a \gset
select public.criar_conta('00000000-0000-0000-0000-000000000b01', 'admin.bf@example.test', 'Conta BF', 'Admin BF') as conta_b \gset

\set chaves '''{mensagens.ver,mensagens.enviar,funil.ver,funil.mover,negocios.editar,leads.ver,leads.editar}''::text[]'
select public.salvar_cargo(:'conta_a', null, 'Todos', :chaves) as cargo_todos \gset
select public.salvar_cargo(:'conta_a', null, 'Restrito', :chaves, 'proprios', 'todos') as cargo_restrito \gset
select public.salvar_cargo(:'conta_a', null, 'Dos funis', :chaves, 'proprios', 'funis') as cargo_dos_funis \gset
select public.salvar_cargo(:'conta_a', null, 'Só meus', :chaves, 'todos', 'meus') as cargo_meus \gset
select public.salvar_cargo(:'conta_a', null, 'Gestor', array['funil.ver', 'funis.gerenciar'], 'proprios', 'todos') as cargo_gestor \gset

insert into public.membros (conta_id, usuario_id, cargo_id, nome, email) values
  (:'conta_a', '00000000-0000-0000-0000-000000000a02', :'cargo_todos', 'Todos', 'todos.af@example.test'),
  (:'conta_a', '00000000-0000-0000-0000-000000000a03', :'cargo_restrito', 'Restrito', 'restrito.af@example.test'),
  (:'conta_a', '00000000-0000-0000-0000-000000000a04', :'cargo_restrito', 'Sem funil', 'semfunil.af@example.test'),
  (:'conta_a', '00000000-0000-0000-0000-000000000a05', :'cargo_dos_funis', 'Dos funis', 'dosfunis.af@example.test'),
  (:'conta_a', '00000000-0000-0000-0000-000000000a06', :'cargo_meus', 'Só meus', 'meus.af@example.test'),
  (:'conta_a', '00000000-0000-0000-0000-000000000a07', :'cargo_gestor', 'Gestor', 'gestor.af@example.test'),
  (:'conta_a', '00000000-0000-0000-0000-000000000a08', :'cargo_restrito', 'Sem conexão', 'semconexao.af@example.test');

-- Funis: F1 (padrão, entrada da conexão), F2 (negócios dos leads 2 e 3) e F3 (vazio).
select id as f1 from public.funis where conta_id = :'conta_a' \gset
select public.criar_funil(:'conta_a', 'Pós-venda') as f2 \gset
select public.criar_funil(:'conta_a', 'Vazio') as f3 \gset
select id as f_b from public.funis where conta_id = :'conta_b' \gset

insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  ('00000000-0000-0000-0000-00000000ca01', :'conta_a', 'Vendas', 'https://evo-af.example.test', 'vendas-af', :'f1');
insert into public.usuario_conexoes (conta_id, usuario_id, conexao_id)
select :'conta_a', u::uuid, '00000000-0000-0000-0000-00000000ca01'
  from unnest(array[
    '00000000-0000-0000-0000-000000000a02', '00000000-0000-0000-0000-000000000a03',
    '00000000-0000-0000-0000-000000000a04', '00000000-0000-0000-0000-000000000a05',
    '00000000-0000-0000-0000-000000000a06', '00000000-0000-0000-0000-000000000a07'
  ]) u;

-- Três leads com conversa sem responsável na conexão (todos acima veem as três conversas). A entrada cria um negócio
-- no F1 para cada um. Depois:
--   lead 1: negócio só no F1 (valor 10)
--   lead 2: negócio movido para o F2 (só no F2)
--   lead 3: negócio no F1 (valor 100) e outro no F2 (valor 50); atendente principal = 0a6
select conversa_id as conv1, lead_id as lead1 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000ca01', '5511987650001', 'Lead 1', 'AF1', false, 'texto', 'oi') \gset
select conversa_id as conv2, lead_id as lead2 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000ca01', '5511987650002', 'Lead 2', 'AF2', false, 'texto', 'oi') \gset
select conversa_id as conv3, lead_id as lead3 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000ca01', '5511987650003', 'Lead 3', 'AF3', false, 'texto', 'oi') \gset
select id as n1 from public.negocios where lead_id = :'lead1' \gset
select id as n2 from public.negocios where lead_id = :'lead2' \gset
select id as n3_f1 from public.negocios where lead_id = :'lead3' \gset
select public.mover_negocio(:'conta_a', :'n2', public.etapa_entrada(:'f2'), 'manual', null);
select public.criar_negocio(:'conta_a', :'lead3', public.etapa_entrada(:'f2'), null, 50, 'manual', null) as n3_f2 \gset
update public.negocios set valor = 10 where id = :'n1';
update public.negocios set valor = 100 where id = :'n3_f1';
update public.leads set responsavel_id = '00000000-0000-0000-0000-000000000a06' where id = :'lead3';
insert into public.tags (id, conta_id, nome, cor) values ('00000000-0000-0000-0000-00000000aa01', :'conta_a', 'VIP', 'azul');
insert into public.lead_tags (conta_id, lead_id, tag_id) values (:'conta_a', :'lead2', '00000000-0000-0000-0000-00000000aa01');

insert into public.funil_membros (conta_id, funil_id, usuario_id) values
  (:'conta_a', :'f1', '00000000-0000-0000-0000-000000000a03'),
  (:'conta_a', :'f1', '00000000-0000-0000-0000-000000000a05');

-- ---------------------------------------------------------------------------
-- Estrutura
-- ---------------------------------------------------------------------------
select has_table('public', 'funil_membros', 'tabela funil_membros existe');
select has_index('public', 'funil_membros', 'funil_membros_usuario_idx', 'índice (usuario_id, funil_id)');
select has_table('public', 'alcance_sinais', 'tabela alcance_sinais existe');
select col_default_is('public', 'cargos', 'alcance_funis', 'todos', 'alcance_funis padrão = todos');
select col_default_is('public', 'cargos', 'alcance_leads', 'todos', 'alcance_leads padrão = todos');
select is(
  (select count(*)::int from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'funil_membros'),
  0, 'funil_membros fora do Realtime');
select is(
  (select count(*)::int from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'alcance_sinais'),
  1, 'alcance_sinais no Realtime');
select is(
  (select array_agg(distinct provolatile::text) from pg_proc
    where pronamespace = 'public'::regnamespace
      and proname in ('alcance_do_membro', 'meu_alcance', 'meus_funis', 'vejo_estrutura_dos_funis', 'dashboard')),
  array['s'], 'funções de alcance e o dashboard são stable');
select is(
  (select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and proname = 'dashboard'),
  1, 'uma assinatura só do dashboard');

-- Cargos que já existem (padrão da conta) mantêm o comportamento de antes.
select is(
  (select array_agg(distinct alcance_funis || '/' || alcance_leads) from public.cargos
    where conta_id = :'conta_b'),
  array['todos/todos'], 'cargos padrão ficam com todos/todos');

-- ---------------------------------------------------------------------------
-- salvar_cargo e travas
-- ---------------------------------------------------------------------------
select is((select alcance_funis || '/' || alcance_leads from public.cargos where id = :'cargo_dos_funis'),
  'proprios/funis', 'salvar_cargo grava o alcance no cargo novo');
select public.salvar_cargo(:'conta_a', :'cargo_dos_funis', 'Dos funis', :chaves);
select is((select alcance_funis || '/' || alcance_leads from public.cargos where id = :'cargo_dos_funis'),
  'proprios/funis', 'alcance null mantém o atual');
select throws_ok(format('select public.salvar_cargo(%L, null, %L, %L::text[], %L, null)', :'conta_a', 'X', '{}', 'alguns'),
  '22023', 'alcance_invalido', 'alcance de funis inválido é recusado');
select throws_ok(format('select public.salvar_cargo(%L, null, %L, %L::text[], null, %L)', :'conta_a', 'X', '{}', 'nenhum'),
  '22023', 'alcance_invalido', 'alcance de leads inválido é recusado');
select throws_ok(format('update public.cargos set alcance_funis = %L where conta_id = %L and sistema', 'proprios', :'conta_a'),
  '23514', null, 'o Administrador não fica restrito');

select throws_ok(format('insert into public.funil_membros (conta_id, funil_id, usuario_id) values (%L, %L, %L)',
  :'conta_a', :'f_b', '00000000-0000-0000-0000-000000000a02'), '23503', null, 'funil de outra conta é recusado');
select throws_ok(format('insert into public.funil_membros (conta_id, funil_id, usuario_id) values (%L, %L, %L)',
  :'conta_a', :'f1', '00000000-0000-0000-0000-000000000b01'), '23503', null, 'pessoa de outra conta é recusada');

-- Sinal: entrar num funil escreve a linha da pessoa.
select is(
  (select array_agg(usuario_id order by usuario_id) from public.alcance_sinais where conta_id = :'conta_a'),
  array['00000000-0000-0000-0000-000000000a03', '00000000-0000-0000-0000-000000000a05']::uuid[],
  'entrar no funil escreve o sinal de cada pessoa');

-- ---------------------------------------------------------------------------
-- Alcance (service role)
-- ---------------------------------------------------------------------------
select is((select row(leads, todos_funis, funil_ids)::text from public.alcance_do_membro('00000000-0000-0000-0000-000000000a01')),
  row('todos', true, array[:'f1', :'f2', :'f3']::uuid[])::text, 'admin: todos os leads e todos os funis');
select is((select row(leads, todos_funis, funil_ids)::text from public.alcance_do_membro('00000000-0000-0000-0000-000000000a03')),
  row('todos', false, array[:'f1']::uuid[])::text, 'restrito: só os funis em que está');
select is((select funil_ids from public.alcance_do_membro('00000000-0000-0000-0000-000000000a04')),
  '{}'::uuid[], 'restrito sem funil: nenhum funil no alcance');
select is((select leads from public.alcance_do_membro('00000000-0000-0000-0000-000000000a05')), 'funis', 'leads dos funis');
select is((select row(leads, todos_funis)::text from public.alcance_do_membro('00000000-0000-0000-0000-000000000a06')),
  row('meus', true)::text, 'só meus leads, todos os funis');

-- ---------------------------------------------------------------------------
-- Dashboard com o alcance (service role): negócios abertos 10 (lead 1, F1), 0 (lead 2, F2), 100 (lead 3, F1),
-- 50 (lead 3, F2).
-- ---------------------------------------------------------------------------
select is(
  (public.dashboard(:'conta_a', now() - interval '1 day', now() + interval '1 day', null) -> 'numeros' -> 'em_aberto'),
  '{"quantidade": 4, "valor": 160}'::jsonb, 'dashboard sem alcance: os quatro negócios');
select is(
  (public.dashboard(:'conta_a', now() - interval '1 day', now() + interval '1 day', null, array[:'f1']::uuid[])
    -> 'numeros' -> 'em_aberto'),
  '{"quantidade": 2, "valor": 110}'::jsonb, 'dashboard com alcance F1: só os negócios do F1');
select is(
  (public.dashboard(:'conta_a', now() - interval '1 day', now() + interval '1 day', null, array[:'f2']::uuid[])
    -> 'funil_agora' ->> 'funil_id'),
  :'f2', 'dashboard com alcance F2: "funil agora" é o primeiro do alcance');
select is(
  (public.dashboard(:'conta_a', now() - interval '1 day', now() + interval '1 day', null, '{}'::uuid[])
    -> 'numeros' -> 'em_aberto'),
  '{"quantidade": 0, "valor": 0}'::jsonb, 'dashboard com alcance vazio: nenhum negócio');
select is(
  (public.dashboard(:'conta_a', now() - interval '1 day', now() + interval '1 day', null, '{}'::uuid[]) -> 'funil_agora'),
  'null'::jsonb, 'dashboard com alcance vazio: sem "funil agora"');
select throws_ok(
  format('select public.dashboard(%L, now() - interval %L, now(), %L, %L::uuid[])', :'conta_a', '1 day', :'f2', array[:'f1']),
  '22023', 'funil_invalido', 'dashboard: funil escolhido fora do alcance é recusado');

-- ---------------------------------------------------------------------------
-- RLS como cada pessoa
-- ---------------------------------------------------------------------------
set local role authenticated;

-- Admin
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000a01","role":"authenticated"}', true);
select is((select array_agg(id order by posicao) from public.funis), array[:'f1', :'f2', :'f3']::uuid[], 'admin lê todos os funis');
select is((select count(*)::int from public.etapas), 12, 'admin lê as etapas dos três funis');
select is((select array_agg(id order by posicao) from public.meus_funis() id join public.funis f using (id)),
  array[:'f1', :'f2', :'f3']::uuid[], 'admin: meus_funis = todos');
select is((select count(*)::int from public.negocios), 4, 'admin lê os quatro negócios');
select is((select count(*)::int from public.funil_membros), 2, 'admin lê as pessoas dos funis da conta');
select is((select count(*)::int from public.alcance_sinais), 0, 'admin não lê o sinal dos outros');

-- Cargo "todos"
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000a02","role":"authenticated"}', true);
select is((select count(*)::int from public.funis), 3, 'cargo todos lê todos os funis');
select is((select count(*)::int from public.etapas), 12, 'cargo todos lê todas as etapas');
select is((select row(leads, todos_funis)::text from public.meu_alcance()), row('todos', true)::text, 'meu_alcance: todos');
select is((select count(*)::int from public.negocios), 4, 'cargo todos lê os negócios dos leads das conversas');

-- Restrito, no F1: lista só o F1; lê o F2 só porque tem negócio de lead com conversa visível; F3 fica de fora.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000a03","role":"authenticated"}', true);
select is((select array_agg(x) from public.meus_funis() x), array[:'f1']::uuid[], 'restrito: meus_funis = F1');
select is((select funil_ids from public.meu_alcance()), array[:'f1']::uuid[], 'restrito: meu_alcance lista o F1');
select is((select array_agg(id order by posicao) from public.funis), array[:'f1', :'f2']::uuid[],
  'restrito lê o F1 e o funil dos negócios das suas conversas (F2), não o F3');
select is((select count(*)::int from public.etapas where funil_id = :'f3'), 0, 'restrito não lê etapas do F3');
select is((select count(*)::int from public.alcance_sinais), 1, 'restrito lê só o próprio sinal');
-- Ficha via conversa: lead 2 (negócio no F2, fora do alcance) continua legível, com negócio, etapa e tags.
select is((select nome from public.leads where id = :'lead2'), 'Lead 2', 'ficha via conversa: lê o lead fora do alcance');
select is((select e.nome from public.negocios n join public.etapas e on e.id = n.etapa_id where n.lead_id = :'lead2'), 'Novo',
  'ficha via conversa: lê o negócio e a etapa do lead');
select is((select count(*)::int from public.lead_tags where lead_id = :'lead2'), 1, 'ficha via conversa: lê as tags do lead');
-- RLS de negocios não muda (a ficha mostra todos os negócios do lead); a listagem filtra pelo alcance, como o front.
select is((select count(*)::int from public.negocios), 4, 'restrito lê pela RLS os negócios das conversas');
select is(
  (select array_agg(n.id order by n.valor) from public.negocios n
    where n.funil_id = any ((select funil_ids from public.meu_alcance())::uuid[])),
  array[:'n1', :'n3_f1']::uuid[], 'listagem do restrito (quadro, tabela, contagens): só os negócios do F1');
-- lead_totais segue a RLS de negocios: a ficha do lead 3 soma os dois negócios.
select is((select em_aberto from public.lead_totais where lead_id = :'lead3'), 150.00::numeric(14, 2),
  'lead_totais: a ficha soma os negócios visíveis do lead (F1 e F2)');
select is((select count(*)::int from public.lead_totais), 3, 'lead_totais: uma linha por lead visível');
-- Lista de conversas: o join com lead e negócio (chip de etapa) não perde linha.
select is(
  (select count(distinct c.id)::int from public.conversas c
     join public.leads l on l.id = c.lead_id
     join public.negocios n on n.lead_id = l.id
     join public.etapas e on e.id = n.etapa_id),
  3, 'lista de conversas: as três conversas com lead, negócio e etapa');
select is((select count(*)::int from public.conversas), 3, 'conversas não mudam: vê as três');

-- Restrito sem funil
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000a04","role":"authenticated"}', true);
select is((select count(*)::int from public.meus_funis()), 0, 'restrito sem funil: meus_funis vazio');
select is((select array_agg(id order by posicao) from public.funis), array[:'f1', :'f2']::uuid[],
  'restrito sem funil lê só os funis dos negócios das suas conversas');
select is(
  (select count(*)::int from public.negocios n where n.funil_id = any ((select funil_ids from public.meu_alcance())::uuid[])),
  0, 'restrito sem funil: listagem sem negócio');

-- Restrito sem funil e sem conexão: não lê funil, etapa, lead nem negócio.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000a08","role":"authenticated"}', true);
select is((select count(*)::int from public.funis), 0, 'sem funil e sem conversa: nenhum funil');
select is((select count(*)::int from public.etapas), 0, 'sem funil e sem conversa: nenhuma etapa');
select is((select count(*)::int from public.negocios), 0, 'sem funil e sem conversa: nenhum negócio');
select is((select count(*)::int from public.lead_totais), 0, 'sem funil e sem conversa: nenhum total');

-- Leads dos funis (no F1): a tela de Leads lista quem tem algum negócio num funil do alcance (como o front filtra).
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000a05","role":"authenticated"}', true);
select is((select leads from public.meu_alcance()), 'funis', 'meu_alcance: leads dos funis');
select is(
  (select array_agg(l.id order by l.nome) from public.leads l
    where exists (select 1 from public.negocios n
                   where n.lead_id = l.id and n.funil_id = any ((select funil_ids from public.meu_alcance())::uuid[]))),
  array[:'lead1', :'lead3']::uuid[], 'leads dos funis: lead 1 e lead 3 (negócios no F1 e no F2)');
select is((select nome from public.leads where id = :'lead2'), 'Lead 2', 'leads dos funis: lead 2 segue legível pela conversa');

-- Só meus: cards e leads do atendente principal.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000a06","role":"authenticated"}', true);
select is((select row(leads, todos_funis)::text from public.meu_alcance()), row('meus', true)::text, 'meu_alcance: só meus');
select is((select count(*)::int from public.funis), 3, 'só meus com funis todos lê os três funis');
select is(
  (select array_agg(n.id order by n.valor) from public.negocios n
     join public.leads l on l.id = n.lead_id
    where l.responsavel_id = (select auth.uid())),
  array[:'n3_f2', :'n3_f1']::uuid[], 'só meus: os dois negócios do lead 3');
select is((select count(*)::int from public.negocios where lead_id in (:'lead1', :'lead2')), 2,
  'só meus: negócios dos outros leads das conversas continuam legíveis para a ficha');

-- Gestor restrito com funis.gerenciar: lê a estrutura de todos (Configurações), mas o alcance continua vazio.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000a07","role":"authenticated"}', true);
select is((select count(*)::int from public.funis), 3, 'gestor lê todos os funis (Configurações)');
select is((select count(*)::int from public.etapas where funil_id = :'f3'), 4, 'gestor lê as etapas do F3');
select is((select funil_ids from public.meu_alcance()), '{}'::uuid[], 'gestor fora dos funis: alcance vazio');

-- Outra conta: nada da conta A (funis, etapas, pessoas, sinais, negócios) e o alcance é só o dela.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000b01","role":"authenticated"}', true);
select is((select count(*)::int from public.funil_membros), 0, 'outra conta não lê as pessoas dos funis');
select is((select count(*)::int from public.alcance_sinais), 0, 'outra conta não lê os sinais');
select is((select array_agg(id) from public.funis), array[:'f_b']::uuid[], 'outra conta lê só o próprio funil');
select is((select count(*)::int from public.etapas where conta_id = :'conta_a'), 0, 'outra conta não lê etapas da conta A');
select is((select count(*)::int from public.etapas), 4, 'outra conta lê só as etapas do próprio funil');
select is((select count(*)::int from public.negocios), 0, 'outra conta não lê negócios da conta A');
select is((select row(leads, todos_funis, funil_ids)::text from public.meu_alcance()),
  row('todos', true, array[:'f_b']::uuid[])::text, 'meu_alcance da outra conta: só os funis dela');

-- authenticated não escreve nem chama as funções de service role.
select throws_ok(format('insert into public.funil_membros (conta_id, funil_id, usuario_id) values (%L, %L, %L)',
  :'conta_b', :'f_b', '00000000-0000-0000-0000-000000000b01'), '42501', null, 'authenticated não grava funil_membros');
select throws_ok(format('insert into public.alcance_sinais (conta_id, usuario_id) values (%L, %L)',
  :'conta_b', '00000000-0000-0000-0000-000000000b01'), '42501', null, 'authenticated não grava alcance_sinais');
select throws_ok(format('select * from public.alcance_do_membro(%L)', '00000000-0000-0000-0000-000000000a01'),
  '42501', null, 'authenticated não chama alcance_do_membro');
select throws_ok(format('select public.salvar_cargo(%L, null, %L, %L::text[])', :'conta_b', 'Y', '{}'),
  '42501', null, 'authenticated não chama salvar_cargo');
select throws_ok(format('select public.dashboard(%L, now() - interval %L, now(), null, null)', :'conta_b', '1 day'),
  '42501', null, 'authenticated não chama dashboard');

reset role;
select set_config('request.jwt.claims', '', true);

-- Mudanças de alcance valem na hora (sem cache): o restrito sai do F1 e entra no F3; o sinal anda.
select atualizado_em as sinal_antes from public.alcance_sinais where usuario_id = '00000000-0000-0000-0000-000000000a03' \gset
delete from public.funil_membros where funil_id = :'f1' and usuario_id = '00000000-0000-0000-0000-000000000a03';
insert into public.funil_membros (conta_id, funil_id, usuario_id) values (:'conta_a', :'f3', '00000000-0000-0000-0000-000000000a03');
select is((select funil_ids from public.alcance_do_membro('00000000-0000-0000-0000-000000000a03')), array[:'f3']::uuid[],
  'trocar de funil muda o alcance na hora');
select ok((select atualizado_em > :'sinal_antes'::timestamptz from public.alcance_sinais
            where usuario_id = '00000000-0000-0000-0000-000000000a03'), 'sair e entrar em funil atualiza o sinal');

-- Cascatas: apagar o funil ou o membro tira as linhas (o trigger do sinal não atrapalha).
delete from public.funis where id = :'f3';
select is((select count(*)::int from public.funil_membros where funil_id = :'f3'), 0, 'apagar o funil tira as pessoas dele');
select lives_ok(format('delete from public.membros where usuario_id = %L', '00000000-0000-0000-0000-000000000a05'),
  'apagar o membro que está num funil não falha');
select is((select count(*)::int from public.funil_membros where usuario_id = '00000000-0000-0000-0000-000000000a05'), 0,
  'apagar o membro tira ele dos funis');
insert into public.funil_membros (conta_id, funil_id, usuario_id) values (:'conta_a', :'f1', '00000000-0000-0000-0000-000000000a03');
select lives_ok(format('delete from public.contas where id = %L', :'conta_a'), 'apagar a conta com pessoas nos funis não falha');
select is((select count(*)::int from public.alcance_sinais where conta_id = :'conta_a'), 0, 'apagar a conta tira os sinais');

select * from finish();
rollback;
