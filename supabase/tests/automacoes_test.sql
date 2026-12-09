begin;
create extension if not exists pgtap with schema extensions;
select plan(198);

-- ---------------------------------------------------------------------------
-- Setup: conta A com admin (a1), atendentes a2 e a4 (acesso à conexão Vendas) e a3 (sem acesso).
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin.automacoes@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'at2@example.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'at3@example.test'),
  ('00000000-0000-0000-0000-0000000000a4', 'at4@example.test');
select public.criar_conta('00000000-0000-0000-0000-0000000000a1', 'admin.automacoes@example.test', 'Conta A', 'Admin A') as conta \gset
select id as cargo_atendente from public.cargos where conta_id = :'conta' and nome = 'Atendente' \gset
insert into public.membros (conta_id, usuario_id, cargo_id, nome, email) values
  (:'conta', '00000000-0000-0000-0000-0000000000a2', :'cargo_atendente', 'At 2', 'at2@example.test'),
  (:'conta', '00000000-0000-0000-0000-0000000000a3', :'cargo_atendente', 'At 3', 'at3@example.test'),
  (:'conta', '00000000-0000-0000-0000-0000000000a4', :'cargo_atendente', 'At 4', 'at4@example.test');
select id as funil from public.funis where conta_id = :'conta' \gset
select id as novo from public.etapas where funil_id = :'funil' and posicao = 1 \gset
select id as atendimento from public.etapas where funil_id = :'funil' and posicao = 2 \gset
select id as ganho from public.etapas where funil_id = :'funil' and tipo = 'ganho' \gset

\set c1 '00000000-0000-0000-0000-00000000c001'
\set c2 '00000000-0000-0000-0000-00000000c002'
\set t1 '00000000-0000-0000-0000-00000000f001'
\set t2 '00000000-0000-0000-0000-00000000f002'
\set a1 '00000000-0000-0000-0000-0000000000a1'
\set a2 '00000000-0000-0000-0000-0000000000a2'
\set a3 '00000000-0000-0000-0000-0000000000a3'
\set a4 '00000000-0000-0000-0000-0000000000a4'
\set fora '00000000-0000-0000-0000-0000000000ee'
\set A1 '00000000-0000-0000-0000-00000000a001'
\set A2 '00000000-0000-0000-0000-00000000a002'
\set A3 '00000000-0000-0000-0000-00000000a003'
\set A4 '00000000-0000-0000-0000-00000000a004'
\set A5 '00000000-0000-0000-0000-00000000a005'
\set A6 '00000000-0000-0000-0000-00000000a006'
\set A7 '00000000-0000-0000-0000-00000000a007'
\set grafo '{"nos":[{"id":"g","tipo":"gatilho","config":{}},{"id":"n1","tipo":"esperar_tempo","config":{}}],"arestas":[{"id":"e1","origem":"g","saida":"padrao","destino":"n1"}]}'
\set grafo_vazio '{"nos":[{"id":"g","tipo":"gatilho","config":{}}],"arestas":[]}'

insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  (:'c1', :'conta', 'Vendas', 'https://evo.example.test', 'vendas', :'funil'),
  (:'c2', :'conta', 'Suporte', 'https://evo.example.test', 'suporte', :'funil');
insert into public.usuario_conexoes (conta_id, usuario_id, conexao_id) values
  (:'conta', :'a2', :'c1'),
  (:'conta', :'a4', :'c1');
insert into public.tags (id, conta_id, nome, cor) values
  (:'t1', :'conta', 'Quente', 'vermelho'),
  (:'t2', :'conta', 'Frio', 'azul');

-- ---------------------------------------------------------------------------
-- 1. Outbox
-- ---------------------------------------------------------------------------
select * from public.registrar_mensagem_recebida(:'c1', '5511900000001', 'Ana', 'E1', false, 'texto', 'oi') \gset l1_
select is(
  (select count(*)::int from public.automacao_eventos
    where lead_id = :'l1_lead_id' and tipo = 'lead_entrou_etapa' and dados ->> 'motivo' = 'entrada' and dados ->> 'etapa_id' = :'novo'),
  1, 'lead novo: evento lead_entrou_etapa (entrada) pelo trigger de lead_movimentos');
select is(
  (select dados ->> 'conexao_id' from public.automacao_eventos where lead_id = :'l1_lead_id' and tipo = 'lead_novo'),
  :'c1', 'lead novo: evento lead_novo com a conexão');
select is(
  (select dados ->> 'mensagem_id' from public.automacao_eventos where lead_id = :'l1_lead_id' and tipo = 'mensagem_recebida'),
  :'l1_mensagem_id', 'mensagem do lead: evento mensagem_recebida');

select public.registrar_mensagem_recebida(:'c1', '5511900000001', 'Ana', 'E2', false, 'texto', 'tudo bem?');
select is((select count(*)::int from public.automacao_eventos where lead_id = :'l1_lead_id' and tipo = 'lead_novo'), 1,
  'segunda mensagem não gera outro lead_novo');
select is((select count(*)::int from public.automacao_eventos where lead_id = :'l1_lead_id' and tipo = 'mensagem_recebida'), 2,
  'segunda mensagem gera outro mensagem_recebida');

select public.registrar_mensagem_recebida(:'c1', '5511900000001', null, 'E3', true, 'texto', 'resposta do celular');
select public.registrar_mensagem_enviada(:'conta', :'l1_conversa_id', :'a1', 'texto', 'do crm');
select is((select count(*)::int from public.automacao_eventos where lead_id = :'l1_lead_id' and tipo = 'mensagem_recebida'), 2,
  'mensagens de saída (celular e CRM) não geram evento');

insert into public.lead_tags (conta_id, lead_id, tag_id) values (:'conta', :'l1_lead_id', :'t2');
select is((select dados ->> 'tag_id' from public.automacao_eventos where lead_id = :'l1_lead_id' and tipo = 'tag_aplicada'),
  :'t2', 'tag aplicada gera evento tag_aplicada');

select public.mover_lead(:'conta', :'l1_lead_id', :'atendimento', 'manual', :'a1');
select is(
  (select count(*)::int from public.automacao_eventos
    where lead_id = :'l1_lead_id' and tipo = 'lead_entrou_etapa' and dados ->> 'motivo' = 'manual' and dados ->> 'etapa_id' = :'atendimento'),
  1, 'movimento manual gera lead_entrou_etapa');

select is(public.automacoes_consumir_eventos(1000), 6, 'consumidor processa os eventos pendentes');
select is((select count(*)::int from public.automacao_eventos where processado_em is null), 0, 'todos os eventos ficam processados');
select is((select count(*)::int from public.automacao_execucoes), 0, 'sem fluxo ativo, nenhuma execução');

-- ---------------------------------------------------------------------------
-- 2. Fluxos e casamento de gatilhos
-- ---------------------------------------------------------------------------
insert into public.automacoes (id, conta_id, nome) values
  (:'A1', :'conta', 'Entrou em atendimento'),
  (:'A2', :'conta', 'Lead novo no suporte'),
  (:'A3', :'conta', 'Perguntou preço'),
  (:'A4', :'conta', 'Tag quente'),
  (:'A5', :'conta', 'Manual'),
  (:'A6', :'conta', 'Manual vazio');

select public.publicar_automacao(:'conta', :'A1', :'grafo'::jsonb, 'lead_entrou_etapa',
  jsonb_build_object('etapaId', :'atendimento', 'motivos', jsonb_build_array('manual')), 'apos_terminar',
  '{"etapaFinal": true, "saiuEtapaGatilho": true}'::jsonb, :'a1') as v_a1 \gset
select public.publicar_automacao(:'conta', :'A2', :'grafo'::jsonb, 'lead_novo',
  jsonb_build_object('conexaoId', :'c2'), 'apos_terminar', '{}'::jsonb, :'a1');
select public.publicar_automacao(:'conta', :'A3', :'grafo'::jsonb, 'mensagem_recebida',
  '{"palavraChave": "Preço"}'::jsonb, 'reiniciar', '{}'::jsonb, :'a1');
select public.publicar_automacao(:'conta', :'A4', :'grafo'::jsonb, 'tag_aplicada',
  jsonb_build_object('tagId', :'t1'), 'uma_vez', '{}'::jsonb, :'a1');
select public.publicar_automacao(:'conta', :'A5', :'grafo'::jsonb, 'manual', '{}'::jsonb, 'apos_terminar',
  jsonb_build_object('etapaFinal', false, 'humanoRespondeu', true, 'tagId', :'t1'), :'a1');
select public.publicar_automacao(:'conta', :'A6', :'grafo_vazio'::jsonb, 'manual', '{}'::jsonb, 'apos_terminar', '{}'::jsonb, :'a1');

select is((select status::text from public.automacoes where id = :'A1'), 'ativa', 'publicar fluxo em rascunho o deixa ativa');
select is((select numero from public.automacao_versoes where id = :'v_a1'), 1, 'primeira versão tem número 1');
select is((select grafo from public.automacao_rascunhos where automacao_id = :'A1'), :'grafo'::jsonb, 'rascunho fica igual ao publicado');

-- lead_entrou_etapa (motivo manual)
select public.mover_lead(:'conta', :'l1_lead_id', :'novo', 'manual', :'a1');
select public.mover_lead(:'conta', :'l1_lead_id', :'atendimento', 'manual', :'a1');
select public.automacoes_consumir_eventos(100);
select is((select count(*)::int from public.automacao_execucoes where automacao_id = :'A1' and lead_id = :'l1_lead_id'), 1,
  'entrou na etapa com motivo do filtro: cria a execução');
select is(
  (select status || ':' || no_atual || ':' || etapa_referencia || ':' || conversa_id || ':' || versao_id || ':' || (proximo_em = now())
     from public.automacao_execucoes where automacao_id = :'A1' and lead_id = :'l1_lead_id'),
  'ativa:n1:' || :'atendimento' || ':' || :'l1_conversa_id' || ':' || :'v_a1' || ':true',
  'execução começa no nó após o gatilho, na versão publicada, com etapa e conversa de contexto');

-- lead_novo filtra pela conexão; lead_entrou_etapa filtra pelo motivo
select * from public.registrar_mensagem_recebida(:'c1', '5511900000002', 'Bia', 'E4', false, 'texto', 'olá') \gset l2_
select public.mover_lead(:'conta', :'l2_lead_id', :'atendimento', 'automacao', null);
select public.automacoes_consumir_eventos(100);
select is((select count(*)::int from public.automacao_execucoes where lead_id = :'l2_lead_id'), 0,
  'lead novo em outra conexão e movimento com motivo fora do filtro não disparam');
select * from public.registrar_mensagem_recebida(:'c2', '5511900000003', 'Caio', 'E5', false, 'texto', 'suporte') \gset l3_
select public.automacoes_consumir_eventos(100);
select is((select conversa_id from public.automacao_execucoes where automacao_id = :'A2' and lead_id = :'l3_lead_id'),
  :'l3_conversa_id'::uuid, 'lead novo na conexão do filtro dispara, com a conversa dessa conexão');

-- mensagem_recebida com palavra-chave (contém, sem diferenciar maiúsculas)
select public.registrar_mensagem_recebida(:'c1', '5511900000001', null, 'E6', false, 'texto', 'oi de novo');
select public.registrar_mensagem_recebida(:'c1', '5511900000002', null, 'E7', false, 'texto', 'qual o PREÇO?');
select public.automacoes_consumir_eventos(100);
select is((select count(*)::int from public.automacao_execucoes where automacao_id = :'A3'), 1,
  'só a mensagem que contém a palavra-chave dispara');
select is((select lead_id from public.automacao_execucoes where automacao_id = :'A3'), :'l2_lead_id'::uuid,
  'palavra-chave casa sem diferenciar maiúsculas');

-- tag_aplicada filtra pela tag
insert into public.lead_tags (conta_id, lead_id, tag_id) values (:'conta', :'l2_lead_id', :'t2');
select public.automacoes_consumir_eventos(100);
select is((select count(*)::int from public.automacao_execucoes where automacao_id = :'A4'), 0, 'outra tag não dispara');
insert into public.lead_tags (conta_id, lead_id, tag_id) values (:'conta', :'l2_lead_id', :'t1');
select public.automacoes_consumir_eventos(100);
select is((select count(*)::int from public.automacao_execucoes where automacao_id = :'A4' and lead_id = :'l2_lead_id'), 1,
  'tag do filtro dispara');

-- manual
select ok(public.disparar_automacao(:'conta', :'A5', :'l2_lead_id', :'l2_conversa_id', :'a2') is not null, 'disparo manual grava evento');
select public.automacoes_consumir_eventos(100);
select is(
  (select disparado_por || ':' || conversa_id from public.automacao_execucoes where automacao_id = :'A5' and lead_id = :'l2_lead_id'),
  :'a2' || ':' || :'l2_conversa_id', 'disparo manual cria execução com quem disparou e a conversa escolhida');
select is((select count(*)::int from public.automacao_execucoes where automacao_id = :'A5'), 1,
  'evento manual só casa com o fluxo indicado');
select throws_ok(format('select public.disparar_automacao(%L, %L, %L, null, null)', :'conta', :'A4', :'l2_lead_id'),
  '22023', 'gatilho_nao_manual', 'disparo manual de fluxo com outro gatilho falha');
select throws_ok(format('select public.disparar_automacao(%L, %L, %L, %L, null)', :'conta', :'A5', :'l2_lead_id', :'l1_conversa_id'),
  '22023', 'conversa_invalida', 'disparo manual com conversa de outro lead falha');
select throws_ok(format('select public.disparar_automacao(gen_random_uuid(), %L, %L, null, null)', :'A5', :'l2_lead_id'),
  'P0002', 'automacao_inexistente', 'disparo manual com conta errada falha');

-- fluxo sem ação depois do gatilho conclui na hora
select public.disparar_automacao(:'conta', :'A6', :'l2_lead_id', null, null);
select public.automacoes_consumir_eventos(100);
select is((select status || ':' || motivo_fim from public.automacao_execucoes where automacao_id = :'A6'), 'concluida:sem_acoes',
  'gatilho sem aresta: execução concluída na hora');

-- ---------------------------------------------------------------------------
-- 3. Reentrada, limite por hora e ignorados
-- ---------------------------------------------------------------------------
select public.mover_lead(:'conta', :'l1_lead_id', :'novo', 'manual', :'a1');
select public.mover_lead(:'conta', :'l1_lead_id', :'atendimento', 'manual', :'a1');
select public.automacoes_consumir_eventos(100);
select is((select count(*)::int from public.automacao_execucoes where automacao_id = :'A1' and lead_id = :'l1_lead_id'), 1,
  'apos_terminar: com execução ativa, não cria outra');
select is((select motivo from public.automacao_gatilhos_ignorados where automacao_id = :'A1' and lead_id = :'l1_lead_id'),
  'execucao_ativa', 'apos_terminar: gatilho ignorado registrado');

select id as exec_a1 from public.automacao_execucoes where automacao_id = :'A1' and lead_id = :'l1_lead_id' \gset
select ok(public.parar_execucao(:'conta', :'exec_a1', 'parada por Admin A'), 'parar execução ativa');
select ok(not public.parar_execucao(:'conta', :'exec_a1', 'de novo'), 'parar execução já terminada devolve false');
select is((select status || ':' || motivo_fim from public.automacao_execucoes where id = :'exec_a1'), 'cancelada:parada por Admin A',
  'execução parada fica cancelada com o motivo');
select public.mover_lead(:'conta', :'l1_lead_id', :'novo', 'manual', :'a1');
select public.mover_lead(:'conta', :'l1_lead_id', :'atendimento', 'manual', :'a1');
select public.automacoes_consumir_eventos(100);
select is((select count(*)::int from public.automacao_execucoes where automacao_id = :'A1' and lead_id = :'l1_lead_id'), 2,
  'apos_terminar: depois que termina, o lead entra de novo');
select public.mover_lead(:'conta', :'l1_lead_id', :'novo', 'manual', :'a1');
select public.mover_lead(:'conta', :'l1_lead_id', :'atendimento', 'manual', :'a1');
select public.automacoes_consumir_eventos(100);
select is((select count(*)::int from public.automacao_gatilhos_ignorados where automacao_id = :'A1' and lead_id = :'l1_lead_id'), 1,
  'gatilho ignorado de novo pelo mesmo motivo dentro de 1 hora não é gravado outra vez');

-- uma_vez
select id as exec_a4 from public.automacao_execucoes where automacao_id = :'A4' \gset
select public.parar_execucao(:'conta', :'exec_a4', 'fim');
delete from public.lead_tags where lead_id = :'l2_lead_id' and tag_id = :'t1';
insert into public.lead_tags (conta_id, lead_id, tag_id) values (:'conta', :'l2_lead_id', :'t1');
select public.automacoes_consumir_eventos(100);
select is((select count(*)::int from public.automacao_execucoes where automacao_id = :'A4'), 1, 'uma_vez: nunca entra de novo');
select is((select motivo from public.automacao_gatilhos_ignorados where automacao_id = :'A4'), 'ja_executou',
  'uma_vez: ignorado com motivo ja_executou');

-- reiniciar
select id as exec_a3_velha from public.automacao_execucoes where automacao_id = :'A3' \gset
select public.registrar_mensagem_recebida(:'c1', '5511900000002', null, 'E8', false, 'texto', 'e o preço?');
select public.automacoes_consumir_eventos(100);
select is((select status || ':' || motivo_fim from public.automacao_execucoes where id = :'exec_a3_velha'), 'cancelada:reiniciada',
  'reiniciar: a execução ativa é cancelada');
select is((select count(*)::int from public.automacao_execucoes where automacao_id = :'A3' and status = 'ativa'), 1,
  'reiniciar: uma nova começa');

-- índice único parcial
select throws_ok(
  format($q$insert into public.automacao_execucoes (conta_id, automacao_id, versao_id, lead_id, status)
            select conta_id, automacao_id, versao_id, lead_id, 'esperando' from public.automacao_execucoes
             where automacao_id = %L and status = 'ativa'$q$, :'A3'),
  '23505', null, 'índice único: nunca duas execuções ativas do mesmo fluxo para o mesmo lead');

-- limite de 20 execuções criadas por lead por hora (somando fluxos)
select id as v_a6 from public.automacao_versoes where automacao_id = :'A6' \gset
insert into public.automacao_execucoes (conta_id, automacao_id, versao_id, lead_id, status, finalizado_em)
select :'conta', :'A6', :'v_a6', :'l3_lead_id', 'concluida', now()
  from generate_series(1, 20 - (select count(*)::int from public.automacao_execucoes where lead_id = :'l3_lead_id'));
select public.disparar_automacao(:'conta', :'A5', :'l3_lead_id', null, null);
select public.automacoes_consumir_eventos(100);
select is((select count(*)::int from public.automacao_execucoes where automacao_id = :'A5' and lead_id = :'l3_lead_id'), 0,
  'limite por hora: a 21ª execução do lead não é criada');
select is((select motivo from public.automacao_gatilhos_ignorados where automacao_id = :'A5' and lead_id = :'l3_lead_id'),
  'limite_execucoes', 'limite por hora: ignorado com motivo limite_execucoes');

-- ---------------------------------------------------------------------------
-- 4. Reivindicar e lease
-- ---------------------------------------------------------------------------
select is((select status::text from public.pausar_automacao(:'conta', :'A2')), 'pausada', 'pausar_automacao pausa o fluxo');
select ok((select bool_and(pausada) from public.automacao_execucoes where automacao_id = :'A2' and status in ('ativa', 'esperando')),
  'pausar tira as execuções do fluxo da fila (pausada = true)');
savepoint por_conta;
select is((select count(*)::int from public.automacoes_reivindicar(100, 120, 2)), 2,
  'justiça entre contas: no máximo p_por_conta execuções da mesma conta por volta');
rollback to savepoint por_conta;
create temp table r1 as select * from public.automacoes_reivindicar(100, 120);
select is((select count(*)::int from r1),
  (select count(*)::int from public.automacao_execucoes x join public.automacoes a on a.id = x.automacao_id
    where x.status in ('ativa', 'esperando') and a.status = 'ativa'),
  'reivindica todas as execuções vencidas de fluxos ativos');
select ok((select count(*) from r1) >= 3, 'há execuções reivindicadas');
select ok(not exists (select 1 from r1 where automacao_id = :'A2'), 'fluxo pausado não é reivindicado');
select ok(not exists (select 1 from r1 where trava_token is null or grafo is null or saida is null or gatilho_tipo is null),
  'reivindicar devolve token, grafo, saída e gatilho');
select is((select count(*)::int from public.automacoes_reivindicar(100, 120)), 0, 'execução com lease válido não é reivindicada de novo');

select id as exec_x, trava_token as tok_x_velho from r1 where automacao_id = :'A5' \gset
update public.automacao_execucoes set trava_ate = now() - interval '1 second' where id = :'exec_x';
create temp table r2 as select * from public.automacoes_reivindicar(100, 120);
select is((select count(*)::int from r2), 1, 'lease vencido: a execução volta a ser reivindicada');
select trava_token as tok_x from r2 \gset
select isnt(:'tok_x'::uuid, :'tok_x_velho'::uuid, 'nova reivindicação gera token novo');

select throws_ok(format('select public.automacao_registrar_passo(%L, %L, %L, %L, %L)', :'exec_x', :'tok_x_velho', 'n1', 'esperar_tempo', 'ok'),
  '55000', 'lease_perdido', 'registrar passo com token antigo: lease_perdido');
select public.automacao_registrar_passo(:'exec_x', :'tok_x', 'n1', 'enviar_mensagem', 'iniciado') as passo_x \gset
select is((select status::text from public.automacao_passos where id = :'passo_x'), 'iniciado', 'abre passo iniciado');

-- queda do worker: a retomada vê o passo iniciado do nó atual
update public.automacao_execucoes set trava_ate = now() - interval '1 second' where id = :'exec_x';
create temp table r3 as select * from public.automacoes_reivindicar(100, 120);
select is((select passo_iniciado_id from r3 where id = :'exec_x'), :'passo_x'::uuid, 'retomada devolve o passo iniciado do nó atual');
select is((select agora_banco from r3 where id = :'exec_x'), now(), 'reivindicar devolve o relógio do banco (agora_banco)');
select trava_token as tok_x3 from r3 where id = :'exec_x' \gset
select public.automacao_registrar_passo(:'exec_x', :'tok_x3', 'n1', 'enviar_mensagem', 'ok', 'padrao', null, null, :'passo_x');
select is((select status || ':' || saida || ':' || (finalizado_em is not null) from public.automacao_passos where id = :'passo_x'),
  'ok:padrao:true', 'fecha o passo com status e saída');
select throws_ok(format('select public.automacao_registrar_passo(%L, %L, %L, %L, %L, null, null, null, %L)',
    :'exec_x', :'tok_x3', 'n1', 'enviar_mensagem', 'ok', :'passo_x'),
  'P0002', 'passo_inexistente', 'não fecha de novo um passo já fechado');

select throws_ok(format('select public.automacao_avancar(%L, %L, %L, null, %L, %L)', :'exec_x', :'tok_x3', 'n2', '{"tipo": "tempo"}', 'esperando'),
  '22023', 'espera_invalida', 'espera nova sem duração nem fim é recusada');
select throws_ok(format('select public.automacao_avancar(%L, %L, %L, null, %L, %L)', :'exec_x', :'tok_x3', 'n2',
    '{"tipo": "tempo", "duracao_ms": -1}', 'esperando'),
  '22023', 'espera_invalida', 'duração negativa é recusada');
-- O motor manda só a duração: início, fim e proximo_em saem do relógio do banco (o "ate" do motor é ignorado).
select public.automacao_avancar(:'exec_x', :'tok_x3', 'n2', null,
  '{"tipo": "tempo", "duracao_ms": 3600000, "desde": "2000-01-01T00:00:00Z"}'::jsonb, 'esperando');
select is(
  (select status || ':' || no_atual || ':' || (trava_token is null) || ':' || (esperando ->> 'tipo')
          || ':' || ((esperando ->> 'desde')::timestamptz = now())
          || ':' || ((esperando ->> 'ate')::timestamptz = now() + interval '1 hour')
          || ':' || (proximo_em = now() + interval '1 hour') || ':' || (esperando ? 'duracao_ms')
     from public.automacao_execucoes where id = :'exec_x'),
  'esperando:n2:true:tempo:true:true:true:false', 'avançar para espera: desde/ate/proximo_em pelo relógio do banco e solta o lease');
select throws_ok(format('select public.automacao_avancar(%L, %L, %L)', :'exec_x', :'tok_x3', 'n3'),
  '55000', 'lease_perdido', 'depois de soltar, o token não vale mais');

-- Passo fechado e lease solto sem avançar (queda entre as duas gravações, no código antigo): a próxima
-- reivindicação devolve a saída gravada, e o worker segue por ela sem rodar o nó de novo.
update public.automacao_execucoes set proximo_em = now(), status = 'ativa', esperando = null where id = :'exec_x';
select trava_token as tok_x4 from public.automacoes_reivindicar(100, 120) where id = :'exec_x' \gset
select public.automacao_registrar_passo(:'exec_x', :'tok_x4', 'n2', 'enviar_mensagem', 'ok', 'padrao');
update public.automacao_execucoes set trava_ate = now() - interval '1 second' where id = :'exec_x';
create temp table r4 as select * from public.automacoes_reivindicar(100, 120) where id = :'exec_x';
select is((select passo_final_status || ':' || passo_final_saida || ':' || (passo_iniciado_id is null) from r4), 'ok:padrao:true',
  'reivindicar devolve o passo final (com saída) do nó atual');
select trava_token as tok_x5 from r4 \gset

-- automacao_avancar fecha o passo e avança na mesma transação.
select public.automacao_registrar_passo(:'exec_x', :'tok_x5', 'n2', 'enviar_mensagem', 'iniciado') as passo_x5 \gset
select throws_ok(format('select public.automacao_avancar(%L, gen_random_uuid(), %L, p_passo_status => %L, p_passo_id => %L)',
    :'exec_x', 'n3', 'ok', :'passo_x5'),
  '55000', 'lease_perdido', 'avançar com token errado não fecha o passo');
select is((select status::text from public.automacao_passos where id = :'passo_x5'), 'iniciado', 'passo continua iniciado depois do erro');
update public.automacao_execucoes set trava_ate = now() + interval '5 seconds' where id = :'exec_x';
select public.automacao_avancar(:'exec_x', :'tok_x5', 'n3', p_passo_status => 'ok', p_passo_saida => 'padrao', p_passo_id => :'passo_x5');
select is(
  (select p.status || ':' || p.saida || ':' || x.no_atual || ':' || (x.trava_ate = now() + interval '120 seconds')
     from public.automacao_passos p join public.automacao_execucoes x on x.id = p.execucao_id where p.id = :'passo_x5'),
  'ok:padrao:n3:true', 'avançar fecha o passo iniciado, move a execução e renova o lease');
select public.automacao_avancar(:'exec_x', :'tok_x5', 'n4', p_passo_no_id => 'n3', p_passo_no_tipo => 'condicao',
  p_passo_status => 'ok', p_passo_saida => 'sim');
select is((select status || ':' || saida from public.automacao_passos where execucao_id = :'exec_x' and no_id = 'n3'), 'ok:sim',
  'avançar cria o passo final do nó que terminou');
select throws_ok(format('select public.automacao_avancar(%L, %L, %L, p_passo_status => %L)', :'exec_x', :'tok_x5', 'n5', 'ok'),
  '22023', 'passo_invalido', 'passo sem nó nem passo_id é recusado');
select public.automacao_avancar(:'exec_x', :'tok_x5', 'n4', null, '{"tipo": "tempo", "duracao_ms": 3600000}'::jsonb, 'esperando');

select id as exec_y, trava_token as tok_y from r1 where automacao_id = :'A1' \gset
select public.automacao_avancar(:'exec_y', :'tok_y', 'n2');
select is((select no_atual || ':' || (trava_token = :'tok_y') from public.automacao_execucoes where id = :'exec_y'), 'n2:true',
  'avançar para nó imediato mantém o lease');
select public.automacao_avancar(:'exec_y', :'tok_y', null, null, null, 'concluida', 'fim');
select is(
  (select status || ':' || motivo_fim || ':' || (trava_token is null) || ':' || (finalizado_em is not null) || ':' || (proximo_em is null)
     from public.automacao_execucoes where id = :'exec_y'),
  'concluida:fim:true:true:true', 'concluir encerra e solta o lease');

select id as exec_z, trava_token as tok_z from r1 where automacao_id = :'A3' \gset
select public.parar_execucao(:'conta', :'exec_z', 'parada por Admin A');
select throws_ok(format('select public.automacao_avancar(%L, %L, %L)', :'exec_z', :'tok_z', 'n2'),
  '55000', 'lease_perdido', 'execução parada durante o lease: lease_perdido');

-- soltar lease com espera crescente; 5ª tentativa vira erro
select public.disparar_automacao(:'conta', :'A5', :'l1_lead_id', null, null);
select public.automacoes_consumir_eventos(100);
select id as exec_w from public.automacao_execucoes where automacao_id = :'A5' and lead_id = :'l1_lead_id' \gset
select trava_token as tok_w from public.automacoes_reivindicar(100, 120) where id = :'exec_w' \gset
select is(public.automacao_soltar_lease(:'exec_w', :'tok_w', 'timeout')::text, 'ativa', 'soltar lease devolve o status');
select is(
  (select tentativas || ':' || (trava_token is null) || ':' || (proximo_em = now() + interval '30 seconds') || ':' || ultimo_erro
     from public.automacao_execucoes where id = :'exec_w'),
  '1:true:true:timeout', 'soltar lease incrementa tentativas e reagenda em 30 s');
update public.automacao_execucoes set tentativas = 4, proximo_em = now() where id = :'exec_w';
select trava_token as tok_w2 from public.automacoes_reivindicar(100, 120) where id = :'exec_w' \gset
select is(public.automacao_soltar_lease(:'exec_w', :'tok_w2', 'rede')::text, 'erro', '5ª tentativa termina em erro');
select is((select status || ':' || motivo_fim from public.automacao_execucoes where id = :'exec_w'), 'erro:falha_repetida',
  'erro por falha repetida');

-- ---------------------------------------------------------------------------
-- 5. Esperar resposta
-- ---------------------------------------------------------------------------
select public.disparar_automacao(:'conta', :'A5', :'l1_lead_id', null, null);
select throws_ok(format('select public.disparar_automacao(%L, %L, %L, null, null)', :'conta', :'A5', :'l1_lead_id'),
  '55000', 'execucao_ativa', 'disparo manual com outro disparo do mesmo fluxo ainda não consumido: execucao_ativa');
select public.automacoes_consumir_eventos(100);
select id as exec_v from public.automacao_execucoes where automacao_id = :'A5' and lead_id = :'l1_lead_id' and status = 'ativa' \gset
select throws_ok(format('select public.disparar_automacao(%L, %L, %L, null, null)', :'conta', :'A5', :'l1_lead_id'),
  '55000', 'execucao_ativa', 'disparo manual com execução ativa do fluxo para o lead: execucao_ativa');
select trava_token as tok_v from public.automacoes_reivindicar(100, 120) where id = :'exec_v' \gset
-- O lead já escreveu antes; o "desde" que viesse do motor seria ignorado.
select public.automacao_avancar(:'exec_v', :'tok_v', 'n1', null,
  jsonb_build_object('tipo', 'resposta', 'desde', '2000-01-01T00:00:00Z', 'duracao_ms', 86400000), 'esperando');
select is(
  (select (esperando ->> 'desde')::timestamptz = now()
      and (esperando ->> 'ate')::timestamptz = now() + interval '1 day'
      and (esperando ->> 'desde_evento')::bigint = (select max(id) from public.automacao_eventos where lead_id = :'l1_lead_id')
     from public.automacao_execucoes where id = :'exec_v'),
  true, 'esperar resposta grava desde/ate (relógio do banco) e o marco de chegada (último evento do lead)');
select ok((select proximo_em > now() from public.automacao_execucoes where id = :'exec_v'),
  'mensagens anteriores ao início da espera não contam como resposta');
-- Mensagem atrasada: o horário do WhatsApp é de 1 hora atrás, mas ela chegou depois do início da espera.
select public.registrar_mensagem_recebida(:'c1', '5511900000001', null, 'E9', false, 'texto', 'respondi', null, null, null,
  now() - interval '1 hour');
select public.automacoes_consumir_eventos(100);
select ok((select proximo_em <= now() from public.automacao_execucoes where id = :'exec_v'),
  'mensagem atrasada (horário antigo) que chega depois do início acorda o esperar resposta');
select ok(exists (
    select 1 from public.automacao_eventos e, public.automacao_execucoes x
     where x.id = :'exec_v' and e.lead_id = x.lead_id and e.tipo = 'mensagem_recebida'
       and e.id > (x.esperando ->> 'desde_evento')::bigint),
  'a resposta atrasada conta: evento de chegada depois do marco');

select trava_token as tok_v2 from public.automacoes_reivindicar(100, 120) where id = :'exec_v' \gset
select esperando ->> 'desde_evento' as marco_v, esperando ->> 'ate' as ate_v from public.automacao_execucoes where id = :'exec_v' \gset
select public.automacao_avancar(:'exec_v', :'tok_v2', 'n1', null, '{"tipo": "resposta"}'::jsonb, 'esperando');
select ok((select proximo_em = now() and status = 'esperando' and esperando ->> 'desde_evento' = :'marco_v'
                  and esperando ->> 'ate' = :'ate_v'
             from public.automacao_execucoes where id = :'exec_v'),
  'espera que continua mantém o marco e o fim, e acorda na hora se a resposta já chegou');

-- ---------------------------------------------------------------------------
-- 6. Condições de saída
-- ---------------------------------------------------------------------------
select public.mover_lead(:'conta', :'l1_lead_id', :'novo', 'manual', :'a1');
select public.mover_lead(:'conta', :'l1_lead_id', :'atendimento', 'manual', :'a1');
select public.automacoes_consumir_eventos(100);
select id as exec_s from public.automacao_execucoes where automacao_id = :'A1' and lead_id = :'l1_lead_id' and status = 'ativa' \gset
select is(public.automacao_checar_saida(:'exec_s'), null, 'sem condição de saída');
select public.mover_lead(:'conta', :'l1_lead_id', :'novo', 'manual', :'a1');
select is(public.automacao_checar_saida(:'exec_s'), 'saiu_etapa_gatilho', 'saiu da etapa do gatilho');
select public.mover_lead(:'conta', :'l1_lead_id', :'atendimento', 'manual', :'a1');
select trava_token as tok_s from public.automacoes_reivindicar(100, 120) where id = :'exec_s' \gset
select ok(public.automacao_mover_etapa(:'conta', :'exec_s', :'tok_s', 'm1', :'novo', 'n2'), 'nó mover_etapa move o lead');
select is((select status || ':' || saida || ':' || no_tipo from public.automacao_passos where execucao_id = :'exec_s' and no_id = 'm1'),
  'ok:padrao:mover_etapa', 'mover_etapa grava o passo na mesma transação');
select is((select no_atual || ':' || status from public.automacao_execucoes where id = :'exec_s'), 'n2:ativa',
  'mover_etapa avança para o próximo nó na mesma transação');
select is((select count(*)::int from public.lead_movimentos where lead_id = :'l1_lead_id' and motivo = 'automacao' and para_etapa_id = :'novo'),
  1, 'movimento da automação tem motivo automacao');
select is(public.automacao_checar_saida(:'exec_s'), null, 'movimento da própria execução atualiza etapa_referencia e não cancela');
select throws_ok(format('select public.automacao_mover_etapa(%L, %L, %L, %L, gen_random_uuid(), %L)', :'conta', :'exec_s', :'tok_s', 'm2', 'n3'),
  '22023', 'etapa_invalida', 'mover para etapa inexistente: etapa_invalida');
select is((select count(*)::int from public.automacao_passos where execucao_id = :'exec_s' and no_id = 'm2'), 0,
  'erro no mover_etapa não grava passo nem avança');

-- Tags (mesmo padrão: lease, efeito, passo e avanço numa transação).
select ok(public.automacao_remover_tag(:'conta', :'exec_s', :'tok_s', 'tg1', :'t2', 'n3'), 'remover_tag remove a tag');
select ok(not exists (select 1 from public.lead_tags where lead_id = :'l1_lead_id' and tag_id = :'t2'), 'tag removida');
select ok(public.automacao_aplicar_tag(:'conta', :'exec_s', :'tok_s', 'tg2', :'t2', 'n4'), 'aplicar_tag aplica a tag');
select ok(not public.automacao_aplicar_tag(:'conta', :'exec_s', :'tok_s', 'tg3', :'t2', 'n5'), 'aplicar_tag de novo: já tinha');
select is((select detalhe from public.automacao_passos where execucao_id = :'exec_s' and no_id = 'tg3'), 'lead_ja_tinha_a_tag',
  'aplicar_tag grava o passo');
select is((select no_atual from public.automacao_execucoes where id = :'exec_s'), 'n5', 'tags avançam a execução');
select throws_ok(format('select public.automacao_aplicar_tag(%L, %L, gen_random_uuid(), %L, %L, %L)', :'conta', :'exec_s', 'tg4', :'t2', 'n6'),
  '55000', 'lease_perdido', 'aplicar_tag confere o lease');
select throws_ok(format('select public.automacao_remover_tag(%L, %L, %L, %L, gen_random_uuid(), %L)', :'conta', :'exec_s', :'tok_s', 'tg5', 'n6'),
  '22023', 'tag_inexistente', 'remover tag inexistente: tag_inexistente');
select public.mover_lead(:'conta', :'l1_lead_id', :'ganho', 'manual', :'a1');
select is(public.automacao_checar_saida(:'exec_s'), 'etapa_final', 'lead em etapa ganho: etapa_final');

-- A5: etapaFinal desligada, humanoRespondeu ligada, tagId t1. Lead 1 está em ganho.
update public.automacao_execucoes set iniciado_em = clock_timestamp() where id = :'exec_v';
select is(public.automacao_checar_saida(:'exec_v'), null, 'etapaFinal desligada: etapa ganho não cancela');
insert into public.mensagens (conta_id, conversa_id, direcao, origem, tipo, texto, status, criado_em) values
  (:'conta', :'l1_conversa_id', 'saida', 'automacao', 'texto', 'auto', 'enviada', clock_timestamp()),
  (:'conta', :'l1_conversa_id', 'saida', 'crm', 'texto', 'sem autor', 'enviada', clock_timestamp());
select is(public.automacao_checar_saida(:'exec_v'), null, 'mensagem de automação ou sem autor não conta como humano');
insert into public.lead_tags (conta_id, lead_id, tag_id) values (:'conta', :'l1_lead_id', :'t1');
select is(public.automacao_checar_saida(:'exec_v'), 'tag', 'lead com a tag de saída');
delete from public.lead_tags where lead_id = :'l1_lead_id' and tag_id = :'t1';
select public.registrar_mensagem_recebida(:'c1', '5511900000001', null, 'E10', true, 'texto', 'humano pelo celular');
select is(public.automacao_checar_saida(:'exec_v'), 'humano_respondeu', 'humano respondeu pelo celular');

-- ---------------------------------------------------------------------------
-- 7. Rodízio e definir responsável
-- ---------------------------------------------------------------------------
select * from public.registrar_mensagem_recebida(:'c1', '5511900000004', 'Davi', 'E11', false, 'texto', 'oi') \gset l4_
select public.disparar_automacao(:'conta', :'A5', :'l4_lead_id', null, null);
select public.automacoes_consumir_eventos(100);
select id as exec_r from public.automacao_execucoes where automacao_id = :'A5' and lead_id = :'l4_lead_id' \gset
select trava_token as tok_r from public.automacoes_reivindicar(100, 120) where id = :'exec_r' \gset

select is(
  (select status || ':' || usuario_id from public.automacao_rodizio(:'conta', :'exec_r', :'tok_r', 'r1', array[:'fora', :'a3', :'a2', :'a4']::uuid[], false, 'n9')),
  'ok:' || :'a2', 'rodízio pula quem não é membro e quem não tem acesso à conexão');
select is((select responsavel_id from public.conversas where id = :'l4_conversa_id'), :'a2'::uuid, 'rodízio atribui a conversa de contexto');
select is(
  (select usuario_id from public.automacao_rodizio(:'conta', :'exec_r', :'tok_r', 'r1', array[:'fora', :'a3', :'a2', :'a4']::uuid[], false, 'n9')),
  :'a4'::uuid, 'rodízio anda para o próximo');
select is(
  (select usuario_id from public.automacao_rodizio(:'conta', :'exec_r', :'tok_r', 'r1', array[:'fora', :'a3', :'a2', :'a4']::uuid[], false, 'n9')),
  :'a2'::uuid, 'rodízio volta ao começo da lista');
select is(
  (select status || ':' || detalhe from public.automacao_rodizio(:'conta', :'exec_r', :'tok_r', 'r1', array[:'fora', :'a3', :'a2', :'a4']::uuid[], true, 'n9')),
  'pulado:conversa_com_responsavel', 'soSemResponsavel com responsável: pulado');
select is((select ultimo_usuario_id from public.automacao_rodizio_ponteiros where automacao_id = :'A5' and no_id = 'r1'), :'a2'::uuid,
  'pulado não anda o ponteiro');
select is(
  (select status || ':' || detalhe from public.automacao_rodizio(:'conta', :'exec_r', :'tok_r', 'r1', array[:'a3', :'fora']::uuid[], false, 'n9')),
  'erro:nenhum_elegivel', 'ninguém elegível: erro');
select is(
  (select usuario_id from public.automacao_rodizio(:'conta', :'exec_r', :'tok_r', 'r2', array[:'a1']::uuid[], false, 'n9')),
  :'a1'::uuid, 'admin sempre tem acesso à conexão');
select is((select count(*)::int from public.automacao_passos where execucao_id = :'exec_r' and no_tipo = 'rodizio'), 6,
  'cada chamada do rodízio grava o seu passo na mesma transação do ponteiro');
select throws_ok(format('select * from public.automacao_rodizio(%L, %L, gen_random_uuid(), %L, array[%L]::uuid[], false, %L)', :'conta', :'exec_r', 'r1', :'a2', 'n9'),
  '55000', 'lease_perdido', 'rodízio confere o lease');

select is(
  (select status || ':' || detalhe from public.automacao_definir_responsavel(:'conta', :'exec_r', :'tok_r', 'd1', :'a3', false, 'n9')),
  'erro:sem_acesso_conexao', 'definir responsável sem acesso à conexão: erro');
select is(
  (select status || ':' || detalhe from public.automacao_definir_responsavel(:'conta', :'exec_r', :'tok_r', 'd2', :'fora', false, 'n9')),
  'erro:membro_inexistente', 'definir responsável que não é membro: erro');
select is(
  (select status || ':' || usuario_id from public.automacao_definir_responsavel(:'conta', :'exec_r', :'tok_r', 'd3', :'a4', false, 'n9')),
  'ok:' || :'a4', 'definir responsável');
select is((select responsavel_id from public.conversas where id = :'l4_conversa_id'), :'a4'::uuid, 'responsável gravado na conversa');
select is((select status || ':' || detalhe from public.automacao_passos where execucao_id = :'exec_r' and no_id = 'd2'),
  'erro:membro_inexistente', 'definir responsável grava o passo');
select is(
  (select status::text from public.automacao_definir_responsavel(:'conta', :'exec_r', :'tok_r', 'd4', :'a2', true, 'n9')),
  'pulado', 'definir responsável com soSemResponsavel e conversa com dono: pulado');

-- Elegível = acesso total, ou o número e mensagens.ver no cargo (regra da transferência manual).
-- a4 tem o número Vendas; com um cargo sem mensagens.ver deixa de ser elegível.
select public.salvar_cargo(:'conta', null, 'Só funil', array['funil.ver']) as cargo_so_funil \gset
select cargo_id as cargo_a4 from public.membros where usuario_id = :'a4' \gset
update public.membros set cargo_id = :'cargo_so_funil' where usuario_id = :'a4';
select is(
  (select status || ':' || detalhe from public.automacao_rodizio(:'conta', :'exec_r', :'tok_r', 'r3', array[:'a4']::uuid[], false, 'n9')),
  'erro:nenhum_elegivel', 'rodízio pula quem tem o número mas não tem mensagens.ver');
select is(
  (select usuario_id from public.automacao_rodizio(:'conta', :'exec_r', :'tok_r', 'r3', array[:'a4', :'a2']::uuid[], false, 'n9')),
  :'a2'::uuid, 'rodízio passa para o próximo com mensagens.ver');
select is(
  (select status || ':' || detalhe from public.automacao_definir_responsavel(:'conta', :'exec_r', :'tok_r', 'd5', :'a4', false, 'n9')),
  'erro:sem_acesso_conexao', 'definir responsável sem mensagens.ver: sem_acesso_conexao');
update public.membros set cargo_id = :'cargo_a4' where usuario_id = :'a4';

-- ---------------------------------------------------------------------------
-- 8. Ritmo por conexão e teto por lead
-- ---------------------------------------------------------------------------
select is(public.automacao_reservar_envio(:'c1', 2000), null, 'primeiro envio sai na hora');
select ok(public.automacao_reservar_envio(:'c1', 2000) > clock_timestamp(), 'segundo envio na janela devolve quando tentar');
select is(public.automacao_reservar_envio(:'c2', 2000), null, 'outra conexão tem ritmo próprio');
update public.conexao_ritmo_envio set proximo_envio_em = clock_timestamp() - interval '1 second' where conexao_id = :'c1';
select is(public.automacao_reservar_envio(:'c1', 2000), null, 'passada a janela, pode enviar');
select throws_ok('select public.automacao_reservar_envio(gen_random_uuid(), 2000)', 'P0002', 'conexao_inexistente',
  'reservar envio em conexão inexistente falha');

-- ---------------------------------------------------------------------------
-- 9. Horário comercial (America/Sao_Paulo)
-- ---------------------------------------------------------------------------
select ok(public.horario_comercial_aberto(:'conta', '2026-12-13 03:00-03'), 'conta sem faixas: sempre aberto');
select is(public.proxima_abertura(:'conta', '2026-12-13 03:00-03'), '2026-12-13 03:00-03'::timestamptz, 'sem faixas: próxima abertura é agora');
select public.salvar_horario_comercial(:'conta', '[
  {"diaSemana": 1, "inicio": "09:00", "fim": "12:00"}, {"diaSemana": 1, "inicio": "13:00", "fim": "18:00"},
  {"diaSemana": 2, "inicio": "09:00", "fim": "12:00"}, {"diaSemana": 2, "inicio": "13:00", "fim": "18:00"},
  {"diaSemana": 3, "inicio": "09:00", "fim": "12:00"}, {"diaSemana": 3, "inicio": "13:00", "fim": "18:00"},
  {"diaSemana": 4, "inicio": "09:00", "fim": "12:00"}, {"diaSemana": 4, "inicio": "13:00", "fim": "18:00"},
  {"diaSemana": 5, "inicio": "09:00", "fim": "12:00"}, {"diaSemana": 5, "inicio": "13:00", "fim": "18:00"},
  {"diaSemana": 6, "inicio": "20:00", "fim": "24:00"}
]'::jsonb);
select is((select count(*)::int from public.horarios_comerciais where conta_id = :'conta'), 11, 'faixas salvas');
select ok(public.horario_comercial_aberto(:'conta', '2026-12-07 10:00-03'), 'segunda 10h: aberto');
select ok(public.horario_comercial_aberto(:'conta', '2026-12-07 13:00+00'), 'segunda 13h UTC = 10h em São Paulo: aberto');
select ok(not public.horario_comercial_aberto(:'conta', '2026-12-07 12:30-03'), 'segunda 12h30 (almoço): fechado');
select ok(not public.horario_comercial_aberto(:'conta', '2026-12-07 18:00-03'), 'fim da faixa é exclusivo');
select ok(public.horario_comercial_aberto(:'conta', '2026-12-12 23:59-03'), 'faixa até 24:00');
select is(public.proxima_abertura(:'conta', '2026-12-07 10:00-03'), '2026-12-07 10:00-03'::timestamptz, 'aberto: próxima abertura é o próprio instante');
select is(public.proxima_abertura(:'conta', '2026-12-07 12:30-03'), '2026-12-07 13:00-03'::timestamptz, 'próxima abertura no mesmo dia');
select is(public.proxima_abertura(:'conta', '2026-12-11 19:00-03'), '2026-12-12 20:00-03'::timestamptz, 'sexta à noite abre sábado 20h');
select is(public.proxima_abertura(:'conta', '2026-12-13 01:00-03'), '2026-12-14 09:00-03'::timestamptz, 'domingo abre segunda 9h');
select throws_ok($$select public.salvar_horario_comercial(public.minha_conta(), '[]')$$, 'P0002', 'conta_inexistente', 'conta inexistente');
select throws_ok(format($q$select public.salvar_horario_comercial(%L, '[{"diaSemana":1,"inicio":"09:00","fim":"12:00"},{"diaSemana":1,"inicio":"11:00","fim":"13:00"}]')$q$, :'conta'),
  '22023', 'faixas_sobrepostas', 'faixas sobrepostas no mesmo dia falham');
select throws_ok(format($q$select public.salvar_horario_comercial(%L, '[{"diaSemana":1,"inicio":"12:00","fim":"09:00"}]')$q$, :'conta'),
  '22023', 'faixas_invalidas', 'início depois do fim falha');
select throws_ok(format($q$select public.salvar_horario_comercial(%L, '[{"diaSemana":7,"inicio":"09:00","fim":"12:00"}]')$q$, :'conta'),
  '22023', 'faixas_invalidas', 'dia da semana fora de 0..6 falha');
select throws_ok(format($q$select public.salvar_horario_comercial(%L, '[{"diaSemana":1,"inicio":"9:00","fim":"12:00"}]')$q$, :'conta'),
  '22023', 'faixas_invalidas', 'horário fora do formato HH:MM falha');
select is((select count(*)::int from public.horarios_comerciais where conta_id = :'conta'), 11, 'falha não apaga as faixas salvas');

-- ---------------------------------------------------------------------------
-- 10. Mensagens de automação
-- ---------------------------------------------------------------------------
select * from public.registrar_mensagem_recebida(:'c1', '5511900000005', 'Eva', 'E12', false, 'texto', 'oi') \gset l5_
select public.registrar_mensagem_enviada(:'conta', :'l5_conversa_id', null, 'texto', 'Olá da automação', null, null, null, 'automacao') as m_auto \gset
select is((select responsavel_id from public.conversas where id = :'l5_conversa_id'), null, 'automação não dá a posse da conversa');
select is((select nao_lidas from public.conversas where id = :'l5_conversa_id'), 1, 'automação não zera nao_lidas');
select is((select previa from public.conversa_previas where conversa_id = :'l5_conversa_id'), 'Olá da automação', 'prévia atualizada');
select is((select origem || ':' || status || ':' || (enviado_por is null) from public.mensagens where id = :'m_auto'),
  'automacao:pendente:true', 'mensagem gravada com origem automacao, pendente e sem autor');
select throws_ok(format('select public.registrar_mensagem_enviada(%L, %L, null, %L, %L, null, null, null, %L)', :'conta', :'l5_conversa_id', 'texto', 'x', 'lead'),
  '22023', 'origem_invalida', 'origem diferente de crm/automacao falha');

select ok((select duplicada from public.registrar_mensagem_recebida(:'c1', '5511900000005', null, 'AUT1', true, 'texto', 'Olá da automação')),
  'eco fromMe casa com a pendente de automação');
select is((select status || ':' || externo_id from public.mensagens where id = :'m_auto'), 'enviada:AUT1', 'pendente de automação vira enviada');
select is((select count(*)::int from public.mensagens where conversa_id = :'l5_conversa_id' and texto = 'Olá da automação'), 1, 'sem cópia do eco');

select public.registrar_mensagem_enviada(:'conta', :'l5_conversa_id', null, 'texto', 'vai falhar', null, null, null, 'automacao') as m_falha \gset
select public.falhar_envio(:'conta', :'m_falha', 'desconectado');
select is((select status::text from public.mensagens where id = :'m_falha'), 'falhou', 'falhar_envio aceita mensagem de automação');
select public.confirmar_envio(:'conta', :'m_falha', 'AUT2');
select is((select status::text from public.mensagens where id = :'m_falha'), 'enviada', 'confirmar_envio aceita mensagem de automação');

select public.disparar_automacao(:'conta', :'A5', :'l5_lead_id', null, null);
select public.automacoes_consumir_eventos(100);
select id as exec_e from public.automacao_execucoes where automacao_id = :'A5' and lead_id = :'l5_lead_id' \gset
select trava_token as tok_e from public.automacoes_reivindicar(100, 120) where id = :'exec_e' \gset
select * from public.automacao_iniciar_envio(:'conta', :'exec_e', :'tok_e', 'n1', 'texto', 'Oi Eva') \gset env_
select is((select status || ':' || no_tipo || ':' || mensagem_id from public.automacao_passos where id = :'env_passo_id'),
  'iniciado:enviar_mensagem:' || :'env_mensagem_id', 'iniciar envio grava o passo iniciado com a mensagem');
select is((select origem || ':' || status || ':' || conversa_id from public.mensagens where id = :'env_mensagem_id'),
  'automacao:pendente:' || :'l5_conversa_id', 'iniciar envio grava a mensagem pendente na conversa de contexto');
select is(public.automacao_envios_24h(:'l5_lead_id'), 3, 'conta as mensagens de automação do lead em 24 h');
select throws_ok(format('select * from public.automacao_iniciar_envio(%L, %L, gen_random_uuid(), %L, %L, %L)', :'conta', :'exec_e', 'n1', 'texto', 'x'),
  '55000', 'lease_perdido', 'iniciar envio confere o lease');
select is((select status || ':' || (passo_id is null) || ':' || (mensagem_id is null)
             from public.automacao_iniciar_envio(:'conta', :'exec_e', :'tok_e', 'n2', 'texto', 'Mais uma', p_teto_24h => 3)),
  'pulado:true:true', 'teto de 24 h conferido sob a trava do lead: devolve pulado');
select is(public.automacao_envios_24h(:'l5_lead_id'), 3, 'envio pulado pelo teto não grava mensagem');
select public.automacao_marcar_envio(:'exec_e', :'tok_e', :'env_passo_id');
select ok((select provedor_em = now() from public.automacao_passos where id = :'env_passo_id'), 'marcar envio grava provedor_em no passo');
update public.automacao_execucoes set trava_ate = now() - interval '1 second' where id = :'exec_e';
select ok((select passo_iniciado_provedor_em is not null from public.automacoes_reivindicar(100, 120) where id = :'exec_e'),
  'retomada devolve se o passo iniciado já foi ao provedor');

-- ---------------------------------------------------------------------------
-- 11. Ciclo de vida
-- ---------------------------------------------------------------------------
select public.marcar_precisa_revisao(:'conta', :'A1');
select ok((select precisa_revisao from public.automacoes where id = :'A1'), 'referência quebrada marca precisa_revisao');
select public.publicar_automacao(:'conta', :'A1', :'grafo'::jsonb, 'lead_entrou_etapa',
  jsonb_build_object('etapaId', :'atendimento'), 'apos_terminar', '{}'::jsonb, :'a1') as v_a1_2 \gset
select is((select numero from public.automacao_versoes where id = :'v_a1_2'), 2, 'nova publicação: versão N+1');
select is((select versao_publicada_id::text || ':' || precisa_revisao from public.automacoes where id = :'A1'), :'v_a1_2' || ':false',
  'publicar aponta a versão nova e zera precisa_revisao');
select is((select versao_id from public.automacao_execucoes where id = :'exec_s'), :'v_a1'::uuid, 'execução continua na versão em que começou');
select public.publicar_automacao(:'conta', :'A2', :'grafo'::jsonb, 'lead_novo', '{}'::jsonb, 'apos_terminar', '{}'::jsonb, :'a1');
select is((select status::text from public.automacoes where id = :'A2'), 'pausada', 'publicar fluxo pausado mantém pausado');

insert into public.automacoes (id, conta_id, nome) values (:'A7', :'conta', 'Sem versão');
select throws_ok(format($q$update public.automacoes set status = 'ativa' where id = %L$q$, :'A7'),
  '23514', null, 'ativar exige versão publicada');
select throws_ok(format('update public.automacao_versoes set numero = 99 where id = %L', :'v_a1'),
  '55000', 'versao_imutavel', 'versão publicada é imutável');
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a9', 'publicou@example.test');
select public.publicar_automacao(:'conta', :'A7', :'grafo'::jsonb, 'manual', '{}'::jsonb, 'apos_terminar', '{}'::jsonb,
  '00000000-0000-0000-0000-0000000000a9') as v_a7 \gset
select lives_ok($$delete from auth.users where id = '00000000-0000-0000-0000-0000000000a9'$$,
  'apagar do Auth o usuário que publicou uma versão funciona');
select is((select publicado_por from public.automacao_versoes where id = :'v_a7'), null, 'publicado_por vira null');
select public.pausar_automacao(:'conta', :'A7');

select throws_ok(format('select public.excluir_automacao(%L, %L)', :'conta', :'A1'), '55000', 'automacao_ativa', 'não exclui fluxo ativo');
select id as exec_a2 from public.automacao_execucoes where automacao_id = :'A2' and status = 'ativa' \gset
select public.excluir_automacao(:'conta', :'A2');
select ok((select excluido_em is not null from public.automacoes where id = :'A2'), 'exclusão lógica de fluxo pausado');
select is((select status || ':' || motivo_fim from public.automacao_execucoes where id = :'exec_a2'), 'cancelada:automacao_excluida',
  'excluir cancela as execuções ativas');
select throws_ok(format('select public.excluir_automacao(%L, %L)', :'conta', :'A2'), 'P0002', 'automacao_inexistente', 'não exclui duas vezes');
select public.excluir_automacao(:'conta', :'A7');
select ok((select excluido_em is not null from public.automacoes where id = :'A7'), 'exclui fluxo nunca publicado');

select public.pausar_automacao(:'conta', :'A5');
select throws_ok(format('select public.disparar_automacao(%L, %L, %L, null, null)', :'conta', :'A5', :'l1_lead_id'),
  '55000', 'automacao_inativa', 'disparo manual de fluxo pausado falha');

-- fluxo pausado não cria execuções novas
select public.registrar_mensagem_recebida(:'c1', '5511900000002', null, 'E13', false, 'texto', 'preço de novo?');
select public.pausar_automacao(:'conta', :'A3');
select public.automacoes_consumir_eventos(100);
select is((select count(*)::int from public.automacao_execucoes where automacao_id = :'A3' and lead_id = :'l2_lead_id'), 2,
  'fluxo pausado não cria execução nova');
select public.pausar_automacao(:'conta', :'A1');
select ok((select pausada from public.automacao_execucoes where id = :'exec_s'), 'pausar congela a execução em andamento');
update public.automacao_execucoes set trava_ate = now() - interval '1 second', proximo_em = now() where id = :'exec_s';
select ok(not exists (select 1 from public.automacoes_reivindicar(100, 120) where id = :'exec_s'),
  'execução de fluxo pausado não é reivindicada');
select is((select status::text from public.ativar_automacao(:'conta', :'A1')), 'ativa', 'ativar_automacao reativa o fluxo');
select ok((select not pausada from public.automacao_execucoes where id = :'exec_s'),
  'ativar devolve as execuções para a fila (pausada = false)');
insert into public.automacoes (id, conta_id, nome) values ('00000000-0000-0000-0000-00000000a00f', :'conta', 'Rascunho só');
select throws_ok($$select public.pausar_automacao(public.minha_conta(), gen_random_uuid())$$, 'P0002', 'automacao_inexistente',
  'pausar fluxo inexistente');
select throws_ok(format('select public.pausar_automacao(%L, %L)', :'conta', '00000000-0000-0000-0000-00000000a00f'),
  '55000', 'automacao_nao_publicada', 'pausar rascunho nunca publicado');
select throws_ok(format('select public.ativar_automacao(%L, %L)', :'conta', '00000000-0000-0000-0000-00000000a00f'),
  '55000', 'automacao_nao_publicada', 'ativar sem versão publicada');

-- limpeza
update public.automacao_eventos set processado_em = now() - interval '31 days' where id in (select id from public.automacao_eventos order by id limit 3);
update public.automacao_gatilhos_ignorados set criado_em = now() - interval '31 days' where automacao_id = :'A4';
select is(public.automacoes_limpar_eventos(), 4, 'limpeza apaga eventos processados e gatilhos ignorados com mais de 30 dias');
select is((select count(*)::int from public.automacao_gatilhos_ignorados where automacao_id = :'A4'), 0, 'ignorados antigos apagados');

-- ---------------------------------------------------------------------------
-- 12. Evento que falha não trava a fila
-- ---------------------------------------------------------------------------
insert into public.etapas (id, conta_id, funil_id, nome, posicao, tipo)
  values ('00000000-0000-0000-0000-00000000e001', :'conta', :'funil', 'Temporária', 90, 'normal');
insert into public.automacoes (id, conta_id, nome) values ('00000000-0000-0000-0000-00000000a008', :'conta', 'Entrou na temporária');
select public.publicar_automacao(:'conta', '00000000-0000-0000-0000-00000000a008', :'grafo'::jsonb, 'lead_entrou_etapa',
  '{"etapaId": "00000000-0000-0000-0000-00000000e001"}'::jsonb, 'apos_terminar', '{}'::jsonb, :'a1');
select public.mover_lead(:'conta', :'l4_lead_id', '00000000-0000-0000-0000-00000000e001', 'manual', :'a1');
select public.mover_lead(:'conta', :'l4_lead_id', :'novo', 'manual', :'a1');
delete from public.etapas where id = '00000000-0000-0000-0000-00000000e001';
-- Evento envenenado: conversa_id que não é uuid (o cast falha dentro do consumo).
insert into public.automacao_eventos (conta_id, tipo, lead_id, dados)
  values (:'conta', 'manual', :'l4_lead_id', jsonb_build_object('automacao_id', :'A6', 'conversa_id', 'nao-e-uuid')) returning id as ev_ruim \gset
select public.disparar_automacao(:'conta', :'A6', :'l5_lead_id', null, null) as ev_bom \gset
select lives_ok('select public.automacoes_consumir_eventos(100)', 'consumo não para no evento que falha');
select ok((select processado_em is not null and erro like '22P02:%' from public.automacao_eventos where id = :'ev_ruim'),
  'evento que falha fica processado com o código do erro');
select ok((select processado_em is not null and erro is null from public.automacao_eventos where id = :'ev_bom'),
  'evento seguinte é processado normalmente');
select ok(exists (select 1 from public.automacao_execucoes where evento_id = :'ev_bom'), 'evento seguinte cria a execução');
select is(
  (select count(*)::int || ':' || bool_and(etapa_referencia is null) from public.automacao_execucoes
    where automacao_id = '00000000-0000-0000-0000-00000000a008' and lead_id = :'l4_lead_id'),
  '1:true', 'etapa apagada antes do consumo: a execução nasce sem etapa de referência');
select is((select count(*)::int from public.automacao_eventos where processado_em is null), 0, 'nenhum evento fica preso na fila');

-- ---------------------------------------------------------------------------
-- 13. Gatilho "entrou em etapa final": etapaFinal não vale (ex.: pós-venda ao entrar em Ganho)
-- ---------------------------------------------------------------------------
insert into public.automacoes (id, conta_id, nome) values ('00000000-0000-0000-0000-00000000a009', :'conta', 'Pós-venda');
select public.publicar_automacao(:'conta', '00000000-0000-0000-0000-00000000a009', :'grafo'::jsonb, 'lead_entrou_etapa',
  jsonb_build_object('etapaId', :'ganho'), 'apos_terminar', '{"etapaFinal": true, "saiuEtapaGatilho": true}'::jsonb, :'a1');
select public.mover_lead(:'conta', :'l5_lead_id', :'ganho', 'manual', :'a1');
select public.automacoes_consumir_eventos(100);
select id as exec_pv from public.automacao_execucoes where automacao_id = '00000000-0000-0000-0000-00000000a009' and lead_id = :'l5_lead_id' \gset
select is(public.automacao_checar_saida(:'exec_pv'), null, 'gatilho em etapa ganho: etapaFinal não cancela a execução');
select public.mover_lead(:'conta', :'l5_lead_id', :'novo', 'manual', :'a1');
select is(public.automacao_checar_saida(:'exec_pv'), 'saiu_etapa_gatilho', 'as outras condições continuam valendo');

select * from finish();
rollback;
