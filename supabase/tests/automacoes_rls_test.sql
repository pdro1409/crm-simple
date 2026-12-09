begin;
create extension if not exists pgtap with schema extensions;
select plan(51);

-- Conta A: admin (a1), atendente 1 (a2, acesso à conexão Vendas), atendente 2 (a3, sem acesso),
-- a4 (Vendas, cargo com conversas.ver_todas e sem automacoes.ver). Conta B: admin (b1).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin.a@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'at1.a@example.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'at2.a@example.test'),
  ('00000000-0000-0000-0000-0000000000a4', 'sup.a@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'admin.b@example.test');
select public.criar_conta('00000000-0000-0000-0000-0000000000a1', 'admin.a@example.test', 'Conta A', 'Admin A') as conta_a \gset
select public.criar_conta('00000000-0000-0000-0000-0000000000b1', 'admin.b@example.test', 'Conta B', 'Admin B') as conta_b \gset
select id as cargo_atendente from public.cargos where conta_id = :'conta_a' and nome = 'Atendente' \gset
insert into public.membros (conta_id, usuario_id, cargo_id, nome, email) values
  (:'conta_a', '00000000-0000-0000-0000-0000000000a2', :'cargo_atendente', 'At 1', 'at1.a@example.test'),
  (:'conta_a', '00000000-0000-0000-0000-0000000000a3', :'cargo_atendente', 'At 2', 'at2.a@example.test'),
  (:'conta_a', '00000000-0000-0000-0000-0000000000a4', public.salvar_cargo(:'conta_a', null, 'Atendente + ver todas', array[
    'mensagens.ver', 'mensagens.enviar', 'funil.ver', 'funil.mover', 'leads.ver', 'leads.editar', 'conversas.ver_todas']),
   'Sup', 'sup.a@example.test');
select id as funil_a from public.funis where conta_id = :'conta_a' \gset
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  ('00000000-0000-0000-0000-00000000c0a1', :'conta_a', 'Vendas', 'https://evo.example.test', 'vendas', :'funil_a');
insert into public.usuario_conexoes (conta_id, usuario_id, conexao_id)
  values (:'conta_a', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-00000000c0a1');
insert into public.usuario_conexoes (conta_id, usuario_id, conexao_id)
  values (:'conta_a', '00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-00000000c0a1');

select conversa_id as conv1, lead_id as lead1 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c0a1', '5511977770001', 'Lead 1', 'X1', false, 'texto', 'oi') \gset
select conversa_id as conv2, lead_id as lead2 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c0a1', '5511977770002', 'Lead 2', 'X2', false, 'texto', 'oi') \gset
-- conv2 é do atendente 2: o atendente 1 não vê o lead 2.
update public.conversas set responsavel_id = '00000000-0000-0000-0000-0000000000a3' where id = :'conv2';

\set grafo '{"nos":[{"id":"g","tipo":"gatilho","config":{}},{"id":"n1","tipo":"esperar_tempo","config":{}}],"arestas":[{"id":"e1","origem":"g","saida":"padrao","destino":"n1"}]}'
insert into public.automacoes (id, conta_id, nome) values
  ('00000000-0000-0000-0000-00000000a001', :'conta_a', 'Ativa manual'),
  ('00000000-0000-0000-0000-00000000a002', :'conta_a', 'Rascunho'),
  ('00000000-0000-0000-0000-00000000a003', :'conta_a', 'Excluída');
insert into public.automacao_rascunhos (automacao_id, conta_id, gatilho_tipo) values
  ('00000000-0000-0000-0000-00000000a002', :'conta_a', 'manual');
select public.publicar_automacao(:'conta_a', '00000000-0000-0000-0000-00000000a001', :'grafo'::jsonb, 'manual', '{}'::jsonb,
  'apos_terminar', '{}'::jsonb, '00000000-0000-0000-0000-0000000000a1');
select public.excluir_automacao(:'conta_a', '00000000-0000-0000-0000-00000000a003');
select public.disparar_automacao(:'conta_a', '00000000-0000-0000-0000-00000000a001', :'lead1', null, null);
select public.disparar_automacao(:'conta_a', '00000000-0000-0000-0000-00000000a001', :'lead2', null, null);
select public.automacoes_consumir_eventos(100);
-- Segundo gatilho com a execução ativa (o disparo pela função já recusa; o evento direto gera o ignorado).
insert into public.automacao_eventos (conta_id, tipo, lead_id, dados)
  values (:'conta_a', 'manual', :'lead2', '{"automacao_id": "00000000-0000-0000-0000-00000000a001"}');
select public.automacoes_consumir_eventos(100);
select x.id as exec1, x.trava_token as tok1
  from public.automacoes_reivindicar(100, 120) x where x.lead_id = :'lead1' \gset
select public.automacao_registrar_passo(:'exec1', :'tok1', 'n1', 'esperar_tempo', 'ok', 'padrao');
select x.id as exec2, x.trava_token as tok2 from public.automacao_execucoes x where x.lead_id = :'lead2' \gset
update public.automacao_execucoes set trava_ate = now() - interval '1 second' where id = :'exec2';
select x.trava_token as tok2 from public.automacoes_reivindicar(100, 120) x where x.id = :'exec2' \gset
select public.automacao_registrar_passo(:'exec2', :'tok2', 'n1', 'esperar_tempo', 'ok', 'padrao');
select public.salvar_horario_comercial(:'conta_a', '[{"diaSemana": 1, "inicio": "09:00", "fim": "18:00"}]');
select public.automacao_reservar_envio('00000000-0000-0000-0000-00000000c0a1', 2000);
-- Mídia do fluxo (pasta automacoes) e a cópia enviada na conversa conv1.
insert into storage.objects (bucket_id, name) values
  ('midias', :'conta_a' || '/automacoes/00000000-0000-0000-0000-0000000000f1.png'),
  ('midias', :'conta_a' || '/' || :'conv1' || '/00000000-0000-0000-0000-0000000000f2.png');

-- Admin A
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select is((select count(*)::int from public.automacoes), 3, 'admin vê todos os fluxos da conta');
select is((select count(*)::int from public.automacao_rascunhos), 2, 'admin vê os rascunhos');
select is((select count(*)::int from public.automacao_versoes), 1, 'admin vê as versões');
select is((select count(*)::int from public.automacao_execucoes), 2, 'admin vê todas as execuções');
select is((select count(*)::int from public.automacao_passos), 2, 'admin vê todos os passos');
select is((select count(*)::int from public.automacao_gatilhos_ignorados), 1, 'admin vê os gatilhos ignorados');
select is((select count(*)::int from public.horarios_comerciais), 1, 'admin vê o horário comercial');
select throws_ok('select count(*) from public.automacao_eventos', '42501', null, 'eventos inacessíveis até para admin');
select is((select count(*)::int from storage.objects where bucket_id = 'midias' and name like '%/automacoes/%'), 1,
  'admin lê a mídia dos fluxos da conta');
select throws_ok($$update public.automacoes set nome = 'x'$$, '42501', null, 'admin não grava em automacoes pelo front');
select throws_ok('select trava_token from public.automacao_execucoes', '42501', null, 'lease (trava_token) não é legível pelo front');
select throws_ok('select trava_ate from public.automacao_execucoes', '42501', null, 'lease (trava_ate) não é legível pelo front');
select throws_ok('select * from public.automacao_execucoes', '42501', null, 'select * em execuções falha: o front lista as colunas');
select is((select count(*)::int from (
    select id, conta_id, automacao_id, versao_id, lead_id, conversa_id, conexao_id, evento_id, disparado_por, status,
           no_atual, proximo_em, esperando, etapa_referencia, tentativas, ultimo_erro, pausada, motivo_fim, iniciado_em,
           finalizado_em, atualizado_em
      from public.automacao_execucoes) t), 2, 'as colunas liberadas da execução são legíveis');

-- Atendente 1: vê só o fluxo ativo; não vê rascunho, versões nem ignorados; execução só do lead visível.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select is((select count(*)::int from public.automacoes), 1, 'atendente vê só fluxos ativos e não excluídos');
select is((select status::text from public.automacoes), 'ativa', 'é o fluxo ativo');
select is((select count(*)::int from public.automacao_rascunhos), 0, 'atendente não vê rascunho');
select is((select count(*)::int from public.automacao_versoes), 0, 'atendente não vê versões');
select is((select count(*)::int from public.automacao_gatilhos_ignorados), 0, 'atendente não vê gatilhos ignorados');
select is((select count(*)::int from public.automacao_execucoes), 1, 'atendente vê só a execução do lead visível');
select is((select lead_id from public.automacao_execucoes), :'lead1'::uuid, 'é a execução do lead 1');
select is((select count(*)::int from public.automacao_passos), 1, 'atendente vê só os passos do lead visível');
select is((select count(*)::int from public.horarios_comerciais), 1, 'atendente vê o horário comercial');
select is((select count(*)::int from storage.objects where bucket_id = 'midias' and name like '%/automacoes/%'), 0,
  'atendente não lê a pasta de mídias dos fluxos');
select is((select count(*)::int from storage.objects where bucket_id = 'midias' and name like '%0000000000f2.png'), 1,
  'atendente lê a cópia da mídia enviada na conversa visível');
select throws_ok('select count(*) from public.automacao_eventos', '42501', null, 'atendente não lê eventos');
select throws_ok('select count(*) from public.automacao_rodizio_ponteiros', '42501', null, 'atendente não lê ponteiros');
select throws_ok('select count(*) from public.conexao_ritmo_envio', '42501', null, 'atendente não lê ritmo de envio');
select throws_ok($$insert into public.automacoes (conta_id, nome) values (public.minha_conta(), 'x')$$, '42501', null,
  'atendente não cria fluxo');
select throws_ok($$update public.automacao_execucoes set status = 'cancelada'$$, '42501', null, 'atendente não para execução por update');
select throws_ok($$delete from public.horarios_comerciais$$, '42501', null, 'atendente não apaga horário');
select throws_ok($$select public.disparar_automacao(public.minha_conta(), gen_random_uuid(), gen_random_uuid(), null, null)$$,
  '42501', null, 'authenticated não dispara pela função');
select throws_ok($$select public.parar_execucao(public.minha_conta(), gen_random_uuid(), 'x')$$, '42501', null,
  'authenticated não para execução pela função');
select throws_ok($$select public.publicar_automacao(public.minha_conta(), gen_random_uuid(), '{}', 'manual', '{}', 'apos_terminar', '{}', null)$$,
  '42501', null, 'authenticated não publica');
select throws_ok('select public.automacoes_consumir_eventos(10)', '42501', null, 'authenticated não consome eventos');
select throws_ok('select * from public.automacoes_reivindicar(10, 120)', '42501', null, 'authenticated não reivindica execuções');
select throws_ok($$select public.salvar_horario_comercial(public.minha_conta(), '[]')$$, '42501', null,
  'authenticated não salva horário');
select throws_ok($$select public.horario_comercial_aberto(public.minha_conta(), now())$$, '42501', null,
  'authenticated não executa funções do motor');
select throws_ok($$select public.registrar_mensagem_enviada(gen_random_uuid(), gen_random_uuid(), null, 'texto', 'x')$$, '42501', null,
  'authenticated não executa registrar_mensagem_enviada');

-- a4 (conversas.ver_todas no cargo, atende Vendas): vê também o lead 2, atribuído a outro atendente.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}', true);
select is((select count(*)::int from public.automacao_execucoes), 2, 'ver_todas: vê as execuções dos leads de conversas de outros');
select is((select count(*)::int from public.automacao_passos), 2, 'ver_todas: vê os passos dos leads de conversas de outros');
select is((select count(*)::int from public.automacao_versoes), 0, 'ver_todas não dá acesso às versões (só com automacoes.ver)');

-- Admin B: isolamento entre contas
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select is((select count(*)::int from public.automacoes), 0, 'conta B não vê fluxos da A');
select is((select count(*)::int from public.automacao_execucoes), 0, 'conta B não vê execuções da A');
select is((select count(*)::int from public.automacao_passos), 0, 'conta B não vê passos da A');
select is((select count(*)::int from public.automacao_rascunhos), 0, 'conta B não vê rascunhos da A');
select is((select count(*)::int from public.automacao_versoes), 0, 'conta B não vê versões da A');
select is((select count(*)::int from public.automacao_gatilhos_ignorados), 0, 'conta B não vê gatilhos ignorados da A');
select is((select count(*)::int from public.horarios_comerciais), 0, 'conta B não vê horário da A');
select is((select count(*)::int from storage.objects where bucket_id = 'midias'), 0, 'conta B não vê mídias de fluxo da A');

-- Anônimo
reset role;
set local role anon;
select throws_ok('select count(*) from public.automacoes', '42501', null, 'anon não lê fluxos');

select * from finish();
rollback;
