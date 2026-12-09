begin;
create extension if not exists pgtap with schema extensions;
select plan(148);

-- ---------------------------------------------------------------------------
-- Setup
-- Conta A: admin (a1); u_msg (só mensagens.ver), u_funil (só funil.ver), u_nada (sem chaves),
-- u_todas (mensagens.ver + conversas.ver_todas), todos com o número Vendas; u_auto (só automacoes.ver, sem número);
-- u_temp (cargo que vai ser apagado). Conta B: admin (b1) e atendente (b2). Conta C: só para a cascata.
-- ---------------------------------------------------------------------------
\set a1 '00000000-0000-0000-0000-0000000002a1'
\set u_msg '00000000-0000-0000-0000-0000000002a2'
\set u_funil '00000000-0000-0000-0000-0000000002a3'
\set u_nada '00000000-0000-0000-0000-0000000002a4'
\set u_todas '00000000-0000-0000-0000-0000000002a5'
\set u_auto '00000000-0000-0000-0000-0000000002a6'
\set u_temp '00000000-0000-0000-0000-0000000002a7'
\set b1 '00000000-0000-0000-0000-0000000002b1'
\set b2 '00000000-0000-0000-0000-0000000002b2'
\set c1u '00000000-0000-0000-0000-0000000002c1'
\set c2u '00000000-0000-0000-0000-0000000002c2'
\set vendas '00000000-0000-0000-0000-0000000c02a1'
\set suporte '00000000-0000-0000-0000-0000000c02a2'
\set con_b '00000000-0000-0000-0000-0000000c02b1'
\set con_c '00000000-0000-0000-0000-0000000c02c1'
\set A_rasc '00000000-0000-0000-0000-00000000a201'
\set A_ativa '00000000-0000-0000-0000-00000000a202'
\set grafo '{"nos":[{"id":"g","tipo":"gatilho","config":{}},{"id":"n1","tipo":"esperar_tempo","config":{}}],"arestas":[{"id":"e1","origem":"g","saida":"padrao","destino":"n1"}]}'

insert into auth.users (id, email) values
  (:'a1', 'admin.cargos@example.test'),
  (:'u_msg', 'msg.cargos@example.test'),
  (:'u_funil', 'funil.cargos@example.test'),
  (:'u_nada', 'nada.cargos@example.test'),
  (:'u_todas', 'todas.cargos@example.test'),
  (:'u_auto', 'auto.cargos@example.test'),
  (:'u_temp', 'temp.cargos@example.test'),
  (:'b1', 'admin.b.cargos@example.test'),
  (:'b2', 'at.b.cargos@example.test'),
  (:'c1u', 'admin.c.cargos@example.test'),
  (:'c2u', 'at.c.cargos@example.test');

select public.criar_conta(:'a1', 'admin.cargos@example.test', 'Conta A', 'Admin A') as conta \gset
select public.criar_conta(:'b1', 'admin.b.cargos@example.test', 'Conta B', 'Admin B') as conta_b \gset

-- ---------------------------------------------------------------------------
-- 1. Cargos padrão em criar_conta
-- ---------------------------------------------------------------------------
select is(
  (select array_agg(nome order by nome) from public.cargos where conta_id = :'conta'),
  array['Administrador', 'Atendente', 'Supervisor'],
  'criar_conta cria Administrador, Supervisor e Atendente');
select ok(
  (select sistema and acesso_total from public.cargos where conta_id = :'conta' and nome = 'Administrador'),
  'Administrador é de sistema e tem acesso total');
select ok(
  (select bool_and(not sistema and not acesso_total) from public.cargos where conta_id = :'conta' and nome <> 'Administrador'),
  'Supervisor e Atendente são editáveis e sem acesso total');
select is(
  (select g.nome from public.membros m join public.cargos g on g.id = m.cargo_id where m.usuario_id = :'a1'),
  'Administrador',
  'quem cria a conta entra como Administrador');
select is(
  (select array_agg(cp.chave order by cp.chave) from public.cargo_permissoes cp join public.cargos g on g.id = cp.cargo_id
    where g.conta_id = :'conta' and g.nome = 'Supervisor'),
  array['automacoes.ver', 'conversas.iniciar', 'conversas.transferir', 'conversas.ver_todas', 'funil.mover', 'funil.ver',
        'leads.editar', 'leads.ver', 'mensagens.enviar', 'mensagens.ver'],
  'Supervisor tem as chaves de atendimento (sem leads.excluir, automacoes.editar e Configurações)');
select is(
  (select array_agg(cp.chave order by cp.chave) from public.cargo_permissoes cp join public.cargos g on g.id = cp.cargo_id
    where g.conta_id = :'conta' and g.nome = 'Atendente'),
  array['funil.mover', 'funil.ver', 'leads.editar', 'leads.ver', 'mensagens.enviar', 'mensagens.ver'],
  'Atendente tem as chaves do plano');
select is(
  (select count(*)::int from public.cargo_permissoes cp join public.cargos g on g.id = cp.cargo_id where g.sistema),
  0, 'Administrador não tem linhas em cargo_permissoes');

select id as g_admin from public.cargos where conta_id = :'conta' and sistema \gset
select id as g_atendente from public.cargos where conta_id = :'conta' and nome = 'Atendente' \gset
select id as g_admin_b from public.cargos where conta_id = :'conta_b' and sistema \gset
select id as g_atendente_b from public.cargos where conta_id = :'conta_b' and nome = 'Atendente' \gset

select public.salvar_cargo(:'conta', null, 'Só mensagens', array['mensagens.ver']) as g_msg \gset
select public.salvar_cargo(:'conta', null, 'Só funil', array['funil.ver']) as g_funil \gset
select public.salvar_cargo(:'conta', null, 'Nada', array[]::text[]) as g_nada \gset
select public.salvar_cargo(:'conta', null, 'Todas', array['mensagens.ver', 'conversas.ver_todas']) as g_todas \gset
select public.salvar_cargo(:'conta', null, 'Automações', array['automacoes.ver']) as g_auto \gset
select public.salvar_cargo(:'conta', null, 'Temporário', array['funil.ver']) as g_temp \gset

insert into public.membros (conta_id, usuario_id, cargo_id, nome, email) values
  (:'conta', :'u_msg', :'g_msg', 'Msg', 'msg.cargos@example.test'),
  (:'conta', :'u_funil', :'g_funil', 'Funil', 'funil.cargos@example.test'),
  (:'conta', :'u_nada', :'g_nada', 'Nada', 'nada.cargos@example.test'),
  (:'conta', :'u_todas', :'g_todas', 'Todas', 'todas.cargos@example.test'),
  (:'conta', :'u_auto', :'g_auto', 'Auto', 'auto.cargos@example.test'),
  (:'conta', :'u_temp', :'g_temp', 'Temp', 'temp.cargos@example.test'),
  (:'conta_b', :'b2', :'g_atendente_b', 'At B', 'at.b.cargos@example.test');

select id as funil from public.funis where conta_id = :'conta' \gset
select id as funil_b from public.funis where conta_id = :'conta_b' \gset
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  (:'vendas', :'conta', 'Vendas', 'https://evo-cargos.example.test', 'vendas', :'funil'),
  (:'suporte', :'conta', 'Suporte', 'https://evo-cargos.example.test', 'suporte', :'funil'),
  (:'con_b', :'conta_b', 'B', 'https://evo-cargos.example.test', 'b', :'funil_b');
insert into public.usuario_conexoes (conta_id, usuario_id, conexao_id) values
  (:'conta', :'u_msg', :'vendas'),
  (:'conta', :'u_funil', :'vendas'),
  (:'conta', :'u_nada', :'vendas'),
  (:'conta', :'u_todas', :'vendas');

-- livre: Vendas sem responsável; outro: Vendas do admin; sup: Suporte sem responsável; meu: Suporte de u_msg.
select conversa_id as conv_livre, lead_id as lead_livre from public.registrar_mensagem_recebida(
  :'vendas', '5511966660001', 'Livre', 'K1', false, 'texto', 'oi') \gset
select conversa_id as conv_outro, lead_id as lead_outro from public.registrar_mensagem_recebida(
  :'vendas', '5511966660002', 'Outro', 'K2', false, 'texto', 'oi') \gset
select conversa_id as conv_sup from public.registrar_mensagem_recebida(
  :'suporte', '5511966660003', 'Sup', 'K3', false, 'texto', 'oi') \gset
select conversa_id as conv_meu from public.registrar_mensagem_recebida(
  :'suporte', '5511966660004', 'Meu', 'K4', false, 'texto', 'oi') \gset
select public.registrar_mensagem_recebida(:'con_b', '5511966660005', 'B', 'K5', false, 'texto', 'oi');
update public.conversas set responsavel_id = :'a1' where id = :'conv_outro';
update public.conversas set responsavel_id = :'u_msg' where id = :'conv_meu';
insert into storage.objects (bucket_id, name) values
  ('midias', :'conta' || '/' || :'conv_livre' || '/a.jpg'),
  ('midias', :'conta' || '/automacoes/00000000-0000-0000-0000-0000000002f1.png');

insert into public.automacoes (id, conta_id, nome) values
  (:'A_rasc', :'conta', 'Rascunho'),
  (:'A_ativa', :'conta', 'Ativa manual');
insert into public.automacao_rascunhos (automacao_id, conta_id, gatilho_tipo) values (:'A_rasc', :'conta', 'manual');
select public.publicar_automacao(:'conta', :'A_ativa', :'grafo'::jsonb, 'manual', '{}'::jsonb,
  'apos_terminar', '{}'::jsonb, :'a1');

select is((select previa from public.conversa_previas where conversa_id = :'conv_livre'), 'oi',
  'registrar_mensagem_recebida grava a prévia em conversa_previas');
select is((select ultima_mensagem_previa from public.conversas where id = :'conv_livre'), null,
  'e deixa a coluna antiga de conversas vazia');
select public.registrar_mensagem_enviada(:'conta', :'conv_outro', :'a1', 'texto', 'resposta do admin');
select is((select previa from public.conversa_previas where conversa_id = :'conv_outro'), 'resposta do admin',
  'registrar_mensagem_enviada troca a prévia');
select public.registrar_mensagem_recebida(:'vendas', '5511966660002', 'Outro', 'K2-velha', false, 'texto', 'mensagem antiga',
  p_criado_em => now() - interval '1 day');
select is((select previa from public.conversa_previas where conversa_id = :'conv_outro'), 'resposta do admin',
  'mensagem mais antiga (histórico) não troca a prévia');
select is((select ultima_mensagem_previa from public.conversas where id = :'conv_outro'), null,
  'registrar_mensagem_enviada também deixa a coluna antiga vazia');

-- Compatibilidade da janela de deploy: a API antiga insere membro com papel e sem cargo_id.
select is((select papel::text from public.membros where usuario_id = :'a1'), 'admin',
  'criar_conta grava papel admin (API antiga)');
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000002d1', 'velho.at@example.test'),
  ('00000000-0000-0000-0000-0000000002d2', 'velho.ad@example.test'),
  ('00000000-0000-0000-0000-0000000002d3', 'velho.x@example.test');
insert into public.membros (conta_id, usuario_id, papel, nome, email)
  values (:'conta', '00000000-0000-0000-0000-0000000002d1', 'atendente', 'Velho At', 'velho.at@example.test');
select is((select cargo_id from public.membros where usuario_id = '00000000-0000-0000-0000-0000000002d1'), :'g_atendente'::uuid,
  'insert sem cargo_id com papel atendente cai no cargo Atendente da conta');
insert into public.membros (conta_id, usuario_id, papel, nome, email)
  values (:'conta', '00000000-0000-0000-0000-0000000002d2', 'admin', 'Velho Ad', 'velho.ad@example.test');
select is((select cargo_id from public.membros where usuario_id = '00000000-0000-0000-0000-0000000002d2'), :'g_admin'::uuid,
  'insert sem cargo_id com papel admin cai no cargo de sistema da conta');
insert into public.membros (conta_id, usuario_id, cargo_id, papel, nome, email)
  values (:'conta', '00000000-0000-0000-0000-0000000002d3', :'g_msg', 'admin', 'Novo', 'velho.x@example.test');
select is((select cargo_id from public.membros where usuario_id = '00000000-0000-0000-0000-0000000002d3'), :'g_msg'::uuid,
  'com cargo_id informado, o papel não escolhe o cargo');
select is((select papel::text from public.membros where usuario_id = '00000000-0000-0000-0000-0000000002d3'), 'atendente',
  'e o papel acompanha o cargo (não é de sistema → atendente)');
update public.membros set cargo_id = :'g_admin' where usuario_id = '00000000-0000-0000-0000-0000000002d3';
select is((select papel::text from public.membros where usuario_id = '00000000-0000-0000-0000-0000000002d3'), 'admin',
  'promovido ao Administrador: papel vira admin');
update public.membros set cargo_id = :'g_atendente' where usuario_id = '00000000-0000-0000-0000-0000000002d2';
select is((select papel::text from public.membros where usuario_id = '00000000-0000-0000-0000-0000000002d2'), 'atendente',
  'rebaixado: papel vira atendente (rollback da API antiga não devolve admin)');
update public.membros set nome = 'Outro nome', papel = 'admin' where usuario_id = '00000000-0000-0000-0000-0000000002d1';
select is((select papel::text from public.membros where usuario_id = '00000000-0000-0000-0000-0000000002d1'), 'admin',
  'update sem trocar cargo_id não passa pelo trigger (só a API antiga grava papel assim)');
update public.cargos set nome = 'Atendente renomeado' where id = :'g_atendente_b';
select throws_ok(
  format('insert into public.membros (conta_id, usuario_id, papel, nome, email) values (%L, %L, %L, %L, %L)',
    :'conta_b', '00000000-0000-0000-0000-0000000002d1', 'atendente', 'X', 'x@example.test'),
  'P0002', 'cargo_padrao_inexistente', 'sem o cargo Atendente na conta: erro claro');
update public.cargos set nome = 'Atendente' where id = :'g_atendente_b';
delete from public.membros where usuario_id in ('00000000-0000-0000-0000-0000000002d1', '00000000-0000-0000-0000-0000000002d2',
  '00000000-0000-0000-0000-0000000002d3');

-- ---------------------------------------------------------------------------
-- 2. salvar_cargo
-- ---------------------------------------------------------------------------
select throws_ok(
  format('select public.salvar_cargo(%L, null, %L, array[%L])', :'conta', 'X', 'chave.inexistente'),
  '22023', 'chave_invalida', 'salvar_cargo recusa chave fora do catálogo');
select throws_ok(
  format('select public.salvar_cargo(%L, null, %L, array[null]::text[])', :'conta', 'X'),
  '22023', 'chave_invalida', 'salvar_cargo recusa chave nula');
select is((select count(*)::int from public.cargos where conta_id = :'conta' and nome = 'X'), 0,
  'cargo com chave inválida não fica gravado');
select throws_ok(
  format('select public.salvar_cargo(%L, %L, %L, array[]::text[])', :'conta', :'g_admin', 'Chefe'),
  '55000', 'cargo_sistema', 'salvar_cargo recusa o cargo de sistema');
select throws_ok(
  format('select public.salvar_cargo(%L, %L, %L, array[]::text[])', :'conta_b', :'g_msg', 'X'),
  'P0002', 'cargo_inexistente', 'salvar_cargo confere a conta do cargo');
select throws_ok(
  format('select public.salvar_cargo(%L, null, %L, array[]::text[])', :'conta', '  só MENSAGENS '),
  '23505', null, 'nome único na conta, sem diferenciar maiúsculas');
select lives_ok(
  format('select public.salvar_cargo(%L, null, %L, array[]::text[])', :'conta_b', 'Só mensagens'),
  'o mesmo nome pode existir em outra conta');
select throws_ok(
  format('select public.salvar_cargo(%L, null, %L, array[]::text[])', :'conta', '   '),
  '23514', null, 'nome vazio recusado');

select public.salvar_cargo(:'conta', null, 'Troca', array['leads.ver', 'leads.editar']) as g_troca \gset
update public.cargos set atualizado_em = now() - interval '1 day' where id = :'g_troca';
select throws_ok(
  format('select public.salvar_cargo(%L, %L, %L, array[%L, %L])', :'conta', :'g_troca', 'Troca 2', 'funil.ver', 'nao.existe'),
  '22023', 'chave_invalida', 'edição com uma chave inválida falha');
select is((select array_agg(chave order by chave) from public.cargo_permissoes where cargo_id = :'g_troca'),
  array['leads.editar', 'leads.ver'], 'edição que falhou não mexe nas chaves (troca atômica)');
select is((select nome from public.cargos where id = :'g_troca'), 'Troca', 'nem no nome');
select is(public.salvar_cargo(:'conta', :'g_troca', '  Troca 2 ', array['funil.ver', 'funil.mover', 'funil.ver']),
  :'g_troca'::uuid, 'salvar_cargo devolve o id do cargo editado');
select is((select array_agg(chave order by chave) from public.cargo_permissoes where cargo_id = :'g_troca'),
  array['funil.mover', 'funil.ver'], 'troca todas as chaves (sem repetir)');
select is((select nome from public.cargos where id = :'g_troca'), 'Troca 2', 'grava o nome sem espaços nas pontas');
select ok((select atualizado_em > now() - interval '1 hour' from public.cargos where id = :'g_troca'),
  'salvar_cargo atualiza atualizado_em');
select is((select conta_id from public.cargo_permissoes where cargo_id = :'g_troca' limit 1), :'conta'::uuid,
  'chaves gravadas com a conta do cargo');

-- ---------------------------------------------------------------------------
-- 3. Cargo de sistema imutável
-- ---------------------------------------------------------------------------
select throws_ok(
  format('insert into public.cargo_permissoes (conta_id, cargo_id, chave) values (%L, %L, %L)', :'conta', :'g_admin', 'funil.ver'),
  '55000', 'cargo_sistema', 'cargo de sistema não recebe chaves');
select throws_ok(format('update public.cargos set nome = %L where id = %L', 'Chefe', :'g_admin'),
  '55000', 'cargo_sistema', 'cargo de sistema não muda de nome');
select throws_ok(format('update public.cargos set sistema = false, acesso_total = false where id = %L', :'g_admin'),
  '55000', 'cargo_sistema', 'cargo de sistema não perde o acesso total');
select throws_ok(format('update public.cargos set sistema = true, acesso_total = true where id = %L', :'g_troca'),
  '55000', 'cargo_sistema', 'nenhum cargo vira de sistema');
select throws_ok(format('delete from public.cargos where id = %L', :'g_admin'),
  '55000', 'cargo_sistema', 'cargo de sistema não se apaga');
select throws_ok(format('update public.cargos set acesso_total = true where id = %L', :'g_troca'),
  '23514', null, 'acesso total só no cargo de sistema');
select throws_ok(
  format('insert into public.cargos (conta_id, nome, sistema, acesso_total) values (%L, %L, true, true)', :'conta', 'Outro admin'),
  '23505', null, 'um cargo de sistema por conta');
select throws_ok(
  format('insert into public.cargo_permissoes (conta_id, cargo_id, chave) values (%L, %L, %L)', :'conta_b', :'g_troca', 'tags.gerenciar'),
  '23503', null, 'chave de um cargo só com a conta do cargo');
select throws_ok(
  format('update public.membros set cargo_id = %L where usuario_id = %L', :'g_atendente_b', :'u_temp'),
  '23503', null, 'membro só recebe cargo da própria conta');

-- ---------------------------------------------------------------------------
-- 4. excluir_cargo
-- ---------------------------------------------------------------------------
select public.salvar_cargo(:'conta', null, 'Vazio', array['funil.ver']) as g_vazio \gset
select is(public.excluir_cargo(:'conta', :'g_vazio', null), 0, 'excluir_cargo sem membros não pede substituto');
select is((select count(*)::int from public.cargos where id = :'g_vazio'), 0, 'o cargo sem membros sai');
select is((select count(*)::int from public.cargo_permissoes where cargo_id = :'g_vazio'), 0, 'e as chaves dele também');
select throws_ok(format('select public.excluir_cargo(%L, %L, null)', :'conta', :'g_temp'),
  '23503', 'cargo_com_membros', 'cargo com membros exige substituto');
select throws_ok(format('select public.excluir_cargo(%L, %L, %L)', :'conta', :'g_temp', :'g_atendente_b'),
  '22023', 'substituto_invalido', 'substituto de outra conta é recusado');
select throws_ok(format('select public.excluir_cargo(%L, %L, %L)', :'conta', :'g_temp', :'g_temp'),
  '22023', 'substituto_invalido', 'substituto igual ao cargo é recusado');
select throws_ok(format('select public.excluir_cargo(%L, %L, %L)', :'conta', :'g_admin', :'g_atendente'),
  '55000', 'cargo_sistema', 'excluir_cargo recusa o cargo de sistema');
select throws_ok(format('select public.excluir_cargo(%L, %L, %L)', :'conta_b', :'g_temp', :'g_atendente_b'),
  'P0002', 'cargo_inexistente', 'excluir_cargo confere a conta do cargo');
select throws_ok(format('delete from public.cargos where id = %L', :'g_temp'),
  '23503', null, 'cargo com membros não sai por delete direto (restrict)');
select is(public.excluir_cargo(:'conta', :'g_temp', :'g_atendente'), 1, 'move os membros e devolve quantos moveu');
select is((select cargo_id from public.membros where usuario_id = :'u_temp'), :'g_atendente'::uuid,
  'o membro foi para o substituto');
select is((select count(*)::int from public.cargos where id = :'g_temp'), 0, 'o cargo com membros sai depois de movê-los');

-- ---------------------------------------------------------------------------
-- 5. A conta nunca fica sem Administrador (conta B: só b1 é Administrador)
-- ---------------------------------------------------------------------------
select throws_ok(format('update public.membros set cargo_id = %L where usuario_id = %L', :'g_atendente_b', :'b1'),
  '55000', 'conta_sem_administrador', 'não tira o último Administrador do cargo');
select throws_ok(format('delete from public.membros where usuario_id = %L', :'b1'),
  '55000', 'conta_sem_administrador', 'não remove o último Administrador');
select throws_ok(format('delete from auth.users where id = %L', :'b1'),
  '55000', 'conta_sem_administrador', 'nem apagando o usuário no Auth');
update public.membros set cargo_id = :'g_admin_b' where usuario_id = :'b2';
select lives_ok(format('update public.membros set cargo_id = %L where usuario_id = %L', :'g_atendente_b', :'b1'),
  'com outro Administrador, o primeiro pode mudar de cargo');
select throws_ok(format('delete from public.membros where usuario_id = %L', :'b2'),
  '55000', 'conta_sem_administrador', 'agora b2 é o último Administrador');
select lives_ok(format('update public.membros set nome = %L where usuario_id = %L', 'Novo nome', :'b2'),
  'mudar outra coluna do último Administrador passa');

-- ---------------------------------------------------------------------------
-- 6. Cascata de apagar a conta (conta C)
-- ---------------------------------------------------------------------------
select public.criar_conta(:'c1u', 'admin.c.cargos@example.test', 'Conta C', 'Admin C') as conta_c \gset
select public.salvar_cargo(:'conta_c', null, 'Custom', array['funil.ver', 'mensagens.ver']) as g_c \gset
insert into public.membros (conta_id, usuario_id, cargo_id, nome, email)
  values (:'conta_c', :'c2u', :'g_c', 'At C', 'at.c.cargos@example.test');
select id as funil_c from public.funis where conta_id = :'conta_c' \gset
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id)
  values (:'con_c', :'conta_c', 'C', 'https://evo-cargos.example.test', 'c', :'funil_c');
insert into public.usuario_conexoes (conta_id, usuario_id, conexao_id) values (:'conta_c', :'c2u', :'con_c');
select conversa_id as conv_c from public.registrar_mensagem_recebida(:'con_c', '5511966660006', 'C', 'K6', false, 'texto', 'oi') \gset
update public.conversas set responsavel_id = :'c2u' where id = :'conv_c';
select lives_ok(format('delete from public.contas where id = %L', :'conta_c'),
  'apagar a conta passa pelos triggers de Administrador e de cargo de sistema');
select is((select count(*)::int from public.cargos where conta_id = :'conta_c'), 0, 'cascata: cargos apagados');
select is((select count(*)::int from public.cargo_permissoes where conta_id = :'conta_c'), 0, 'cascata: chaves apagadas');
select is((select count(*)::int from public.membros where conta_id = :'conta_c'), 0, 'cascata: membros apagados');
select is((select count(*)::int from public.leads where conta_id = :'conta_c'), 0, 'cascata: leads apagados');
select lives_ok(format('delete from auth.users where id in (%L, %L)', :'c1u', :'c2u'),
  'depois da conta, os usuários saem do Auth');

-- ---------------------------------------------------------------------------
-- 7. excluir_lead: lead com conversas nos dois números, mensagens, tag, movimentos, foto e automação
-- ---------------------------------------------------------------------------
select conversa_id as conv_x1, lead_id as lead_x from public.registrar_mensagem_recebida(
  :'vendas', '5511966669999', 'X', 'KX1', false, 'texto', 'oi') \gset
select conversa_id as conv_x2 from public.registrar_mensagem_recebida(
  :'suporte', '5511966669999', 'X', 'KX2', false, 'texto', 'oi') \gset
select public.registrar_mensagem_enviada(:'conta', :'conv_x1', :'a1', 'texto', 'resposta');
insert into public.tags (id, conta_id, nome, cor) values ('00000000-0000-0000-0000-0000000002f9', :'conta', 'VIP', 'azul');
insert into public.lead_tags (conta_id, lead_id, tag_id) values (:'conta', :'lead_x', '00000000-0000-0000-0000-0000000002f9');
select public.mover_lead(:'conta', :'lead_x', (select id from public.etapas where funil_id = :'funil' and posicao = 2), 'manual', :'a1');
update public.leads set foto_path = :'conta' || '/' || :'lead_x' || '.jpg' where id = :'lead_x';
select public.disparar_automacao(:'conta', :'A_ativa', :'lead_x', :'conv_x1', :'a1');
select public.automacoes_consumir_eventos(100);
-- Segundo gatilho com a execução ativa: vira gatilho ignorado.
insert into public.automacao_eventos (conta_id, tipo, lead_id, dados)
  values (:'conta', 'manual', :'lead_x', jsonb_build_object('automacao_id', :'A_ativa'));
select public.automacoes_consumir_eventos(100);
insert into public.automacao_passos (conta_id, execucao_id, automacao_id, lead_id, no_id, no_tipo, status, mensagem_id)
select x.conta_id, x.id, x.automacao_id, x.lead_id, 'n1', 'enviar_mensagem', 'ok',
       (select m.id from public.mensagens m where m.conversa_id = :'conv_x1' limit 1)
  from public.automacao_execucoes x where x.lead_id = :'lead_x';
-- Um evento ainda pendente (mensagem nova depois do consumo).
select public.registrar_mensagem_recebida(:'vendas', '5511966669999', 'X', 'KX3', false, 'texto', 'de novo');
select array_agg(id order by id) as convs_x from public.conversas where lead_id = :'lead_x' \gset

select ok(
  (select count(*) from public.automacao_execucoes where lead_id = :'lead_x') > 0
  and (select count(*) from public.automacao_passos where lead_id = :'lead_x') > 0
  and (select count(*) from public.automacao_gatilhos_ignorados where lead_id = :'lead_x') > 0
  and (select count(*) from public.automacao_eventos where lead_id = :'lead_x' and processado_em is null) > 0
  and (select count(*) from public.lead_movimentos where lead_id = :'lead_x') > 1
  and (select count(*) from public.lead_tags where lead_id = :'lead_x') = 1
  and (select count(*) from public.mensagens where conversa_id in (:'conv_x1', :'conv_x2')) = 4,
  'cenário do excluir_lead montado');

select throws_ok(format('select * from public.excluir_lead(%L, %L, %L)', :'conta_b', :'lead_x', :'convs_x'),
  'P0002', 'lead_inexistente', 'excluir_lead confere a conta');
select throws_ok(format('select * from public.excluir_lead(%L, gen_random_uuid(), %L)', :'conta', '{}'),
  'P0002', 'lead_inexistente', 'excluir_lead: lead inexistente');
select throws_ok(format('select * from public.excluir_lead(%L, %L, array[%L]::uuid[])', :'conta', :'lead_x', :'conv_x1'),
  '55000', 'lead_conversas_mudaram', 'conversa do lead que a API não viu: aborta');
select throws_ok(format('select * from public.excluir_lead(%L, %L, %L::uuid[] || gen_random_uuid())', :'conta', :'lead_x', :'convs_x'),
  '55000', 'lead_conversas_mudaram', 'conversa a mais na lista da API: aborta');
select is((select count(*)::int from public.conversas where lead_id = :'lead_x'), 2, 'abortado, nada foi apagado');
select is((select count(*)::int from public.leads where id = :'lead_x'), 1, 'lead de outra conta não é apagado');

select conversa_ids as ex_convs, foto_path as ex_foto from public.excluir_lead(:'conta', :'lead_x', array[:'conv_x2', :'conv_x1', :'conv_x1']::uuid[]) \gset
select is(:'ex_convs'::uuid[], :'convs_x'::uuid[], 'excluir_lead devolve as conversas apagadas');
select is(:'ex_foto', :'conta' || '/' || :'lead_x' || '.jpg', 'excluir_lead devolve o caminho da foto');
select is((select count(*)::int from public.leads where id = :'lead_x'), 0, 'lead apagado');
select is((select count(*)::int from public.conversas where lead_id = :'lead_x'), 0, 'conversas apagadas');
select is((select count(*)::int from public.mensagens where conversa_id = any(:'convs_x'::uuid[])), 0, 'mensagens apagadas');
select is((select count(*)::int from public.lead_tags where lead_id = :'lead_x'), 0, 'tags do lead apagadas');
select is((select count(*)::int from public.lead_movimentos where lead_id = :'lead_x'), 0, 'movimentos apagados');
select is((select count(*)::int from public.automacao_eventos where lead_id = :'lead_x'), 0, 'eventos apagados');
select is((select count(*)::int from public.automacao_execucoes where lead_id = :'lead_x'), 0, 'execuções apagadas');
select is((select count(*)::int from public.automacao_passos where lead_id = :'lead_x'), 0, 'passos apagados');
select is((select count(*)::int from public.automacao_gatilhos_ignorados where lead_id = :'lead_x'), 0, 'gatilhos ignorados apagados');
select is((select count(*)::int from public.leads where conta_id = :'conta'), 4, 'os outros leads ficam');
select is((select count(*)::int from public.tags where conta_id = :'conta'), 1, 'a tag em si fica');

-- ---------------------------------------------------------------------------
-- 8. RLS e tenho_permissao
-- ---------------------------------------------------------------------------
select array_agg(id order by id) as esp_msg from public.conversas where id in (:'conv_livre', :'conv_meu') \gset
select array_agg(id order by id) as esp_todas from public.conversas where id in (:'conv_livre', :'conv_outro') \gset
select count(*)::int as n_cargos_a from public.cargos where conta_id = :'conta' \gset
select count(*)::int as n_chaves_b from public.cargo_permissoes where conta_id = :'conta_b' \gset

set local role authenticated;

-- u_msg: só mensagens.ver, número Vendas, responsável por uma conversa no Suporte.
select set_config('request.jwt.claims', json_build_object('sub', :'u_msg', 'role', 'authenticated')::text, true);
select is(public.tenho_permissao('mensagens.ver'), true, 'tenho_permissao: true com a chave');
select is(public.tenho_permissao('funil.ver'), false, 'tenho_permissao: false sem a chave');
select is(public.sou_admin(), false, 'sou_admin: false sem acesso total');
select is((select array_agg(id order by id) from public.conversas), :'esp_msg'::uuid[],
  'mensagens.ver: vê a sem responsável do seu número e a sua; não a de outro nem a de número que não é seu');
select is((select count(*)::int from public.mensagens), 2, 'mensagens.ver: lê as mensagens das conversas visíveis');
select is((select array_agg(conversa_id order by conversa_id) from public.conversa_previas), :'esp_msg'::uuid[],
  'mensagens.ver: lê a prévia só das conversas visíveis');
select is((select count(*)::int from public.leads), 2, 'lê os leads das conversas visíveis (painel do lead)');
select is(public.pode_ver_conversa(:'conv_outro'), false, 'pode_ver_conversa: false para a de outro sem ver_todas');
select is(public.pode_ver_conversa(:'conv_sup'), false, 'pode_ver_conversa: false em número que não é seu');
select is(public.pode_ver_conversa(:'conv_meu'), true, 'pode_ver_conversa: true quando é o responsável');
select is((select count(*)::int from storage.objects where bucket_id = 'midias'), 1, 'lê a mídia da conversa visível');
select is((select count(*)::int from public.cargos), :n_cargos_a, 'vê os cargos da própria conta');
select ok((select count(*) from public.cargo_permissoes) > 0 and (select bool_and(conta_id = :'conta') from public.cargo_permissoes),
  'vê as chaves só da própria conta');
select is((select count(*)::int from public.automacoes), 1, 'sem automacoes.ver: só o fluxo ativo');
select is((select count(*)::int from public.automacao_rascunhos), 0, 'sem automacoes.ver: nenhum rascunho');
select is((select count(*)::int from public.automacao_versoes), 0, 'sem automacoes.ver: nenhuma versão');
select is((select count(*)::int from storage.objects where bucket_id = 'midias' and name like '%/automacoes/%'), 0,
  'sem automacoes.ver: não lê a pasta de mídias dos fluxos');
select throws_ok(format('select public.salvar_cargo(%L, null, %L, array[]::text[])', :'conta', 'Hack'),
  '42501', null, 'authenticated não executa salvar_cargo');
select throws_ok(format('select public.excluir_cargo(%L, %L, null)', :'conta', :'g_nada'),
  '42501', null, 'authenticated não executa excluir_cargo');
select throws_ok(format('select * from public.excluir_lead(%L, %L, %L)', :'conta', :'lead_livre', array[:'conv_livre']::uuid[]),
  '42501', null, 'authenticated não executa excluir_lead');
select throws_ok(format('select public.criar_cargos_padrao(%L)', :'conta'),
  '42501', null, 'authenticated não executa criar_cargos_padrao');
select throws_ok(format('insert into public.cargos (conta_id, nome) values (%L, %L)', :'conta', 'Hack'),
  '42501', null, 'front não grava em cargos');
select throws_ok(format('update public.membros set cargo_id = %L', :'g_admin'),
  '42501', null, 'front não troca o próprio cargo');

-- u_funil: só funil.ver. Vê a conversa (e o lead) para o Funil, mas não as mensagens nem a mídia.
select set_config('request.jwt.claims', json_build_object('sub', :'u_funil', 'role', 'authenticated')::text, true);
select is((select array_agg(id) from public.conversas), array[:'conv_livre'::uuid], 'funil.ver: vê a conversa sem responsável do seu número');
select is((select count(*)::int from public.leads), 1, 'funil.ver: vê o lead dela');
select is(public.pode_ver_lead(:'lead_livre'), true, 'pode_ver_lead: true com funil.ver');
select is((select count(*)::int from public.mensagens), 0, 'sem mensagens.ver: não lê mensagens');
select is((select count(*)::int from public.conversa_previas), 0, 'sem mensagens.ver: não lê a prévia da conversa que vê');
select is((select count(*)::int from public.conversas where ultima_mensagem_previa is not null), 0,
  'e a coluna antiga em conversas não entrega a prévia');
select is((select count(*)::int from storage.objects where bucket_id = 'midias'), 0, 'sem mensagens.ver: não lê mídias');

-- u_nada: tem o número, mas o cargo não tem nenhum "ver".
select set_config('request.jwt.claims', json_build_object('sub', :'u_nada', 'role', 'authenticated')::text, true);
select is((select count(*)::int from public.conversas), 0, 'sem nenhum ver: nenhuma conversa, mesmo tendo o número');
select is((select count(*)::int from public.leads), 0, 'sem nenhum ver: nenhum lead');
select is((select count(*)::int from public.lead_movimentos), 0, 'sem nenhum ver: nenhum movimento');
select is(public.pode_ver_conversa(:'conv_livre'), false, 'pode_ver_conversa: false sem nenhum ver');
select is(public.pode_ver_lead(:'lead_livre'), false, 'pode_ver_lead: false sem nenhum ver');
select is(public.tenho_permissao('mensagens.ver'), false, 'tenho_permissao: false com cargo vazio');

-- u_todas: mensagens.ver + conversas.ver_todas no número Vendas.
select set_config('request.jwt.claims', json_build_object('sub', :'u_todas', 'role', 'authenticated')::text, true);
select is((select array_agg(id order by id) from public.conversas), :'esp_todas'::uuid[],
  'conversas.ver_todas: vê também a de outro no seu número, mas nada do número que não é seu');
select is((select count(*)::int from public.mensagens), 4, 'conversas.ver_todas: lê as mensagens delas');
select is((select count(*)::int from public.leads), 2, 'conversas.ver_todas: vê os leads delas');
select is(public.pode_ver_conversa(:'conv_outro'), true, 'pode_ver_conversa segue conversas.ver_todas');
select is(public.pode_ver_lead(:'lead_outro'), true, 'pode_ver_lead segue conversas.ver_todas');

-- u_auto: só automacoes.ver, sem número.
select set_config('request.jwt.claims', json_build_object('sub', :'u_auto', 'role', 'authenticated')::text, true);
select is((select count(*)::int from public.conversas), 0, 'automacoes.ver não dá conversas');
select is((select count(*)::int from public.automacoes), 2, 'automacoes.ver: vê todos os fluxos');
select is((select count(*)::int from public.automacao_rascunhos), 2, 'automacoes.ver: vê os rascunhos');
select is((select count(*)::int from public.automacao_versoes), 1, 'automacoes.ver: vê as versões');
select is((select count(*)::int from public.automacao_gatilhos_ignorados), 0, 'gatilhos ignorados do lead apagado sumiram');
select is((select count(*)::int from storage.objects where bucket_id = 'midias' and name like '%/automacoes/%'), 1,
  'automacoes.ver: lê a pasta de mídias dos fluxos');

-- Admin A: acesso total, sem linhas em cargo_permissoes.
select set_config('request.jwt.claims', json_build_object('sub', :'a1', 'role', 'authenticated')::text, true);
select is(public.tenho_permissao('leads.excluir'), true, 'tenho_permissao: acesso total tem qualquer chave');
select is(public.sou_admin(), true, 'sou_admin: true com acesso total');
select is((select count(*)::int from public.conversas), 4, 'admin vê todas as conversas da conta');
select is((select count(*)::int from public.mensagens), 6, 'admin lê todas as mensagens da conta');
select is((select count(*)::int from public.conversa_previas), 4, 'admin lê as prévias de todas as conversas da conta');
select is((select count(*)::int from public.automacao_rascunhos), 2, 'admin vê os rascunhos');

-- Admin B: isolamento.
select set_config('request.jwt.claims', json_build_object('sub', :'b2', 'role', 'authenticated')::text, true);
select is((select count(*)::int from public.cargos), 4, 'conta B vê só os próprios cargos');
select is((select count(*)::int from public.cargo_permissoes), :n_chaves_b, 'conta B vê só as próprias chaves');
select is(public.pode_ver_conversa(:'conv_livre'), false, 'pode_ver_conversa: false em outra conta, mesmo com acesso total');

-- Anônimo
reset role;
set local role anon;
select throws_ok('select count(*) from public.cargos', '42501', null, 'anon não lê cargos');
select throws_ok($$select public.tenho_permissao('mensagens.ver')$$, '42501', null, 'anon não executa tenho_permissao');

select * from finish();
rollback;
