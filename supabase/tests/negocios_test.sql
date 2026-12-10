begin;
create extension if not exists pgtap with schema extensions;
select plan(142);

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
\set grafo '{"nos":[{"id":"g","tipo":"gatilho","config":{}},{"id":"n1","tipo":"esperar_tempo","config":{}}],"arestas":[{"id":"e1","origem":"g","saida":"padrao","destino":"n1"}]}'

insert into auth.users (id, email) values
  (:'a1', 'admin.negocios@example.test'),
  (:'a2', 'at2.negocios@example.test'),
  (:'a3', 'at3.negocios@example.test'),
  (:'b1', 'admin.b.negocios@example.test');
select public.criar_conta(:'a1', 'admin.negocios@example.test', 'Conta A', 'Admin A') as conta \gset
select public.criar_conta(:'b1', 'admin.b.negocios@example.test', 'Conta B', 'Admin B') as conta_b \gset
select id as cargo_atendente from public.cargos where conta_id = :'conta' and nome = 'Atendente' \gset
insert into public.membros (conta_id, usuario_id, cargo_id, nome, email) values
  (:'conta', :'a2', :'cargo_atendente', 'At 2', 'at2.negocios@example.test'),
  (:'conta', :'a3', :'cargo_atendente', 'At 3', 'at3.negocios@example.test');

select id as funil from public.funis where conta_id = :'conta' \gset
select id as novo from public.etapas where funil_id = :'funil' and posicao = 1 \gset
select id as atendimento from public.etapas where funil_id = :'funil' and posicao = 2 \gset
select id as ganho from public.etapas where funil_id = :'funil' and tipo = 'ganho' \gset
select id as perdido from public.etapas where funil_id = :'funil' and tipo = 'perdido' \gset
select public.criar_funil(:'conta', 'Pós-venda') as funil2 \gset
select id as novo2 from public.etapas where funil_id = :'funil2' and posicao = 1 \gset
select id as atendimento2 from public.etapas where funil_id = :'funil2' and posicao = 2 \gset
select id as ganho2 from public.etapas where funil_id = :'funil2' and tipo = 'ganho' \gset
select id as funil_b from public.funis where conta_id = :'conta_b' \gset
select id as novo_b from public.etapas where funil_id = :'funil_b' and posicao = 1 \gset

insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  (:'c1', :'conta', 'Vendas', 'https://evo.example.test', 'vendas', :'funil'),
  (:'c2', :'conta', 'Suporte', 'https://evo.example.test', 'suporte', :'funil2'),
  (:'cb', :'conta_b', 'B', 'https://evo.example.test', 'b', :'funil_b');
insert into public.usuario_conexoes (conta_id, usuario_id, conexao_id) values (:'conta', :'a2', :'c1');

-- ---------------------------------------------------------------------------
-- 1. Entrada: lead novo ganha negócio na etapa de entrada do funil da conexão
-- ---------------------------------------------------------------------------
select * from public.registrar_mensagem_recebida(:'c1', '5511988880001', 'Ana', 'N1', false, 'texto', 'oi') \gset l1_
select id as n1 from public.negocios where lead_id = :'l1_lead_id' \gset
select ok(:'l1_lead_criado'::boolean and not :'l1_reentrou'::boolean, 'lead novo: lead_criado e sem reentrada');
select is((select count(*)::int from public.negocios where lead_id = :'l1_lead_id'), 1, 'lead novo: um negócio');
select is(
  (select funil_id || ':' || etapa_id || ':' || coalesce(titulo, '-') || ':' || coalesce(valor::text, '-') || ':'
          || coalesce(criado_por::text, '-') || ':' || coalesce(fechado_em::text, '-')
     from public.negocios where id = :'n1'),
  :'funil' || ':' || :'novo' || ':-:-:-:-', 'negócio na etapa de entrada, sem título, valor, autor nem fechamento');
select is(
  (select motivo || ':' || coalesce(de_etapa_id::text, '-') || ':' || para_etapa_id from public.lead_movimentos where negocio_id = :'n1'),
  'entrada:-:' || :'novo', 'movimento de entrada do negócio');
select is(
  (select negocio_id from public.automacao_eventos where lead_id = :'l1_lead_id' and tipo = 'lead_entrou_etapa'),
  :'n1'::uuid, 'evento de etapa leva o negócio');
select is(
  (select dados ->> 'negocio_id' from public.automacao_eventos where lead_id = :'l1_lead_id' and tipo = 'lead_entrou_etapa'),
  :'n1', 'evento de etapa leva o negócio também nos dados');
select is((select funil_id || ':' || etapa_id from public.leads where id = :'l1_lead_id'), :'funil' || ':' || :'novo',
  'colunas legadas do lead acompanham o negócio');
select is((select ultima_mensagem_em from public.negocios where id = :'n1'),
  (select ultima_mensagem_em from public.leads where id = :'l1_lead_id'), 'negócio copia a última mensagem do lead');

-- ---------------------------------------------------------------------------
-- 2. Com negócio aberto no funil da conexão: nada
-- ---------------------------------------------------------------------------
select * from public.registrar_mensagem_recebida(:'c1', '5511988880001', null, 'N2', false, 'texto', 'tudo bem?') \gset r2_
select ok(not :'r2_reentrou'::boolean, 'com negócio aberto: não reentra');
select is((select count(*)::int from public.negocios where lead_id = :'l1_lead_id'), 1, 'com negócio aberto: nenhum negócio novo');

-- ---------------------------------------------------------------------------
-- 3. mover_negocio: ganho manual preenche fechado_em e ganho_por
-- ---------------------------------------------------------------------------
select ok(public.mover_negocio(:'conta', :'n1', :'ganho', 'manual', :'a1'), 'mover para ganho');
select ok((select fechado_em is not null and ganho_por = :'a1'::uuid from public.negocios where id = :'n1'),
  'ganho manual: fechado_em e ganho_por = quem moveu');
select is(
  (select motivo || ':' || de_etapa_id || ':' || para_etapa_id || ':' || usuario_id from public.lead_movimentos
    where negocio_id = :'n1' and para_etapa_id = :'ganho'),
  'manual:' || :'novo' || ':' || :'ganho' || ':' || :'a1', 'movimento do negócio gravado com origem, destino e autor');
select ok(not public.mover_negocio(:'conta', :'n1', :'ganho', 'manual', :'a1'), 'mesma etapa: false');
select throws_ok(format('select public.mover_negocio(%L, %L, %L, %L, null)', :'conta_b', :'n1', :'ganho', 'manual'),
  'P0002', 'negocio_inexistente', 'mover_negocio confere a conta');
select throws_ok(format('select public.mover_negocio(%L, %L, %L, %L, null)', :'conta', :'n1', :'novo_b', 'manual'),
  '22023', 'etapa_invalida', 'etapa de outra conta: etapa_invalida');

-- from_me não cria negócio (lead sem negócio aberto)
select public.registrar_mensagem_recebida(:'c1', '5511988880001', null, 'N3', true, 'texto', 'obrigado!');
select is((select count(*)::int from public.negocios where lead_id = :'l1_lead_id'), 1, 'from_me não cria negócio');

-- ---------------------------------------------------------------------------
-- 4. Reentrada: negócio do funil fechado → negócio novo; o fechado fica como está
-- ---------------------------------------------------------------------------
select * from public.registrar_mensagem_recebida(:'c1', '5511988880001', null, 'N4', false, 'texto', 'quero mais') \gset r4_
select id as n2 from public.negocios where lead_id = :'l1_lead_id' and id <> :'n1' \gset
select ok(:'r4_reentrou'::boolean, 'negócio do funil fechado: reentrou');
select is((select etapa_id from public.negocios where id = :'n2'), :'novo'::uuid, 'negócio novo na etapa de entrada');
select is((select motivo::text from public.lead_movimentos where negocio_id = :'n2'), 'reentrada_automatica',
  'movimento de reentrada no negócio novo');
select is((select etapa_id from public.negocios where id = :'n1'), :'ganho'::uuid, 'negócio ganho não é reaberto');
select is((select etapa_id from public.leads where id = :'l1_lead_id'), :'novo'::uuid, 'lead aponta para o negócio aberto');

-- ---------------------------------------------------------------------------
-- 5. Lead com aberto em outro funil ganha negócio no funil da conexão (entrada, não reentrada)
-- ---------------------------------------------------------------------------
select * from public.registrar_mensagem_recebida(:'c2', '5511988880001', null, 'N5', false, 'texto', 'suporte') \gset r5_
select id as n3 from public.negocios where lead_id = :'l1_lead_id' and funil_id = :'funil2' \gset
select ok(not :'r5_reentrou'::boolean, 'primeiro negócio no funil da conexão: não é reentrada');
select is((select motivo::text from public.lead_movimentos where negocio_id = :'n3'), 'entrada', 'movimento de entrada');
select is((select etapa_id from public.negocios where id = :'n3'), :'novo2'::uuid, 'na entrada do funil da conexão');
select is((select count(*)::int from public.negocios where lead_id = :'l1_lead_id'), 3, 'lead com três negócios');
select is((select funil_id from public.leads where id = :'l1_lead_id'), :'funil2'::uuid,
  'lead aponta para o aberto mais recente');
select public.registrar_mensagem_recebida(:'c1', '5511988880001', null, 'N6', false, 'texto', 'de novo vendas');
select is((select count(*)::int from public.negocios where lead_id = :'l1_lead_id'), 3,
  'aberto no funil da conexão: nada, mesmo com outros funis');

-- ---------------------------------------------------------------------------
-- 6. Perdido, reabrir à mão, mudar de funil; ganho automático com o responsável da conversa
-- ---------------------------------------------------------------------------
select public.mover_negocio(:'conta', :'n2', :'perdido', 'manual', :'a1');
select ok((select fechado_em is not null and ganho_por is null from public.negocios where id = :'n2'),
  'perdido: fechado_em sem ganho_por');
select public.mover_negocio(:'conta', :'n2', :'atendimento', 'manual', :'a1');
select ok((select fechado_em is null and ganho_por is null and etapa_id = :'atendimento'::uuid from public.negocios where id = :'n2'),
  'reabrir à mão limpa fechado_em');
select public.mover_negocio(:'conta', :'n2', :'atendimento2', 'manual', :'a1');
select is((select funil_id from public.negocios where id = :'n2'), :'funil2'::uuid, 'mover para etapa de outro funil troca o funil');
select public.mover_negocio(:'conta', :'n2', :'atendimento', 'manual', :'a1');

update public.conversas set responsavel_id = :'a2' where id = :'l1_conversa_id';
update public.conversas set ultima_mensagem_em = now() + interval '1 hour' where id = :'l1_conversa_id';
select public.mover_negocio(:'conta', :'n2', :'ganho', 'automacao', null);
select is((select ganho_por from public.negocios where id = :'n2'), :'a2'::uuid,
  'ganho automático: ganho_por = responsável da conversa mais recente');
-- Entre etapas finais o fechamento fica: ganho → ganho (outro funil) mantém fechado_em e ganho_por.
update public.negocios set fechado_em = '2026-01-01T00:00:00Z' where id = :'n2';
select public.mover_negocio(:'conta', :'n2', :'ganho2', 'manual', :'a1');
select ok((select funil_id = :'funil2'::uuid and ganho_por = :'a2'::uuid and fechado_em = '2026-01-01T00:00:00Z'::timestamptz
             from public.negocios where id = :'n2'),
  'ganho → ganho: mantém fechado_em e ganho_por');
select public.mover_negocio(:'conta', :'n2', :'perdido', 'manual', :'a1');
select ok((select ganho_por is null and fechado_em = '2026-01-01T00:00:00Z'::timestamptz from public.negocios where id = :'n2'),
  'ganho → perdido: limpa ganho_por e mantém fechado_em');
select public.mover_negocio(:'conta', :'n2', :'atendimento', 'manual', :'a1');

-- ---------------------------------------------------------------------------
-- 7. criar_negocio
-- ---------------------------------------------------------------------------
select public.criar_negocio(:'conta', :'l1_lead_id', :'atendimento', '  Proposta  ', 1500.50, 'manual', :'a1') as n4 \gset
select is(
  (select titulo || ':' || valor || ':' || criado_por || ':' || etapa_id from public.negocios where id = :'n4'),
  'Proposta:1500.50:' || :'a1' || ':' || :'atendimento', 'criar_negocio grava título (trim), valor, autor e etapa');
select is(
  (select motivo || ':' || coalesce(de_etapa_id::text, '-') || ':' || usuario_id from public.lead_movimentos where negocio_id = :'n4'),
  'manual:-:' || :'a1', 'criar_negocio grava o movimento de entrada (de vazio)');
select is((select count(*)::int from public.negocios n join public.etapas e on e.id = n.etapa_id
            where n.lead_id = :'l1_lead_id' and n.funil_id = :'funil' and e.tipo = 'normal'), 2,
  'dois negócios abertos no mesmo funil (criação manual)');
select public.criar_negocio(:'conta', :'l1_lead_id', :'ganho', null, 10, 'manual', :'a1') as n5 \gset
select ok((select fechado_em is not null and ganho_por = :'a1'::uuid from public.negocios where id = :'n5'),
  'criar direto em ganho: fechado e ganho_por');
select throws_ok(format('select public.criar_negocio(%L, %L, %L, null, -1, %L, null)', :'conta', :'l1_lead_id', :'novo', 'manual'),
  '23514', null, 'valor negativo é recusado');
select throws_ok(format('select public.criar_negocio(%L, %L, %L, %L, null, %L, null)', :'conta', :'l1_lead_id', :'novo',
  repeat('x', 121), 'manual'), '23514', null, 'título acima de 120 é recusado');
select throws_ok(format('select public.criar_negocio(%L, %L, %L, null, null, %L, null)', :'conta_b', :'l1_lead_id', :'novo', 'manual'),
  'P0002', 'lead_inexistente', 'criar_negocio confere a conta do lead');
select throws_ok(format('select public.criar_negocio(%L, %L, %L, null, null, %L, null)', :'conta', :'l1_lead_id', :'novo_b', 'manual'),
  '22023', 'etapa_invalida', 'criar_negocio confere a conta da etapa');

-- ---------------------------------------------------------------------------
-- 8. Sincronização: última mensagem e negócio principal
-- ---------------------------------------------------------------------------
update public.leads set ultima_mensagem_em = '2030-01-01T00:00:00Z' where id = :'l1_lead_id';
select is((select count(*)::int from public.negocios where lead_id = :'l1_lead_id' and ultima_mensagem_em = '2030-01-01T00:00:00Z'),
  (select count(*)::int from public.negocios where lead_id = :'l1_lead_id'), 'última mensagem do lead vai para todos os negócios');
select is((select etapa_id from public.leads where id = :'l1_lead_id'), :'atendimento'::uuid,
  'lead aponta para o aberto mais recente (n4, criado por último entre os abertos)');

-- ---------------------------------------------------------------------------
-- 9. Compatibilidade: lead inserido com etapa e sem negócio ganha um no fim da transação
-- ---------------------------------------------------------------------------
insert into public.leads (id, conta_id, telefone, nome, funil_id, etapa_id)
values ('00000000-0000-0000-0000-0000000001e1', :'conta', '5511988880099', 'Antigo', :'funil', :'atendimento');
select is((select count(*)::int from public.negocios where lead_id = '00000000-0000-0000-0000-0000000001e1'), 0,
  'antes do fim da transação o lead ainda não tem negócio');
set constraints all immediate;
set constraints all deferred;
select is((select etapa_id from public.negocios where lead_id = '00000000-0000-0000-0000-0000000001e1'), :'atendimento'::uuid,
  'trigger de compatibilidade cria o negócio na etapa do lead');
insert into public.leads (id, conta_id, telefone, nome)
values ('00000000-0000-0000-0000-0000000001e2', :'conta', '5511988880098', 'Sem etapa');
set constraints all immediate;
set constraints all deferred;
select is((select count(*)::int from public.negocios where lead_id = '00000000-0000-0000-0000-0000000001e2'), 0,
  'lead sem etapa não ganha negócio pelo trigger');

-- mover_lead (compatibilidade) move o aberto mais recente
select ok(public.mover_lead(:'conta', :'l1_lead_id', :'novo', 'manual', :'a1'), 'mover_lead move');
select is((select etapa_id from public.negocios where id = :'n4'), :'novo'::uuid, 'mover_lead move o negócio aberto mais recente');

-- ---------------------------------------------------------------------------
-- 10. Automações: gatilho de etapa por negócio
-- ---------------------------------------------------------------------------
select * from public.registrar_mensagem_recebida(:'c1', '5511988880002', 'Bia', 'B1', false, 'texto', 'oi') \gset l2_
select id as nb1 from public.negocios where lead_id = :'l2_lead_id' \gset
select public.criar_negocio(:'conta', :'l2_lead_id', :'novo', 'Segundo', null, 'manual', :'a1') as nb2 \gset
select public.automacoes_consumir_eventos(100);

insert into public.automacoes (id, conta_id, nome) values
  ('00000000-0000-0000-0000-00000000a001', :'conta', 'Entrou em atendimento'),
  ('00000000-0000-0000-0000-00000000a002', :'conta', 'Uma vez por negócio'),
  ('00000000-0000-0000-0000-00000000a003', :'conta', 'Manual');
select public.publicar_automacao(:'conta', '00000000-0000-0000-0000-00000000a001', :'grafo'::jsonb, 'lead_entrou_etapa',
  jsonb_build_object('etapaId', :'atendimento'), 'apos_terminar', '{"etapaFinal": true, "saiuEtapaGatilho": true}'::jsonb, :'a1');
select public.publicar_automacao(:'conta', '00000000-0000-0000-0000-00000000a002', :'grafo'::jsonb, 'lead_entrou_etapa',
  jsonb_build_object('etapaId', :'ganho'), 'uma_vez', '{}'::jsonb, :'a1');
select public.publicar_automacao(:'conta', '00000000-0000-0000-0000-00000000a003', :'grafo'::jsonb, 'manual',
  '{}'::jsonb, 'apos_terminar', '{"etapaFinal": true}'::jsonb, :'a1');

select public.mover_negocio(:'conta', :'nb1', :'atendimento', 'manual', :'a1');
select public.mover_negocio(:'conta', :'nb2', :'atendimento', 'manual', :'a1');
select public.automacoes_consumir_eventos(100);
select is(
  (select array_agg(negocio_id order by negocio_id) from public.automacao_execucoes
    where automacao_id = '00000000-0000-0000-0000-00000000a001' and status = 'ativa'),
  (select array_agg(x order by x) from unnest(array[:'nb1', :'nb2']::uuid[]) x),
  'gatilho de etapa: uma execução por negócio do mesmo lead');
select is(
  (select etapa_referencia from public.automacao_execucoes where negocio_id = :'nb1' and automacao_id = '00000000-0000-0000-0000-00000000a001'),
  :'atendimento'::uuid, 'execução com a etapa do evento como referência');

-- reentrada por negócio: nb1 sai e volta com a execução ativa → ignorado
select public.mover_negocio(:'conta', :'nb1', :'novo', 'manual', :'a1');
select public.mover_negocio(:'conta', :'nb1', :'atendimento', 'manual', :'a1');
select public.automacoes_consumir_eventos(100);
select is((select count(*)::int from public.automacao_execucoes where automacao_id = '00000000-0000-0000-0000-00000000a001'), 2,
  'apos_terminar por negócio: execução ativa do negócio barra outra');
select is((select motivo from public.automacao_gatilhos_ignorados where automacao_id = '00000000-0000-0000-0000-00000000a001'),
  'execucao_ativa', 'gatilho ignorado registrado');

-- uma_vez por negócio
select public.mover_negocio(:'conta', :'nb2', :'ganho', 'manual', :'a1');
select public.automacoes_consumir_eventos(100);
select public.mover_negocio(:'conta', :'nb2', :'atendimento', 'manual', :'a1');
select public.mover_negocio(:'conta', :'nb2', :'ganho', 'manual', :'a1');
select public.automacoes_consumir_eventos(100);
select is((select count(*)::int from public.automacao_execucoes where automacao_id = '00000000-0000-0000-0000-00000000a002'), 1,
  'uma_vez: o mesmo negócio não executa de novo');
select public.mover_negocio(:'conta', :'nb1', :'ganho', 'manual', :'a1');
select public.automacoes_consumir_eventos(100);
select is((select count(*)::int from public.automacao_execucoes where automacao_id = '00000000-0000-0000-0000-00000000a002'), 2,
  'uma_vez: outro negócio do mesmo lead executa');
select public.mover_negocio(:'conta', :'nb1', :'atendimento', 'manual', :'a1');

-- checar_saida olha o negócio da execução
select id as ex1 from public.automacao_execucoes
 where automacao_id = '00000000-0000-0000-0000-00000000a001' and negocio_id = :'nb1' and status = 'ativa' \gset
select is(public.automacao_checar_saida(:'ex1'), null, 'negócio na etapa do gatilho: sem saída');
select public.mover_negocio(:'conta', :'nb2', :'novo', 'manual', :'a1');
select is(public.automacao_checar_saida(:'ex1'), null, 'outro negócio do lead mudar de etapa não afeta a execução');
select public.mover_negocio(:'conta', :'nb1', :'novo', 'manual', :'a1');
select is(public.automacao_checar_saida(:'ex1'), 'saiu_etapa_gatilho', 'negócio da execução saiu da etapa do gatilho');
select public.mover_negocio(:'conta', :'nb1', :'perdido', 'manual', :'a1');
select is(public.automacao_checar_saida(:'ex1'), 'etapa_final', 'negócio da execução em etapa final');

-- execução sem negócio (gatilho manual): etapaFinal não se aplica
select public.disparar_automacao(:'conta', '00000000-0000-0000-0000-00000000a003', :'l2_lead_id', null, :'a1');
select public.automacoes_consumir_eventos(100);
select id as ex_m from public.automacao_execucoes where automacao_id = '00000000-0000-0000-0000-00000000a003' \gset
select is((select coalesce(negocio_id::text, '-') || ':' || coalesce(etapa_referencia::text, '-')
             from public.automacao_execucoes where id = :'ex_m'), '-:-', 'gatilho manual: execução sem negócio e sem etapa');
select public.mover_negocio(:'conta', :'nb2', :'ganho', 'manual', :'a1');
select is(public.automacao_checar_saida(:'ex_m'), null, 'sem negócio na execução: etapaFinal não se aplica');

-- ---------------------------------------------------------------------------
-- 11. Nó "mover etapa": regras 1, 2 e 3
-- ---------------------------------------------------------------------------
-- Lead 3 com um negócio aberto (entrada) no funil 1.
select * from public.registrar_mensagem_recebida(:'c1', '5511988880003', 'Caio', 'C1', false, 'texto', 'oi') \gset l3_
select id as nc1 from public.negocios where lead_id = :'l3_lead_id' \gset
select public.criar_negocio(:'conta', :'l3_lead_id', :'novo', 'Outro', null, 'manual', :'a1') as nc2 \gset
select public.automacoes_consumir_eventos(100);
-- Regra 2: execução sem negócio → aberto mais recente do lead no funil do destino (nc2)
select public.disparar_automacao(:'conta', '00000000-0000-0000-0000-00000000a003', :'l3_lead_id', null, :'a1');
select public.automacoes_consumir_eventos(100);
select x.id as ex3, x.trava_token as tok3 from public.automacoes_reivindicar(100, 120) x where x.lead_id = :'l3_lead_id' \gset
select ok(public.automacao_mover_etapa(:'conta', :'ex3', :'tok3', 'm1', :'atendimento', 'n2'), 'nó mover etapa sem negócio: move');
select is((select etapa_id from public.negocios where id = :'nc2'), :'atendimento'::uuid, 'regra 2: move o aberto mais recente do funil');
select is((select etapa_id from public.negocios where id = :'nc1'), :'novo'::uuid, 'regra 2: o outro negócio fica');
select is((select negocio_id from public.automacao_execucoes where id = :'ex3'), :'nc2'::uuid, 'execução passa a apontar para o negócio movido');
select is((select motivo::text from public.lead_movimentos where negocio_id = :'nc2' and para_etapa_id = :'atendimento'), 'automacao',
  'movimento com motivo automacao');
-- Regra 1: execução com negócio e destino no mesmo funil → move esse negócio
select ok(public.automacao_mover_etapa(:'conta', :'ex3', :'tok3', 'm2', :'novo', 'n3'), 'regra 1: move');
select is((select etapa_id from public.negocios where id = :'nc2'), :'novo'::uuid, 'regra 1: move o negócio da execução');
select ok(not public.automacao_mover_etapa(:'conta', :'ex3', :'tok3', 'm3', :'novo', 'n4'), 'já na etapa: false');
select is((select detalhe from public.automacao_passos where execucao_id = :'ex3' and no_id = 'm3'), 'ja_estava_na_etapa',
  'passo registra que já estava na etapa');
-- Regra 3: sem aberto no funil do destino → cria já na etapa de destino
select ok(public.automacao_mover_etapa(:'conta', :'ex3', :'tok3', 'm4', :'atendimento2', 'n5'), 'regra 3: cria');
select id as nc3 from public.negocios where lead_id = :'l3_lead_id' and funil_id = :'funil2' \gset
select is((select etapa_id || ':' || coalesce(criado_por::text, '-') from public.negocios where id = :'nc3'),
  :'atendimento2' || ':-', 'regra 3: negócio novo na etapa de destino, sem autor');
select is((select negocio_id from public.automacao_execucoes where id = :'ex3'), :'nc3'::uuid, 'execução aponta para o negócio criado');
select is((select etapa_referencia from public.automacao_execucoes where id = :'ex3'), :'atendimento2'::uuid,
  'etapa de referência é o destino');
-- Regra 2 com o funil do destino diferente do negócio da execução: o aberto desse funil
select ok(public.automacao_mover_etapa(:'conta', :'ex3', :'tok3', 'm5', :'atendimento', null), 'volta ao funil 1');
select is((select negocio_id from public.automacao_execucoes where id = :'ex3'), :'nc2'::uuid,
  'destino em outro funil: o aberto mais recente desse funil');
-- Troca barrada: outra execução ativa do mesmo fluxo já aponta para o negócio movido (nc3). A execução move o
-- negócio, mas não troca de negócio nem de etapa de referência.
select public.disparar_automacao(:'conta', '00000000-0000-0000-0000-00000000a003', :'l3_lead_id', null, :'a1');
select public.automacoes_consumir_eventos(100);
select x.id as ex4, x.trava_token as tok4 from public.automacoes_reivindicar(100, 120) x where x.lead_id = :'l3_lead_id' and x.automacao_id = '00000000-0000-0000-0000-00000000a003' and x.id <> :'ex3' \gset
insert into public.automacao_execucoes (conta_id, automacao_id, versao_id, lead_id, negocio_id, status, no_atual, proximo_em)
select x.conta_id, x.automacao_id, x.versao_id, x.lead_id, :'nc3', 'ativa', 'n1', now() + interval '1 day'
  from public.automacao_execucoes x where x.id = :'ex4';
select ok(public.automacao_mover_etapa(:'conta', :'ex4', :'tok4', 'm6', :'novo2', 'n2'), 'troca barrada: move');
select is((select etapa_id from public.negocios where id = :'nc3'), :'novo2'::uuid, 'troca barrada: o negócio é movido');
select is((select coalesce(negocio_id::text, '-') || ':' || coalesce(etapa_referencia::text, '-')
             from public.automacao_execucoes where id = :'ex4'), '-:-',
  'troca barrada: a execução mantém o negócio e a etapa de referência');
select is((select detalhe from public.automacao_passos where execucao_id = :'ex4' and no_id = 'm6'), 'negocio_em_outra_execucao',
  'passo registra que o negócio está em outra execução');

-- ---------------------------------------------------------------------------
-- 12. excluir_negocio
-- ---------------------------------------------------------------------------
insert into public.negocio_arquivos (conta_id, negocio_id, nome, path, mime, tamanho, enviado_por) values
  (:'conta', :'nb1', 'b.pdf', :'conta' || '/' || :'nb1' || '/b.pdf', 'application/pdf', 10, :'a1'),
  (:'conta', :'nb1', 'a.png', :'conta' || '/' || :'nb1' || '/a.png', 'image/png', 20, :'a1');
select throws_ok(format($q$insert into public.negocio_arquivos (conta_id, negocio_id, nome, path, mime, tamanho)
  values (%L, %L, 'x', %L, 'text/plain', 1)$q$, :'conta', :'nb1', :'conta' || '/outro/x.txt'),
  '23514', null, 'caminho do arquivo precisa ser {conta}/{negócio}/...');
-- Execução ativa do negócio nb1 (reiniciar: volta para atendimento cria outra)
update public.automacao_execucoes set status = 'concluida' where negocio_id = :'nb1' and status in ('ativa', 'esperando');
select public.mover_negocio(:'conta', :'nb1', :'atendimento', 'manual', :'a1');
select public.automacoes_consumir_eventos(100);
select id as ex_nb1 from public.automacao_execucoes
 where negocio_id = :'nb1' and status = 'ativa' and automacao_id = '00000000-0000-0000-0000-00000000a001' \gset
-- Evento de etapa ainda não consumido do negócio
select public.mover_negocio(:'conta', :'nb1', :'novo', 'manual', :'a1');
select public.mover_negocio(:'conta', :'nb1', :'atendimento', 'manual', :'a1');

select throws_ok(format('select public.excluir_negocio(%L, %L)', :'conta_b', :'nb1'), 'P0002', 'negocio_inexistente',
  'excluir_negocio confere a conta');
select is(public.excluir_negocio(:'conta', :'nb1'),
  array[:'conta' || '/' || :'nb1' || '/a.png', :'conta' || '/' || :'nb1' || '/b.pdf'], 'excluir_negocio devolve os caminhos dos arquivos');
select is((select status || ':' || motivo_fim || ':' || coalesce(negocio_id::text, '-') from public.automacao_execucoes where id = :'ex_nb1'),
  'cancelada:negocio_excluido:-', 'execução ativa do negócio cancelada');
select ok(not exists (select 1 from public.negocios where id = :'nb1')
          and not exists (select 1 from public.negocio_arquivos where negocio_id = :'nb1')
          and not exists (select 1 from public.lead_movimentos where negocio_id = :'nb1'),
  'negócio, arquivos e movimentos apagados');
select public.automacoes_consumir_eventos(100);
select is((select count(*)::int from public.automacao_execucoes
            where lead_id = :'l2_lead_id' and automacao_id = '00000000-0000-0000-0000-00000000a001' and status = 'ativa'
              and negocio_id is null), 0,
  'evento pendente de negócio excluído não dispara fluxo');

-- excluir_lead devolve os arquivos dos negócios
insert into public.negocio_arquivos (conta_id, negocio_id, nome, path, mime, tamanho) values
  (:'conta', :'nc1', 'c.txt', :'conta' || '/' || :'nc1' || '/c.txt', 'text/plain', 1);
select arquivo_paths as ex_arqs from public.excluir_lead(:'conta', :'l3_lead_id', array[:'l3_conversa_id']::uuid[]) \gset
select is(:'ex_arqs'::text[], array[:'conta' || '/' || :'nc1' || '/c.txt'], 'excluir_lead devolve os arquivos dos negócios');
select is((select count(*)::int from public.negocios where lead_id = :'l3_lead_id'), 0, 'negócios saem com o lead');

-- ---------------------------------------------------------------------------
-- 13. excluir_etapa move os negócios
-- ---------------------------------------------------------------------------
select public.criar_negocio(:'conta', :'l2_lead_id', :'atendimento2', null, null, 'manual', :'a1') as nd1 \gset
select throws_ok(format('select public.excluir_etapa(%L, %L, null, null)', :'conta', :'atendimento2'),
  '23503', null, 'etapa com negócios sem destino falha');
select lives_ok(format('select public.excluir_etapa(%L, %L, %L, %L)', :'conta', :'atendimento2', :'novo2', :'a1'),
  'exclui etapa movendo os negócios');
select is((select etapa_id from public.negocios where id = :'nd1'), :'novo2'::uuid, 'negócio movido para o destino');
select is((select count(*)::int from public.lead_movimentos where negocio_id = :'n3' and para_etapa_id = :'novo2'), 1,
  'negócio que já estava no destino não ganha movimento');

-- Lead cujo único negócio foi excluído: colunas legadas null, e o funil desse negócio pode ser excluído.
select public.criar_funil(:'conta', 'Temporário') as funil3 \gset
select id as novo3 from public.etapas where funil_id = :'funil3' and posicao = 1 \gset
select public.criar_negocio(:'conta', '00000000-0000-0000-0000-0000000001e2', :'novo3', null, null, 'manual', :'a1') as nf1 \gset
select public.excluir_negocio(:'conta', :'nf1');
select ok((select funil_id is null and etapa_id is null from public.leads where id = '00000000-0000-0000-0000-0000000001e2'),
  'lead sem negócio fica com funil_id e etapa_id null');
select lives_ok(format('delete from public.funis where id = %L', :'funil3'), 'funil sem negócios pode ser excluído');

-- ---------------------------------------------------------------------------
-- 14. Catálogo de cargos
-- ---------------------------------------------------------------------------
select lives_ok(format($q$select public.salvar_cargo(%L, null, 'Gerente', array['funil.ver', 'negocios.editar', 'negocios.excluir', 'dashboard.ver'])$q$, :'conta'),
  'chaves novas aceitas no catálogo');
select throws_ok(format($q$select public.salvar_cargo(%L, null, 'Inválido', array['negocios.apagar'])$q$, :'conta'),
  '22023', 'chave_invalida', 'chave fora do catálogo continua recusada');

-- ---------------------------------------------------------------------------
-- 15. RLS: negócios, arquivos, totais e Storage
-- ---------------------------------------------------------------------------
-- Lead 4 só na conexão Suporte (a2 não vê); lead 2 na Vendas (a2 vê).
select * from public.registrar_mensagem_recebida(:'c2', '5511988880004', 'Duda', 'D1', false, 'texto', 'oi') \gset l4_
select id as ne1 from public.negocios where lead_id = :'l4_lead_id' \gset
update public.negocios set valor = 100 where lead_id = :'l2_lead_id' and etapa_id = :'ganho';
update public.negocios set valor = 50 where id = :'nd1';
insert into public.negocio_arquivos (conta_id, negocio_id, nome, path, mime, tamanho) values
  (:'conta', :'nb2', 'v.pdf', :'conta' || '/' || :'nb2' || '/v.pdf', 'application/pdf', 1),
  (:'conta', :'ne1', 'i.pdf', :'conta' || '/' || :'ne1' || '/i.pdf', 'application/pdf', 1);
insert into storage.objects (bucket_id, name) values
  ('negocios', :'conta' || '/' || :'nb2' || '/v.pdf'),
  ('negocios', :'conta' || '/' || :'ne1' || '/i.pdf');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select is((select count(*)::int from public.negocios), (select count(*)::int from public.negocios n where n.conta_id = :'conta'),
  'admin vê todos os negócios da conta');
select is((select count(*)::int from storage.objects where bucket_id = 'negocios'), 2, 'admin lê os arquivos dos negócios');
select is((select ganho || ':' || em_aberto || ':' || perdido from public.lead_totais
            where lead_id = '00000000-0000-0000-0000-0000000001e2'),
  '0.00:0.00:0.00', 'lead_totais: lead sem negócio aparece com zeros');
select is((select count(*)::int from public.lead_totais), (select count(*)::int from public.leads),
  'lead_totais tem uma linha por lead visível');
select is((select t.ganho || ':' || t.em_aberto from public.leads l, public.lead_totais(l) t where l.id = :'l2_lead_id'),
  '100.00:50.00', 'relacionamento calculado leads → lead_totais devolve os totais do lead');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select is((select count(*)::int from public.negocios where lead_id = :'l2_lead_id'), 2, 'atendente vê os negócios do lead visível');
select is((select count(*)::int from public.negocios where lead_id = :'l4_lead_id'), 0, 'atendente não vê negócio de lead invisível');
select is((select count(*)::int from public.negocio_arquivos), 1, 'atendente vê só os arquivos dos negócios visíveis');
select is((select ganho || ':' || em_aberto || ':' || perdido from public.lead_totais where lead_id = :'l2_lead_id'),
  '100.00:50.00:0.00', 'lead_totais soma ganho, em aberto e perdido');
select is((select count(*)::int from public.lead_totais where lead_id = :'l4_lead_id'), 0, 'lead_totais segue a RLS');
select is((select count(*)::int from storage.objects where bucket_id = 'negocios'), 1, 'Storage: só o arquivo do negócio visível');
select is((select name from storage.objects where bucket_id = 'negocios'), :'conta' || '/' || :'nb2' || '/v.pdf', 'é o do lead visível');
select lives_ok('select negocio_id from public.automacao_execucoes', 'front lê automacao_execucoes.negocio_id');
select throws_ok(format($q$insert into public.negocios (conta_id, lead_id, funil_id, etapa_id) values (%L, %L, %L, %L)$q$,
  :'conta', :'l2_lead_id', :'funil', :'novo'), '42501', null, 'front não cria negócio');
select throws_ok($$update public.negocios set valor = 1$$, '42501', null, 'front não altera negócio');
select throws_ok(format('select public.criar_negocio(%L, %L, %L, null, null, %L, null)', :'conta', :'l2_lead_id', :'novo', 'manual'),
  '42501', null, 'authenticated não executa criar_negocio');
select throws_ok(format('select public.excluir_negocio(%L, %L)', :'conta', :'nb2'), '42501', null, 'authenticated não executa excluir_negocio');
select throws_ok(format('select public.dashboard(%L, now() - interval %L, now(), null)', :'conta', '1 day'), '42501', null,
  'authenticated não executa dashboard');
select ok(not has_function_privilege('service_role',
            'public.inserir_negocio(uuid, uuid, uuid, text, numeric, public.movimento_motivo, uuid, uuid)', 'execute')
          and not has_function_privilege('service_role', 'public.responsavel_atual_do_lead(uuid)', 'execute'),
  'funções internas: nem service_role executa');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
select is((select count(*)::int from public.negocios), 0, 'atendente sem acesso não vê negócios');
select is((select count(*)::int from public.lead_totais), 0, 'atendente sem acesso não vê totais');
select is((select count(*)::int from storage.objects where bucket_id = 'negocios'), 0, 'atendente sem acesso não lê arquivos');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select is((select count(*)::int from public.negocios), 0, 'outra conta não vê negócios');
select is((select count(*)::int from public.negocio_arquivos), 0, 'outra conta não vê arquivos');
reset role;

-- ---------------------------------------------------------------------------
-- 16. Dashboard (conta D, período = novembro de 2026 em São Paulo)
-- ---------------------------------------------------------------------------
\set d1 '00000000-0000-0000-0000-0000000000d1'
\set d2 '00000000-0000-0000-0000-0000000000d2'
\set cd '00000000-0000-0000-0000-00000000c0d1'
\set ini '2026-11-01T03:00:00Z'
\set fim '2026-12-01T03:00:00Z'
insert into auth.users (id, email) values (:'d1', 'admin.d@example.test'), (:'d2', 'at.d@example.test');
select public.criar_conta(:'d1', 'admin.d@example.test', 'Conta D', 'Admin D') as conta_d \gset
insert into public.membros (conta_id, usuario_id, cargo_id, nome, email)
select :'conta_d', :'d2', id, 'Atendente D', 'at.d@example.test' from public.cargos where conta_id = :'conta_d' and nome = 'Atendente';
select id as funil_d from public.funis where conta_id = :'conta_d' \gset
select id as novo_d from public.etapas where funil_id = :'funil_d' and posicao = 1 \gset
select id as atend_d from public.etapas where funil_id = :'funil_d' and posicao = 2 \gset
select id as ganho_d from public.etapas where funil_id = :'funil_d' and tipo = 'ganho' \gset
select id as perdido_d from public.etapas where funil_id = :'funil_d' and tipo = 'perdido' \gset
select public.criar_funil(:'conta_d', 'Outro') as funil_d2 \gset
update public.funis set criado_em = now() + interval '1 minute' where id = :'funil_d2';
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id)
values (:'cd', :'conta_d', 'D', 'https://evo.example.test', 'd', :'funil_d');

-- Leads 1 e 2 criados em novembro; lead 3 em outubro.
select conversa_id as dc1, lead_id as dl1 from public.registrar_mensagem_recebida(:'cd', '5511977770001', 'L1', 'D1', false, 'texto', 'oi',
  p_criado_em => '2026-11-10T12:00:00Z') \gset
select conversa_id as dc2, lead_id as dl2 from public.registrar_mensagem_recebida(:'cd', '5511977770002', 'L2', 'D2', false, 'texto', 'oi',
  p_criado_em => '2026-11-12T10:00:00Z') \gset
select conversa_id as dc3, lead_id as dl3 from public.registrar_mensagem_recebida(:'cd', '5511977770003', 'L3', 'D3', false, 'texto', 'oi',
  p_criado_em => '2026-11-20T08:00:00Z') \gset
update public.leads set criado_em = '2026-11-10T12:00:00Z' where id in (:'dl1', :'dl2');
update public.leads set criado_em = '2026-10-15T12:00:00Z' where id = :'dl3';

-- Conversa 1: espera 12:00 → resposta CRM de d2 às 12:10 (600 s); espera 09:00 (a de 09:05 não abre outra) → celular 09:30 (1800 s).
-- Conversa 2: espera 10:00 → saída de automação 10:01 → nova espera 10:02; resposta CRM de d1 às 10:20 (1200 s e 1080 s).
-- Conversa 3: espera sem resposta. Mensagem que falhou não conta.
insert into public.mensagens (conta_id, conversa_id, direcao, origem, tipo, texto, status, enviado_por, criado_em) values
  (:'conta_d', :'dc1', 'saida', 'crm', 'texto', 'r1', 'enviada', :'d2', '2026-11-10T12:10:00Z'),
  (:'conta_d', :'dc1', 'entrada', 'lead', 'texto', 'e2', 'recebida', null, '2026-11-11T09:00:00Z'),
  (:'conta_d', :'dc1', 'entrada', 'lead', 'texto', 'e3', 'recebida', null, '2026-11-11T09:05:00Z'),
  (:'conta_d', :'dc1', 'saida', 'celular', 'texto', 'r2', 'enviada', null, '2026-11-11T09:30:00Z'),
  (:'conta_d', :'dc1', 'saida', 'crm', 'texto', 'r3', 'enviada', :'d2', '2026-11-25T10:00:00Z'),
  (:'conta_d', :'dc1', 'saida', 'crm', 'texto', 'falhou', 'falhou', :'d2', '2026-11-25T10:01:00Z'),
  (:'conta_d', :'dc2', 'saida', 'automacao', 'texto', 'auto', 'enviada', null, '2026-11-12T10:01:00Z'),
  (:'conta_d', :'dc2', 'entrada', 'lead', 'texto', 'e4', 'recebida', null, '2026-11-12T10:02:00Z'),
  (:'conta_d', :'dc2', 'saida', 'crm', 'texto', 'r4', 'enviada', :'d1', '2026-11-12T10:20:00Z'),
  (:'conta_d', :'dc2', 'entrada', 'lead', 'texto', 'fora', 'recebida', null, '2026-12-05T10:00:00Z');

-- Negócios: ganho de d2 (1000), ganho de d1 sem valor, perdido (500), dois abertos (300 + 200), ganho de outubro (fora).
select id as dn1 from public.negocios where lead_id = :'dl1' \gset
select id as dn2 from public.negocios where lead_id = :'dl2' \gset
select id as dn3 from public.negocios where lead_id = :'dl3' \gset
select public.mover_negocio(:'conta_d', :'dn1', :'ganho_d', 'manual', :'d2');
select public.mover_negocio(:'conta_d', :'dn2', :'ganho_d', 'manual', :'d1');
select public.mover_negocio(:'conta_d', :'dn3', :'perdido_d', 'manual', :'d1');
update public.negocios set valor = 1000, fechado_em = '2026-11-15T12:00:00Z' where id = :'dn1';
update public.negocios set fechado_em = '2026-11-16T12:00:00Z' where id = :'dn2';
update public.negocios set valor = 500, fechado_em = '2026-11-17T12:00:00Z' where id = :'dn3';
select public.criar_negocio(:'conta_d', :'dl1', :'atend_d', null, 300, 'manual', :'d1');
select public.criar_negocio(:'conta_d', :'dl2', :'novo_d', null, 200, 'manual', :'d1');
select public.criar_negocio(:'conta_d', :'dl3', :'ganho_d', null, 9999, 'manual', :'d1') as dn6 \gset
update public.negocios set fechado_em = '2026-10-20T12:00:00Z' where id = :'dn6';

select public.dashboard(:'conta_d', :'ini', :'fim', null) as dash \gset
select is((:'dash'::jsonb -> 'numeros' ->> 'leads_novos')::int, 2, 'dashboard: leads novos do período');
select is((:'dash'::jsonb -> 'numeros' ->> 'atendimentos')::int, 3, 'dashboard: atendimentos (conversas com entrada no período)');
select is(:'dash'::jsonb -> 'numeros' -> 'ganhos', '{"quantidade": 2, "valor": 1000.00}'::jsonb, 'dashboard: ganhos (qtd e R$)');
select is((:'dash'::jsonb -> 'numeros' ->> 'perdidos')::int, 1, 'dashboard: perdidos');
select is((:'dash'::jsonb -> 'numeros' ->> 'ticket_medio')::numeric, 1000.00, 'dashboard: ticket médio dos ganhos com valor');
select is((:'dash'::jsonb -> 'numeros' ->> 'conversao')::numeric, 0.6667, 'dashboard: conversão = ganhos / fechados');
select is(:'dash'::jsonb -> 'numeros' -> 'em_aberto', '{"quantidade": 2, "valor": 500.00}'::jsonb, 'dashboard: em aberto agora');
select is((:'dash'::jsonb -> 'primeira_resposta' ->> 'mediana_segundos')::numeric, 1140::numeric,
  'dashboard: mediana geral da primeira resposta');
select is((:'dash'::jsonb -> 'primeira_resposta' ->> 'respostas')::int, 4, 'dashboard: esperas respondidas');
select is((:'dash'::jsonb -> 'primeira_resposta' ->> 'esperas')::int, 5, 'dashboard: esperas do período (inclusive sem resposta)');
select is(
  (select jsonb_agg(jsonb_build_object('u', a ->> 'usuario_id', 'm', (a ->> 'mensagens_enviadas')::int,
                                       'c', (a ->> 'conversas_atendidas')::int, 'g', a -> 'ganhos',
                                       'r', (a ->> 'primeira_resposta_mediana_segundos')::numeric))
     from jsonb_array_elements(:'dash'::jsonb -> 'atendentes') a),
  jsonb_build_array(
    jsonb_build_object('u', :'d2', 'm', 2, 'c', 1, 'g', '{"quantidade": 1, "valor": 1000.00}'::jsonb, 'r', 600),
    jsonb_build_object('u', :'d1', 'm', 1, 'c', 1, 'g', '{"quantidade": 1, "valor": 0}'::jsonb, 'r', 1140)),
  'dashboard: ranking de atendentes (mensagens, conversas, ganhos, mediana só pelo CRM)');
select is(jsonb_array_length(:'dash'::jsonb -> 'por_dia'), 30, 'dashboard: um item por dia do período');
select is(
  (select d from jsonb_array_elements(:'dash'::jsonb -> 'por_dia') d where d ->> 'dia' = '2026-11-12'),
  '{"dia": "2026-11-12", "recebidas": 2, "enviadas": 2, "atendimentos": 1}'::jsonb,
  'dashboard: por dia (recebidas, toda saída, atendimentos)');
select is(
  (select d from jsonb_array_elements(:'dash'::jsonb -> 'por_dia') d where d ->> 'dia' = '2026-11-25'),
  '{"dia": "2026-11-25", "recebidas": 0, "enviadas": 1, "atendimentos": 0}'::jsonb,
  'dashboard: mensagem que falhou não conta como enviada');
select is(:'dash'::jsonb -> 'funil_agora',
  jsonb_build_object('funil_id', :'funil_d', 'etapas', jsonb_build_array(
    jsonb_build_object('etapa_id', :'novo_d', 'nome', 'Novo', 'posicao', 1, 'quantidade', 1, 'valor', 200.00),
    jsonb_build_object('etapa_id', :'atend_d', 'nome', 'Em atendimento', 'posicao', 2, 'quantidade', 1, 'valor', 300.00))),
  'dashboard: funil agora (primeiro funil, etapas normais com qtd e R$)');
select is(
  (select public.dashboard(:'conta_d', :'ini', :'fim', :'funil_d2') -> 'numeros' -> 'ganhos'),
  '{"quantidade": 0, "valor": 0}'::jsonb, 'dashboard: filtro de funil vale para os números de negócio');
select is(
  (select (public.dashboard(:'conta_d', :'ini', :'fim', :'funil_d2') -> 'numeros' ->> 'atendimentos')::int),
  3, 'dashboard: atendimento é da conta inteira');
select throws_ok(format('select public.dashboard(%L, %L, %L, null)', :'conta_d', :'fim', :'ini'), '22023', 'periodo_invalido',
  'dashboard: período invertido');
select throws_ok(format('select public.dashboard(%L, %L, %L, %L)', :'conta_d', :'ini', :'fim', :'funil'), '22023', 'funil_invalido',
  'dashboard: funil de outra conta');
select throws_ok(format('select public.dashboard(%L, %L, %L, null)', :'conta_d', '2025-01-01T00:00:00Z', '2026-01-03T00:00:00Z'),
  '22023', 'periodo_longo', 'dashboard: período acima de 366 dias');
select lives_ok(format('select public.dashboard(%L, %L, %L, null)', :'conta_d', '2025-01-01T00:00:00Z', '2026-01-02T00:00:00Z'),
  'dashboard: 366 dias exatos passa');
select ok((select 'statement_timeout=15s' = any (p.proconfig) from pg_proc p where p.oid = 'public.dashboard(uuid, timestamptz, timestamptz, uuid, uuid[])'::regprocedure),
  'dashboard: statement_timeout de 15s na função');

select * from finish();
rollback;
