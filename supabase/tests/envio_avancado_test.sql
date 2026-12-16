begin;
create extension if not exists pgtap with schema extensions;
select plan(80);

-- Conta R: admin, atendente 1 (vê a conexão), atendente 2 (sem acesso), a4 com a conexão e cargo só com funil.ver
-- (sem mensagens.ver). Conta S: outra empresa.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000002a1', 'admin.r@example.test'),
  ('00000000-0000-0000-0000-0000000002a2', 'at1.r@example.test'),
  ('00000000-0000-0000-0000-0000000002a3', 'at2.r@example.test'),
  ('00000000-0000-0000-0000-0000000002a4', 'funil.r@example.test'),
  ('00000000-0000-0000-0000-0000000002b1', 'admin.s@example.test');

select public.criar_conta('00000000-0000-0000-0000-0000000002a1', 'admin.r@example.test', 'Conta R', 'Admin R') as conta \gset
select id as cargo_atendente from public.cargos where conta_id = :'conta' and nome = 'Atendente' \gset
select public.salvar_cargo(:'conta', null, 'Só funil', array['funil.ver']) as cargo_funil \gset
insert into public.membros (conta_id, usuario_id, cargo_id, nome, email) values
  (:'conta', '00000000-0000-0000-0000-0000000002a2', :'cargo_atendente', 'At 1', 'at1.r@example.test'),
  (:'conta', '00000000-0000-0000-0000-0000000002a3', :'cargo_atendente', 'At 2', 'at2.r@example.test'),
  (:'conta', '00000000-0000-0000-0000-0000000002a4', :'cargo_funil', 'Só funil', 'funil.r@example.test');
select id as funil from public.funis where conta_id = :'conta' \gset
select id as ganho from public.etapas where funil_id = :'funil' and tipo = 'ganho' \gset
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  ('00000000-0000-0000-0000-0000000c02a1', :'conta', 'Vendas', 'https://evo-r.example.test', 'vendas', :'funil');
insert into public.usuario_conexoes (conta_id, usuario_id, conexao_id) values
  (:'conta', '00000000-0000-0000-0000-0000000002a2', '00000000-0000-0000-0000-0000000c02a1'),
  (:'conta', '00000000-0000-0000-0000-0000000002a4', '00000000-0000-0000-0000-0000000c02a1');

select conversa_id as conv, lead_id as lead, mensagem_id as msg from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-0000000c02a1', '5511966660001', 'Lead R', 'R1', false, 'texto', 'oi') \gset
select public.mover_lead(:'conta', :'lead', :'ganho', 'manual', null);
update public.conversas set nao_lidas = 0 where id = :'conv';

select public.criar_conta('00000000-0000-0000-0000-0000000002b1', 'admin.s@example.test', 'Conta S', 'Admin S') as conta_s \gset
select id as funil_s from public.funis where conta_id = :'conta_s' \gset
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  ('00000000-0000-0000-0000-0000000c02b1', :'conta_s', 'Vendas S', 'https://evo-s.example.test', 'vendas-s', :'funil_s');
-- Mesmo telefone do lead da conta R, com outra mensagem.
select conversa_id as conv_s from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-0000000c02b1', '5511966660001', 'Lead S', 'S1', false, 'texto', 'oi S') \gset

-- ---------------------------------------------------------------------------
-- Colunas de assinatura
-- ---------------------------------------------------------------------------
select is((select assinatura_padrao from public.contas where id = :'conta'), false, 'assinatura_padrao nasce false');
select throws_ok(
  format($$update public.membros set nome_assinatura = 'A*na' where usuario_id = %L$$, '00000000-0000-0000-0000-0000000002a2'),
  '23514', null, 'nome_assinatura não aceita asterisco');
select is(public.texto_assinado('Ana', 'oi'), E'*Ana:*\noi', 'texto_assinado com texto');
select is(public.texto_assinado('Ana', null), '*Ana:*', 'texto_assinado sem texto fica só o prefixo');
select is(public.texto_assinado(null, 'oi'), 'oi', 'sem assinatura, texto puro');

-- Eco assinado (timeout do provedor) concilia com a pendente sem externo_id.
-- Enviada pelo atendente 1, que vira o responsável (e continua vendo a conversa).
select public.registrar_mensagem_enviada(:'conta', :'conv', '00000000-0000-0000-0000-0000000002a2', 'texto', 'linha',
  p_assinatura => 'Admin R') as pend \gset
select is((select assinatura from public.mensagens where id = :'pend'), 'Admin R', 'registrar_mensagem_enviada grava a assinatura');
select is((select texto from public.mensagens where id = :'pend'), 'linha', 'e o texto sem o prefixo');
select is(
  (select mensagem_id from public.registrar_mensagem_recebida(
    '00000000-0000-0000-0000-0000000c02a1', '5511966660001', null, 'ECO1', true, 'texto', E'*Admin R:*\nlinha')),
  :'pend'::uuid, 'eco com o prefixo concilia com a pendente');
select is((select count(*)::int from public.mensagens where conversa_id = :'conv' and direcao = 'saida'), 1, 'sem duplicar');

-- Eco com a assinatura de outro nome não concilia: é outra mensagem, do celular.
select public.registrar_mensagem_enviada(:'conta', :'conv', '00000000-0000-0000-0000-0000000002a2', 'texto', 'linha 2',
  p_assinatura => 'Admin R') as pend2 \gset
select isnt(
  (select mensagem_id from public.registrar_mensagem_recebida(
    '00000000-0000-0000-0000-0000000c02a1', '5511966660001', null, 'ECO2', true, 'texto', E'*Outro:*\nlinha 2')),
  :'pend2'::uuid, 'eco com a assinatura de outro nome não concilia');
-- Decisão: mensagem assinada sempre sai com o prefixo. Eco só com o texto puro é mensagem do celular.
select isnt(
  (select mensagem_id from public.registrar_mensagem_recebida(
    '00000000-0000-0000-0000-0000000c02a1', '5511966660001', null, 'ECO3', true, 'texto', 'linha 2')),
  :'pend2'::uuid, 'eco sem o prefixo não concilia com a mensagem assinada');
select results_eq(
  $$select status::text, externo_id from public.mensagens where id = '$$ || :'pend2' || $$'$$,
  $$values ('pendente', null::text)$$,
  'a assinada continua pendente, sem externo_id');
select is(
  (select origem::text from public.mensagens where externo_id = 'ECO3' and conversa_id = :'conv'), 'celular',
  'o eco sem prefixo entra como mensagem do celular');
-- Sem assinatura, o texto puro continua conciliando.
select public.registrar_mensagem_enviada(:'conta', :'conv', '00000000-0000-0000-0000-0000000002a2', 'texto', 'sem nome')
  as pend3 \gset
select is(
  (select mensagem_id from public.registrar_mensagem_recebida(
    '00000000-0000-0000-0000-0000000c02a1', '5511966660001', null, 'ECO4', true, 'texto', 'sem nome')),
  :'pend3'::uuid, 'sem assinatura, eco com o texto puro concilia');
update public.conversas set nao_lidas = 0 where id = :'conv';

-- ---------------------------------------------------------------------------
-- Convivência com as automações (20261208161254_automacoes.sql)
-- ---------------------------------------------------------------------------
-- Mensagem do lead continua gerando os eventos (lead novo + mensagem recebida) com a regra central desta migration.
select is((select count(*)::int from public.automacao_eventos where lead_id = :'lead' and tipo = 'lead_novo'), 1,
  'lead criado por mensagem gera lead_novo');
select is(
  (select dados ->> 'mensagem_id' from public.automacao_eventos where lead_id = :'lead' and tipo = 'mensagem_recebida'),
  :'msg', 'mensagem do lead gera mensagem_recebida');
-- Saída (CRM assinada, eco conciliado, eco do celular) não gera evento de mensagem, como nas automações.
select is((select count(*)::int from public.automacao_eventos where lead_id = :'lead' and tipo = 'mensagem_recebida'), 1,
  'envios assinados, ecos e mensagens do celular não geram mensagem_recebida');

-- Assinatura e origem juntas: a função é uma só (sem overload); posicional com p_origem continua valendo.
select is(
  (select count(*)::int from pg_proc where proname = 'registrar_mensagem_enviada' and pronamespace = 'public'::regnamespace),
  1, 'registrar_mensagem_enviada sem overload');
select public.registrar_mensagem_enviada(:'conta', :'conv', null, 'texto', 'da automação', null, null, null, 'automacao')
  as auto1 \gset
select results_eq(
  $$select origem::text, assinatura, enviado_por from public.mensagens where id = '$$ || :'auto1' || $$'$$,
  $$values ('automacao', null::text, null::uuid)$$,
  'chamada posicional da automação (9 argumentos) grava origem automacao sem assinatura');
select is(
  (select mensagem_id from public.registrar_mensagem_recebida(
    '00000000-0000-0000-0000-0000000c02a1', '5511966660001', null, 'ECO-AUTO', true, 'texto', 'da automação')),
  :'auto1'::uuid, 'eco de mensagem de automação concilia com a pendente');
select public.registrar_mensagem_enviada(:'conta', :'conv', '00000000-0000-0000-0000-0000000002a2', 'texto', 'nomeada',
  p_origem => 'crm', p_assinatura => 'At 1') as nomeada \gset
select results_eq(
  $$select origem::text, assinatura from public.mensagens where id = '$$ || :'nomeada' || $$'$$,
  $$values ('crm', 'At 1')$$,
  'chamada nomeada com p_origem e p_assinatura');
-- Prévia (20261209000511_cargos.sql): vai para conversa_previas, nunca para conversas.ultima_mensagem_previa.
select is((select previa from public.conversa_previas where conversa_id = :'conv'), 'nomeada',
  'enviada grava a prévia em conversa_previas (sem o prefixo da assinatura)');
select hasnt_column('public', 'conversas', 'ultima_mensagem_previa',
  'conversas.ultima_mensagem_previa não existe (removida em 20261209091921_cargos_contracao.sql)');
select throws_ok(
  format('select public.registrar_mensagem_enviada(%L, %L, null, %L, %L, p_origem => %L, p_assinatura => %L)',
    :'conta', :'conv', 'texto', 'x', 'lead', 'Ana'),
  '22023', 'origem_invalida', 'origem inválida continua recusada com assinatura');
select is((select count(*)::int from public.automacao_eventos where lead_id = :'lead' and tipo = 'mensagem_recebida'), 1,
  'envio de automação e envio assinado não geram mensagem_recebida');
select count(*)::int as eventos_antes_reacao from public.automacao_eventos where conta_id = :'conta' \gset
update public.conversas set nao_lidas = 0 where id = :'conv';

-- ---------------------------------------------------------------------------
-- registrar_reacao
-- ---------------------------------------------------------------------------
select (select row(c.*)::text from public.conversas c where c.id = :'conv') as conv_antes \gset
select (select row(l.*)::text from public.leads l where l.id = :'lead') as lead_antes \gset
select count(*)::int as movs from public.lead_movimentos where lead_id = :'lead' \gset
select count(*)::int as msgs from public.mensagens where conta_id = :'conta' \gset

select is(public.registrar_reacao('00000000-0000-0000-0000-0000000c02a1', '5511966660001', 'R1', false, '👍'),
  'gravada', 'reação do lead gravada');
select is(public.registrar_reacao('00000000-0000-0000-0000-0000000c02a1', '5511966660001', 'R1', false, '❤️'),
  'gravada', 'segunda reação do lead troca a primeira');
select is((select count(*)::int from public.mensagem_reacoes where mensagem_id = :'msg'), 1, 'uma reação por autor');
select is((select emoji from public.mensagem_reacoes where mensagem_id = :'msg' and autor = 'lead'), '❤️', 'emoji novo');
select is(public.registrar_reacao('00000000-0000-0000-0000-0000000c02a1', '5511966660001', 'R1', true, '😂'),
  'gravada', 'reação do celular');
select is(
  (select usuario_id from public.mensagem_reacoes where mensagem_id = :'msg' and autor = 'usuario'), null,
  'reação do celular: autor usuario sem usuario_id');
select is(public.registrar_reacao('00000000-0000-0000-0000-0000000c02a1', '5511966660001', 'NAO-EXISTE', false, '👍'),
  'nao_encontrada', 'mensagem desconhecida é ignorada');
select is(public.registrar_reacao('00000000-0000-0000-0000-0000000c02a1', '5511966660009', 'R1', false, '👍'),
  'nao_encontrada', 'externo_id de outra conversa não casa');

select is((select row(c.*)::text from public.conversas c where c.id = :'conv'), :'conv_antes',
  'reação não mexe na conversa (nao_lidas, prévia, última mensagem)');
select is((select row(l.*)::text from public.leads l where l.id = :'lead'), :'lead_antes',
  'reação não mexe no lead nem reabre do ganho');
select is((select count(*)::int from public.lead_movimentos where lead_id = :'lead'), :movs, 'reação não cria movimento');
select is((select count(*)::int from public.mensagens where conta_id = :'conta'), :msgs, 'reação não cria mensagem');
select is((select count(*)::int from public.automacao_eventos where conta_id = :'conta'), :eventos_antes_reacao,
  'reação não gera evento de automação');

-- Outra conta: mesmo telefone e mesmo externo_id, conexão da conta S → não acha a mensagem da conta R.
select is(public.registrar_reacao('00000000-0000-0000-0000-0000000c02b1', '5511966660001', 'R1', false, '👍'),
  'nao_encontrada', 'conexão de outra conta não reage a mensagem da conta R');
select is((select count(*)::int from public.mensagem_reacoes where conta_id = :'conta_s'), 0, 'e não grava nada na conta S');

-- Emoji vazio remove só a reação daquele autor.
select is(public.registrar_reacao('00000000-0000-0000-0000-0000000c02a1', '5511966660001', 'R1', false, ''),
  'removida', 'emoji vazio remove');
select results_eq(
  $$select autor::text, emoji from public.mensagem_reacoes where mensagem_id = '$$ || :'msg' || $$'$$,
  $$values ('usuario', '😂')$$,
  'só a reação do lead saiu; a do celular fica');
select is(public.registrar_reacao('00000000-0000-0000-0000-0000000c02a1', '5511966660001', 'R1', false, '❤️'),
  'gravada', 'lead reage de novo');

-- on conflict: eco da reação enviada pelo CRM (mesmo emoji) mantém quem reagiu; emoji diferente zera.
update public.mensagem_reacoes set usuario_id = '00000000-0000-0000-0000-0000000002a2', emoji = '🔥'
 where mensagem_id = :'msg' and autor = 'usuario';
select public.registrar_reacao('00000000-0000-0000-0000-0000000c02a1', '5511966660001', 'R1', true, '🔥');
select is(
  (select usuario_id from public.mensagem_reacoes where mensagem_id = :'msg' and autor = 'usuario'),
  '00000000-0000-0000-0000-0000000002a2'::uuid, 'eco com o mesmo emoji mantém o usuario_id');
select public.registrar_reacao('00000000-0000-0000-0000-0000000c02a1', '5511966660001', 'R1', true, '😮');
select results_eq(
  $$select emoji, usuario_id from public.mensagem_reacoes where mensagem_id = '$$ || :'msg' || $$' and autor = 'usuario'$$,
  $$values ('😮', null::uuid)$$,
  'emoji diferente (veio do celular) zera o usuario_id');

-- ---------------------------------------------------------------------------
-- reservar_agendadas
-- ---------------------------------------------------------------------------
insert into public.mensagens_agendadas (conta_id, conversa_id, usuario_id, tipo, texto, agendada_para) values
  (:'conta', :'conv', '00000000-0000-0000-0000-0000000002a2', 'texto', 'vencida 1', now() - interval '2 minutes'),
  (:'conta', :'conv', '00000000-0000-0000-0000-0000000002a2', 'texto', 'vencida 2', now() - interval '1 minute'),
  (:'conta', :'conv', '00000000-0000-0000-0000-0000000002a2', 'texto', 'futura', now() + interval '1 hour');

-- Vencida de outra conta: o filtro p_conta_id não a pega (e os testes não pegam agendadas de fora).
insert into public.mensagens_agendadas (id, conta_id, conversa_id, usuario_id, tipo, texto, agendada_para) values
  ('00000000-0000-0000-0000-00000000a6b1', :'conta_s', :'conv_s', '00000000-0000-0000-0000-0000000002b1', 'texto',
   'vencida S', now() - interval '3 minutes');

select is((select count(*)::int from public.reservar_agendadas(1, now(), :'conta')), 1, 'reserva até o limite');
select is((select texto from public.reservar_agendadas(10, now(), :'conta')), 'vencida 2',
  'a segunda chamada pega só a que sobrou');
select is((select count(*)::int from public.reservar_agendadas(10, now(), :'conta')), 0,
  'não pega a mesma linha duas vezes, nem a futura, nem a de outra conta');
select is((select status::text from public.mensagens_agendadas where id = '00000000-0000-0000-0000-00000000a6b1'),
  'pendente', 'a agendada da conta S continua pendente');
delete from public.mensagens_agendadas where id = '00000000-0000-0000-0000-00000000a6b1';
select is(
  (select count(*)::int from public.mensagens_agendadas where conversa_id = :'conv' and status = 'enviando'), 2,
  'reservadas ficam enviando');
select is((select count(*)::int from public.reservar_agendadas(10, now() + interval '2 hours', :'conta')), 1,
  'p_agora controla o relógio');
select is((select count(*)::int from public.recuperar_agendadas_presas(now() + interval '11 minutes', 10, :'conta')), 2,
  'presas há mais de 10 min viram falhou (a reservada no relógio adiantado ainda não)');

select is((select count(*)::int from public.automacao_eventos where conta_id = :'conta'), :eventos_antes_reacao,
  'reações (do lead, do celular e remoção) não geram evento de automação');

-- Depois de tudo isso, a mensagem nova do lead continua gerando o evento (e reentra do ganho no funil).
select mensagem_id as msg2, reentrou from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-0000000c02a1', '5511966660001', null, 'R2', false, 'texto', 'voltei') \gset
select is(
  (select count(*)::int from public.automacao_eventos
    where lead_id = :'lead' and tipo = 'mensagem_recebida' and dados ->> 'mensagem_id' = :'msg2'), 1,
  'nova mensagem do lead gera mensagem_recebida');
select is(
  (select count(*)::int from public.automacao_eventos
    where lead_id = :'lead' and tipo = 'lead_entrou_etapa' and dados ->> 'motivo' = 'reentrada_automatica'), 1,
  'reentrada do ganho gera lead_entrou_etapa');

-- ---------------------------------------------------------------------------
-- Resposta com citação
-- ---------------------------------------------------------------------------
-- Outra conversa da mesma conta (outro lead) com a mensagem R-OUTRA.
select conversa_id as conv2 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-0000000c02a1', '5511966660002', 'Lead R2', 'R-OUTRA', false, 'texto', 'de outro lead') \gset

select is(
  (select count(*)::int from pg_proc where proname = 'registrar_mensagem_recebida' and pronamespace = 'public'::regnamespace),
  1, 'registrar_mensagem_recebida sem overload');

select mensagem_id as cit1 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-0000000c02a1', '5511966660001', null, 'CIT1', false, 'texto', 'respondendo',
  p_citacao_externo_id => 'R1', p_citacao_previa => 'oi') \gset
select results_eq(
  $$select responde_a_id, citacao_externo_id, citacao_previa from public.mensagens where id = '$$ || :'cit1' || $$'$$,
  format('values (%L::uuid, %L::text, %L::text)', :'msg', 'R1', 'oi'),
  'recebida com citação resolve responde_a_id na mesma conversa');

select mensagem_id as cit2 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-0000000c02a1', '5511966660001', null, 'CIT2', false, 'texto', 'e essa?',
  p_citacao_externo_id => 'R-OUTRA', p_citacao_previa => 'de outro lead') \gset
select results_eq(
  $$select responde_a_id, citacao_externo_id, citacao_previa from public.mensagens where id = '$$ || :'cit2' || $$'$$,
  $$values (null::uuid, 'R-OUTRA'::text, 'de outro lead'::text)$$,
  'citação de mensagem de outra conversa não resolve (fica a prévia)');

select mensagem_id as cit3 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-0000000c02b1', '5511966660001', null, 'CIT3', false, 'texto', 'na conta S',
  p_citacao_externo_id => 'R1', p_citacao_previa => repeat('x', 300)) \gset
select results_eq(
  $$select responde_a_id, char_length(citacao_previa) from public.mensagens where id = '$$ || :'cit3' || $$'$$,
  $$values (null::uuid, 140)$$,
  'citação de mensagem de outra conta não resolve; prévia cortada em 140');

select mensagem_id as cit4 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-0000000c02a1', '5511966660001', 'Lead R', 'CIT4', false, 'texto', 'antiga', null, null, null,
  now()) \gset
select results_eq(
  $$select texto, responde_a_id, citacao_externo_id, citacao_previa from public.mensagens where id = '$$ || :'cit4' || $$'$$,
  $$values ('antiga'::text, null::uuid, null::text, null::text)$$,
  'chamada antiga posicional (11 argumentos) continua funcionando, sem citação');

-- Envio citando.
select public.registrar_mensagem_enviada(:'conta', :'conv', '00000000-0000-0000-0000-0000000002a2', 'texto', 'claro!',
  p_responde_a_id => :'cit1') as env_cit \gset
select results_eq(
  $$select responde_a_id, citacao_externo_id, citacao_previa from public.mensagens where id = '$$ || :'env_cit' || $$'$$,
  format('values (%L::uuid, %L::text, %L::text)', :'cit1', 'CIT1', 'respondendo'),
  'enviada com citação grava responde_a_id, citacao_externo_id e prévia');
select throws_ok(
  format('select public.registrar_mensagem_enviada(%L, %L, null, %L, %L, p_responde_a_id => (select id from public.mensagens where externo_id = %L))',
    :'conta', :'conv', 'texto', 'x', 'R-OUTRA'),
  '22023', 'citacao_invalida', 'enviada citando mensagem de outra conversa é recusada');
select throws_ok(
  format('select public.registrar_mensagem_enviada(%L, %L, null, %L, %L, p_responde_a_id => %L)',
    :'conta', :'conv', 'texto', 'x', :'pend2'),
  '22023', 'citacao_invalida', 'enviada citando mensagem sem externo_id é recusada');

-- Apagar a original só limpa responde_a_id; a prévia fica.
delete from public.mensagens where id = :'cit1';
select results_eq(
  $$select responde_a_id, citacao_externo_id, citacao_previa from public.mensagens where id = '$$ || :'env_cit' || $$'$$,
  $$values (null::uuid, 'CIT1'::text, 'respondendo'::text)$$,
  'original apagada: responde_a_id vira null e a prévia continua');

-- ---------------------------------------------------------------------------
-- FKs compostas com conta_id: reação e agendada só apontam para mensagem da mesma conta
-- ---------------------------------------------------------------------------
insert into public.mensagens (id, conta_id, conversa_id, direcao, origem, tipo, texto, status)
values ('00000000-0000-0000-0000-00000000f001', :'conta', :'conv', 'saida', 'crm', 'texto', 'fk', 'enviada');
select throws_ok(
  format($$insert into public.mensagem_reacoes (conta_id, mensagem_id, conversa_id, autor, emoji) values (%L, %L, %L, 'lead', '👍')$$,
    :'conta_s', '00000000-0000-0000-0000-00000000f001', :'conv_s'),
  '23503', null, 'reação da conta S não aponta para mensagem da conta R');
select throws_ok(
  format($$insert into public.mensagens_agendadas (conta_id, conversa_id, usuario_id, tipo, texto, agendada_para, status, mensagem_id)
    values (%L, %L, %L, 'texto', 'x', now(), 'enviada', %L)$$,
    :'conta_s', :'conv_s', '00000000-0000-0000-0000-0000000002b1', '00000000-0000-0000-0000-00000000f001'),
  '23503', null, 'agendada da conta S não aponta para mensagem da conta R');
insert into public.mensagem_reacoes (conta_id, mensagem_id, conversa_id, autor, emoji)
values (:'conta', '00000000-0000-0000-0000-00000000f001', :'conv', 'lead', '👍');
insert into public.mensagens_agendadas (id, conta_id, conversa_id, usuario_id, tipo, texto, agendada_para, status, mensagem_id)
values ('00000000-0000-0000-0000-00000000f002', :'conta', :'conv', '00000000-0000-0000-0000-0000000002a2', 'texto', 'fk',
  now(), 'enviada', '00000000-0000-0000-0000-00000000f001');
delete from public.mensagens where id = '00000000-0000-0000-0000-00000000f001';
select is((select count(*)::int from public.mensagem_reacoes where mensagem_id = '00000000-0000-0000-0000-00000000f001'), 0,
  'apagar a mensagem apaga as reações dela');
select results_eq(
  $$select conta_id, mensagem_id from public.mensagens_agendadas where id = '00000000-0000-0000-0000-00000000f002'$$,
  format($$values (%L::uuid, null::uuid)$$, :'conta'),
  'apagar a mensagem só zera mensagem_id da agendada (conta_id fica)');
delete from public.mensagens_agendadas where id = '00000000-0000-0000-0000-00000000f002';

-- ---------------------------------------------------------------------------
-- RLS e permissões
-- ---------------------------------------------------------------------------
set local role authenticated;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000002a2","role":"authenticated"}', true);
select is((select count(*)::int from public.mensagem_reacoes) + (select count(*)::int from public.mensagens_agendadas), 5,
  'atendente que vê a conversa vê reações e agendadas');
select throws_ok($$delete from public.mensagens_agendadas$$, '42501', null, 'front não apaga agendadas');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000002a1","role":"authenticated"}', true);
select is((select count(*)::int from public.mensagens_agendadas), 3, 'admin vê as agendadas da conta');

-- Conversa transferida para outra pessoa: o atendente que agendou (sem ver_todas) deixa de ver a agendada.
reset role;
update public.conversas set responsavel_id = '00000000-0000-0000-0000-0000000002a1' where id = :'conv';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000002a2","role":"authenticated"}', true);
select is(
  (select count(*)::int from public.mensagens_agendadas where usuario_id = '00000000-0000-0000-0000-0000000002a2'), 0,
  'agendada some para o autor depois da transferência');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000002a3","role":"authenticated"}', true);
select is((select count(*)::int from public.mensagem_reacoes) + (select count(*)::int from public.mensagens_agendadas), 0,
  'outro atendente (sem acesso à conversa) não vê');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000002b1","role":"authenticated"}', true);
select is((select count(*)::int from public.mensagem_reacoes) + (select count(*)::int from public.mensagens_agendadas), 0,
  'outra conta não vê');

-- Cargo só com funil.ver (sem mensagens.ver): vê a conversa pelo Funil, mas não reações, agendadas nem a prévia.
reset role;
update public.conversas set responsavel_id = '00000000-0000-0000-0000-0000000002a4' where id = :'conv';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000002a4","role":"authenticated"}', true);
select is((select count(*)::int from public.conversas where id = :'conv'), 1, 'cargo só funil.ver vê a conversa');
select is((select count(*)::int from public.mensagem_reacoes), 0, 'cargo só funil.ver vê 0 reações');
select is((select count(*)::int from public.mensagens_agendadas), 0, 'cargo só funil.ver vê 0 agendadas');
select is((select count(*)::int from public.conversa_previas), 0, 'nem a prévia');

select is(
  has_function_privilege('authenticated', 'public.registrar_reacao(uuid, text, text, boolean, text)', 'execute')
  or has_function_privilege('authenticated', 'public.reservar_agendadas(integer, timestamptz, uuid)', 'execute')
  or has_function_privilege('authenticated', 'public.recuperar_agendadas_presas(timestamptz, integer, uuid)', 'execute')
  or has_function_privilege('authenticated',
    'public.registrar_mensagem_enviada(uuid, uuid, uuid, public.mensagem_tipo, text, text, text, text, public.mensagem_origem, text, uuid, boolean)',
    'execute')
  or has_function_privilege('authenticated',
    'public.registrar_mensagem_recebida(uuid, text, text, text, boolean, public.mensagem_tipo, text, text, text, text, timestamptz, text, text, jsonb)',
    'execute'),
  false, 'authenticated não executa as funções novas');
select throws_ok($$select public.reservar_agendadas(10)$$, '42501', null, 'chamar reservar_agendadas dá permissão negada');

select * from finish();
rollback;
