begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin.a@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'admin.b@example.test');
select public.criar_conta('00000000-0000-0000-0000-0000000000a1', 'admin.a@example.test', 'Conta A', 'Admin A') as conta_a \gset
select public.criar_conta('00000000-0000-0000-0000-0000000000b1', 'admin.b@example.test', 'Conta B', 'Admin B') as conta_b \gset
\set a1 '00000000-0000-0000-0000-0000000000a1'
\set p 'imp:00000000-0000-4000-8000-000000000001:'

select id as funil_a from public.funis where conta_id = :'conta_a' limit 1 \gset
select id as funil_b from public.funis where conta_id = :'conta_b' limit 1 \gset
insert into public.tags (conta_id, nome, cor) values (:'conta_a', 'VIP', 'verde');
insert into public.automacao_grupos (conta_id, nome) values (:'conta_a', 'Vendas');
-- Mesmos nomes na conta B: a conta A tem de usar os dela.
insert into public.tags (conta_id, nome, cor) values (:'conta_b', 'VIP', 'verde');
insert into public.automacao_grupos (conta_id, nome) values (:'conta_b', 'Vendas');
select id as grupo_b from public.automacao_grupos where conta_id = :'conta_b' \gset

-- ---------------------------------------------------------------------------
-- Acesso
-- ---------------------------------------------------------------------------
select ok(not has_function_privilege('authenticated', 'public.importar_automacoes(uuid, uuid, text, jsonb, jsonb, jsonb, jsonb, jsonb)', 'execute'),
  'authenticated não executa importar_automacoes');
select ok(not has_function_privilege('anon', 'public.importar_automacoes(uuid, uuid, text, jsonb, jsonb, jsonb, jsonb, jsonb)', 'execute'),
  'anon não executa importar_automacoes');
select ok(has_function_privilege('service_role', 'public.importar_automacoes(uuid, uuid, text, jsonb, jsonb, jsonb, jsonb, jsonb)', 'execute'),
  'service_role executa importar_automacoes');

-- ---------------------------------------------------------------------------
-- Cria o que foi pedido, troca os marcadores e grava como rascunho
-- ---------------------------------------------------------------------------
select public.importar_automacoes(
  :'conta_a', :'a1', :'p',
  jsonb_build_array(
    jsonb_build_object('ref', :'p' || 'tag:0', 'nome', ' vip '),
    jsonb_build_object('ref', :'p' || 'tag:1', 'nome', 'Frio')),
  jsonb_build_array(jsonb_build_object('ref', :'p' || 'funil:0', 'nome', 'Garantia')),
  jsonb_build_array(
    jsonb_build_object('ref', :'p' || 'etapa:0', 'nome', 'Aguardando', 'funil_id', :'funil_a'),
    jsonb_build_object('ref', :'p' || 'etapa:1', 'nome', 'Em análise', 'funil_ref', :'p' || 'funil:0'),
    jsonb_build_object('ref', :'p' || 'etapa:10', 'nome', 'novo', 'funil_ref', :'p' || 'funil:0')),
  jsonb_build_array(
    jsonb_build_object('ref', :'p' || 'grupo:0', 'nome', 'VENDAS'),
    jsonb_build_object('ref', :'p' || 'grupo:1', 'nome', 'Pós-venda')),
  jsonb_build_array(
    jsonb_build_object(
      'nome', 'Importada 1', 'grupo_ref', :'p' || 'grupo:0', 'gatilho_tipo', 'tag_aplicada', 'reentrada', 'uma_vez',
      'saida', jsonb_build_object('tagId', :'p' || 'tag:1'),
      'grafo', jsonb_build_object(
        'nos', jsonb_build_array(
          jsonb_build_object('id', 'gatilho', 'tipo', 'gatilho', 'config', jsonb_build_object('tipo', 'tag_aplicada', 'tagId', :'p' || 'tag:0')),
          jsonb_build_object('id', 'm1', 'tipo', 'mover_etapa', 'config', jsonb_build_object('etapaId', :'p' || 'etapa:1')),
          jsonb_build_object('id', 'm2', 'tipo', 'mover_etapa', 'config', jsonb_build_object('etapaId', :'p' || 'etapa:10')),
          jsonb_build_object('id', 'txt', 'tipo', 'enviar_mensagem', 'config',
            jsonb_build_object('tipo', 'texto', 'texto', 'veja ' || :'p' || 'tag:0 no texto'))),
        'arestas', '[]'::jsonb)),
    jsonb_build_object(
      'nome', 'Importada 2', 'grupo_ref', :'p' || 'grupo:1', 'gatilho_tipo', 'manual', 'reentrada', 'apos_terminar',
      'saida', '{}'::jsonb,
      'grafo', jsonb_build_object('nos', jsonb_build_array(
        jsonb_build_object('id', 'gatilho', 'tipo', 'gatilho', 'config', jsonb_build_object('tipo', 'manual'))), 'arestas', '[]'::jsonb)))
) as ids \gset

select is(array_length(:'ids'::uuid[], 1), 2, 'devolve um id por automação');
select is((select count(*)::int from public.automacoes where id = any (:'ids'::uuid[]) and status = 'rascunho' and versao_publicada_id is null),
  2, 'automações entram como rascunho, sem versão publicada');
select is((select count(*)::int from public.tags where conta_id = :'conta_a'), 2, 'tag com o mesmo nome (sem maiúsculas) é reaproveitada; a nova é criada');
select is((select grupo_id from public.automacoes where id = (:'ids'::uuid[])[1]),
  (select id from public.automacao_grupos where conta_id = :'conta_a' and nome = 'Vendas'), 'grupo existente é reaproveitado pelo nome');
select is((select g.nome from public.automacoes a join public.automacao_grupos g on g.id = a.grupo_id where a.id = (:'ids'::uuid[])[2]),
  'Pós-venda', 'grupo novo é criado');

select is((select array_agg(nome order by posicao) from public.etapas where funil_id = :'funil_a'),
  array['Novo', 'Em atendimento', 'Aguardando', 'Ganho', 'Perdido'], 'etapa nova entra antes de ganho/perdido no funil existente');
select id as funil_novo from public.funis where conta_id = :'conta_a' and nome = 'Garantia' \gset
select is((select array_agg(nome order by posicao) from public.etapas where funil_id = :'funil_novo'),
  array['Novo', 'Em atendimento', 'Em análise', 'Ganho', 'Perdido'], 'funil novo com as etapas padrão + a importada; "novo" reaproveita "Novo"');

select grafo::text as grafo1, saida::text as saida1, gatilho_tipo::text as gat1, reentrada::text as reent1
  from public.automacao_rascunhos where automacao_id = (:'ids'::uuid[])[1] \gset
select is(:'grafo1'::jsonb #>> '{nos,0,config,tagId}', (select id::text from public.tags where conta_id = :'conta_a' and nome = 'VIP'),
  'marcador da tag virou o id da tag reaproveitada');
select is(:'grafo1'::jsonb #>> '{nos,1,config,etapaId}', (select id::text from public.etapas where funil_id = :'funil_novo' and nome = 'Em análise'),
  'marcador da etapa virou o id da etapa criada');
select is(:'grafo1'::jsonb #>> '{nos,2,config,etapaId}', (select id::text from public.etapas where funil_id = :'funil_novo' and nome = 'Novo'),
  'etapa:10 não é confundida com etapa:1');
select is(:'grafo1'::jsonb #>> '{nos,3,config,texto}', 'veja ' || :'p' || 'tag:0 no texto', 'marcador dentro de um texto maior não é trocado');
select is(:'saida1'::jsonb ->> 'tagId', (select id::text from public.tags where conta_id = :'conta_a' and nome = 'Frio'), 'saída: tag criada');
select is(:'gat1' || '/' || :'reent1', 'tag_aplicada/uma_vez', 'gatilho e reentrada gravados');
select isnt(:'grafo1'::jsonb #>> '{nos,0,config,tagId}', (select id::text from public.tags where conta_id = :'conta_b' and nome = 'VIP'),
  'tag de mesmo nome da conta B não é usada');
select is((select count(*)::int from public.tags where conta_id = :'conta_b'), 1, 'nada criado nas tags da conta B');
select isnt((select grupo_id from public.automacoes where id = (:'ids'::uuid[])[1]), :'grupo_b'::uuid,
  'grupo de mesmo nome da conta B não é usado');
select is((select atualizado_por from public.automacao_rascunhos where automacao_id = (:'ids'::uuid[])[1]), :'a1'::uuid, 'quem importou fica como autor do rascunho');

-- ---------------------------------------------------------------------------
-- Erros
-- ---------------------------------------------------------------------------
select throws_ok(format($$select public.importar_automacoes(%L, %L, %L, '[]', '[]', '[]', '[]',
  jsonb_build_array(jsonb_build_object('nome', 'X', 'gatilho_tipo', 'manual', 'reentrada', 'apos_terminar', 'saida', '{}'::jsonb,
    'grafo', jsonb_build_object('nos', jsonb_build_array(jsonb_build_object('id', 'g', 'tipo', 'gatilho',
      'config', jsonb_build_object('tipo', 'tag_aplicada', 'tagId', %L))), 'arestas', '[]'::jsonb))))$$,
  :'conta_a', :'a1', :'p', :'p' || 'tag:7'), '22023', 'referencia_invalida', 'marcador sem registro criado é recusado');

select throws_ok(format($$select public.importar_automacoes(%L, %L, %L, '[]', '[]',
  jsonb_build_array(jsonb_build_object('ref', %L, 'nome', 'Invasora', 'funil_id', %L)), '[]', '[]')$$,
  :'conta_a', :'a1', :'p', :'p' || 'etapa:0', :'funil_b'), '22023', 'referencia_invalida', 'etapa em funil de outra conta é recusada');
select is((select count(*)::int from public.etapas where nome = 'Invasora'), 0, 'nada gravado na outra conta');

select throws_ok(format($$select public.importar_automacoes(%L, %L, %L, '[]', '[]', '[]', '[]',
  jsonb_build_array(jsonb_build_object('nome', 'Y', 'grupo_id', %L, 'gatilho_tipo', 'manual', 'reentrada', 'apos_terminar',
    'saida', '{}'::jsonb, 'grafo', jsonb_build_object('nos', jsonb_build_array(jsonb_build_object('id', 'g', 'tipo', 'gatilho',
      'config', jsonb_build_object('tipo', 'manual'))), 'arestas', '[]'::jsonb))))$$,
  :'conta_a', :'a1', :'p', :'grupo_b'), '23503', 'grupo_invalido', 'grupo de outra conta é recusado');

select * from finish();
rollback;
