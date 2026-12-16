begin;
create extension if not exists pgtap with schema extensions;
select plan(160);

-- Conta A: admin (a1), atendente com acesso à conexão (a2), atendente sem acesso (a3). Conta B: admin (b1).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000da1', 'admin.da@example.test'),
  ('00000000-0000-0000-0000-000000000da2', 'at1.da@example.test'),
  ('00000000-0000-0000-0000-000000000da3', 'at2.da@example.test'),
  ('00000000-0000-0000-0000-000000000db1', 'admin.db@example.test');
\set a1 '00000000-0000-0000-0000-000000000da1'
\set a2 '00000000-0000-0000-0000-000000000da2'
\set a3 '00000000-0000-0000-0000-000000000da3'
\set b1 '00000000-0000-0000-0000-000000000db1'
\set cx '00000000-0000-0000-0000-00000000cda1'
\set cx2 '00000000-0000-0000-0000-00000000cda2'
\set cxb '00000000-0000-0000-0000-00000000cdb1'

select public.criar_conta(:'a1', 'admin.da@example.test', 'Conta DA', 'Admin DA') as conta \gset
select public.criar_conta(:'b1', 'admin.db@example.test', 'Conta DB', 'Admin DB') as conta_b \gset
select id as cargo_atendente from public.cargos where conta_id = :'conta' and nome = 'Atendente' \gset
insert into public.membros (conta_id, usuario_id, cargo_id, nome, email) values
  (:'conta', :'a2', :'cargo_atendente', 'At 1', 'at1.da@example.test'),
  (:'conta', :'a3', :'cargo_atendente', 'At 2', 'at2.da@example.test');
select id as funil from public.funis where conta_id = :'conta' \gset
select id as funil_b from public.funis where conta_id = :'conta_b' \gset
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  (:'cx', :'conta', 'Vendas', 'https://evo-da.example.test', 'vendas-da', :'funil'),
  (:'cx2', :'conta', 'Suporte', 'https://evo-da.example.test', 'suporte-da', :'funil'),
  (:'cxb', :'conta_b', 'Vendas B', 'https://evo-db.example.test', 'vendas-db', :'funil_b');
insert into public.usuario_conexoes (conta_id, usuario_id, conexao_id) values (:'conta', :'a2', :'cx');

-- ---------------------------------------------------------------------------
-- 1. Estrutura
-- ---------------------------------------------------------------------------
select has_column('public', 'conversas', 'situacao', 'conversas.situacao existe');
select has_table('public', 'atendimentos', 'tabela atendimentos existe');
select has_table('public', 'conversa_eventos', 'tabela conversa_eventos existe');
select ok(
  (select count(*) = 2 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename in ('atendimentos', 'conversa_eventos')),
  'atendimentos e conversa_eventos no Realtime');

-- ---------------------------------------------------------------------------
-- 2. Numeração por conta (trigger de insert em conversas)
-- ---------------------------------------------------------------------------
select conversa_id as conv1, lead_id as lead1, mensagem_id as m1 from public.registrar_mensagem_recebida(
  :'cx', '5511966660001', 'Lead 1', 'DA1', false, 'texto', 'oi') \gset
select conversa_id as conv2, lead_id as lead2 from public.registrar_mensagem_recebida(
  :'cx', '5511966660002', 'Lead 2', 'DA2', false, 'texto', 'oi') \gset
select conversa_id as convb, lead_id as leadb from public.registrar_mensagem_recebida(
  :'cxb', '5511966660009', 'Lead B', 'DB1', false, 'texto', 'oi') \gset
select public.iniciar_conversa(:'conta', :'lead1', :'cx2', :'a2') as conv3 \gset

select results_eq(
  format($$select a.numero, c.situacao::text, a.aberto_por, a.finalizado_em
             from public.conversas c join public.atendimentos a on a.id = c.atendimento_id
            where c.id in (%L, %L, %L) order by a.numero$$, :'conv1', :'conv2', :'conv3'),
  format($$values (1::bigint, 'aberta', null::uuid, null::timestamptz), (2, 'aberta', null, null), (3, 'aberta', %L::uuid, null)$$, :'a2'),
  'conversas novas abrem #1, #2, #3 na conta (iniciar_conversa: aberto por quem iniciou)');
select is((select a.numero from public.atendimentos a join public.conversas c on c.atendimento_id = a.id where c.id = :'convb'),
  1::bigint, 'outra conta tem sequência própria');
select is((select ultimo from public.atendimento_contadores where conta_id = :'conta'), 3::bigint, 'contador da conta em 3');
select is(
  (select tipo::text || ':' || (dados ->> 'numero') from public.conversa_eventos where conversa_id = :'conv1'),
  'atendimento_iniciado:1', 'evento atendimento_iniciado com o número');
select throws_ok(
  format($$update public.conversas set espera_ate = now() + interval '1 hour' where id = %L$$, :'conv1'),
  '23514', null, 'espera_ate só com a conversa em espera');

-- ---------------------------------------------------------------------------
-- 3. Responsável: atendente_alterado
-- ---------------------------------------------------------------------------
select ok((select count(*) = 1 from public.atribuir_responsavel_conversa(:'conta', :'conv1', :'a2', false, :'a1')),
  'atribuir devolve a conversa');
select results_eq(
  format($$select usuario_id, dados ->> 'responsavel_de', dados ->> 'responsavel_para' from public.conversa_eventos
            where conversa_id = %L and tipo = 'atendente_alterado'$$, :'conv1'),
  format($$values (%L::uuid, null::text, %L::text)$$, :'a1', :'a2'),
  'atendente_alterado com autor, de e para');
select public.atribuir_responsavel_conversa(:'conta', :'conv1', :'a2', false, :'a1');
select is((select count(*)::int from public.conversa_eventos where conversa_id = :'conv1' and tipo = 'atendente_alterado'), 1,
  'atribuir o mesmo responsável não grava evento');
select is((select responsavel_id from public.leads where id = :'lead1'), :'a2'::uuid, 'lead 1 tem a2 como atendente principal');

-- ---------------------------------------------------------------------------
-- 4. Finalizar e desfazer
-- ---------------------------------------------------------------------------
update public.conversas set nao_lidas = 4 where id = :'conv1';
select atendimento_id as at1 from public.conversas where id = :'conv1' \gset
select results_eq(
  format($$select atendimento_id, numero, responsavel_anterior from public.finalizar_atendimento(%L, %L, %L)$$, :'conta', :'conv1', :'a2'),
  format($$values (%L::uuid, 1::bigint, %L::uuid)$$, :'at1', :'a2'),
  'finalizar devolve atendimento, número e responsável anterior');
select results_eq(
  format($$select situacao::text, responsavel_id, nao_lidas, aguardando_desde from public.conversas where id = %L$$, :'conv1'),
  $$values ('finalizada', null::uuid, 0, null::timestamptz)$$,
  'finalizada: sem responsável, sem não lidas, sem aguardando');
select results_eq(
  format($$select finalizado_em is not null, finalizado_por from public.atendimentos where id = %L$$, :'at1'),
  format($$values (true, %L::uuid)$$, :'a2'),
  'atendimento com finalizado_em e finalizado_por');
select is(
  (select (dados ->> 'numero') || ':' || (dados ->> 'responsavel_anterior') from public.conversa_eventos
    where conversa_id = :'conv1' and tipo = 'atendimento_finalizado'),
  '1:' || :'a2', 'evento atendimento_finalizado com número e responsável anterior');
select ok(
  (select bool_and(dados ? 'responsavel_anterior') from public.conversa_eventos where tipo = 'atendimento_finalizado'),
  'atendimento_finalizado sempre grava responsavel_anterior (null = fila)');
select is(
  (select count(*)::int from pg_proc p where p.oid = 'public.desfazer_finalizacao(uuid, uuid, uuid, uuid)'::regprocedure
      and not ('p_responsavel_anterior' = any (p.proargnames))),
  1, 'desfazer_finalizacao não recebe o responsável anterior do cliente');
select throws_ok(format($$select * from public.finalizar_atendimento(%L, %L, %L)$$, :'conta', :'conv1', :'a2'),
  '55000', 'situacao_invalida', 'finalizar conversa já finalizada: situacao_invalida');
select throws_ok(format($$select * from public.finalizar_atendimento(%L, %L, %L)$$, :'conta_b', :'conv2', :'b1'),
  'P0002', 'conversa_inexistente', 'finalizar conversa de outra conta: conversa_inexistente');

select results_eq(
  format($$select atendimento_id, numero from public.desfazer_finalizacao(%L, %L, %L, %L)$$, :'conta', :'conv1', :'a1', :'at1'),
  format($$values (%L::uuid, 1::bigint)$$, :'at1'),
  'desfazer reabre o mesmo atendimento');
select results_eq(
  format($$select c.situacao::text, c.responsavel_id, a.finalizado_em, a.finalizado_por
             from public.conversas c join public.atendimentos a on a.id = c.atendimento_id where c.id = %L$$, :'conv1'),
  format($$values ('aberta', %L::uuid, null::timestamptz, null::uuid)$$, :'a2'),
  'desfazer: aberta, responsável anterior (do evento, não de quem desfez), finalização apagada');
select is((select count(*)::int from public.conversa_eventos where conversa_id = :'conv1' and tipo = 'reaberto'), 1,
  'desfazer grava evento reaberto');
select is((select aguardando_desde from public.conversas where id = :'conv1'),
  (select criado_em from public.mensagens where id = :'m1'), 'desfazer recalcula aguardando_desde');
select throws_ok(format($$select * from public.desfazer_finalizacao(%L, %L, %L, %L)$$, :'conta', :'conv1', :'a2', :'at1'),
  '55000', 'situacao_invalida', 'desfazer com a conversa aberta: situacao_invalida');

select * from public.finalizar_atendimento(:'conta', :'conv1', :'a2');
select throws_ok(format($$select * from public.desfazer_finalizacao(%L, %L, %L, %L)$$, :'conta', :'conv1', :'a3', :'at1'),
  '42501', 'sem_permissao', 'desfazer por quem não finalizou (sem acesso total): sem_permissao');
select results_eq(
  format($$select atendimento_id from public.desfazer_finalizacao(%L, %L, %L, %L)$$, :'conta', :'conv1', :'a2', :'at1'),
  format($$values (%L::uuid)$$, :'at1'),
  'quem finalizou desfaz');
select * from public.finalizar_atendimento(:'conta', :'conv1', :'a2');
select throws_ok(format($$select * from public.desfazer_finalizacao(%L, %L, %L, gen_random_uuid())$$, :'conta', :'conv1', :'a2'),
  '55000', 'situacao_invalida', 'desfazer com outro atendimento: situacao_invalida');
update public.atendimentos set finalizado_em = now() - interval '61 seconds' where id = :'at1';
select throws_ok(format($$select * from public.desfazer_finalizacao(%L, %L, %L, %L)$$, :'conta', :'conv1', :'a2', :'at1'),
  '55000', 'desfazer_expirado', 'desfazer depois de 60 s: desfazer_expirado');

-- ---------------------------------------------------------------------------
-- 5. Reabrir
-- ---------------------------------------------------------------------------
select results_eq(
  format($$select numero from public.reabrir_atendimento(%L, %L, %L)$$, :'conta', :'conv1', :'a1'),
  $$values (4::bigint)$$, 'reabrir abre o atendimento #4');
select results_eq(
  format($$select c.situacao::text, c.responsavel_id, a.aberto_por from public.conversas c
             join public.atendimentos a on a.id = c.atendimento_id where c.id = %L$$, :'conv1'),
  format($$values ('aberta', %L::uuid, %L::uuid)$$, :'a1', :'a1'),
  'reabrir: aberta, quem reabriu é o responsável e aberto_por');
select throws_ok(format($$select * from public.reabrir_atendimento(%L, %L, %L)$$, :'conta', :'conv1', :'a1'),
  '55000', 'situacao_invalida', 'reabrir conversa aberta: situacao_invalida');

-- ---------------------------------------------------------------------------
-- 6. Em espera e retomar
-- ---------------------------------------------------------------------------
select throws_ok(format($$select public.colocar_em_espera(%L, %L, %L, now() - interval '1 minute')$$, :'conta', :'conv1', :'a1'),
  '22023', 'prazo_invalido', 'prazo no passado: prazo_invalido');
select throws_ok(format($$select public.colocar_em_espera(%L, %L, %L, now() + interval '13 months')$$, :'conta', :'conv1', :'a1'),
  '22023', 'prazo_invalido', 'prazo depois de 1 ano: prazo_invalido');
select public.colocar_em_espera(:'conta', :'conv1', :'a1', now() + interval '1 hour');
select results_eq(
  format($$select situacao::text, espera_ate, responsavel_id from public.conversas where id = %L$$, :'conv1'),
  format($$values ('em_espera', now() + interval '1 hour', %L::uuid)$$, :'a1'),
  'em espera com prazo e o mesmo responsável');
select public.colocar_em_espera(:'conta', :'conv1', :'a1', null);
select is((select espera_ate from public.conversas where id = :'conv1'), null::timestamptz, 'em espera: troca para sem prazo');
select is((select count(*)::int from public.conversa_eventos where conversa_id = :'conv1' and tipo = 'espera_iniciada'), 2,
  'cada espera grava espera_iniciada');
select public.retomar_atendimento(:'conta', :'conv1', :'a1');
select is((select situacao::text from public.conversas where id = :'conv1'), 'aberta', 'retomar volta a aberta');
select is(
  (select dados ->> 'motivo' from public.conversa_eventos where conversa_id = :'conv1' and tipo = 'retomada'),
  'atendente', 'evento retomada com motivo atendente');
select throws_ok(format($$select public.retomar_atendimento(%L, %L, %L)$$, :'conta', :'conv1', :'a1'),
  '55000', 'situacao_invalida', 'retomar conversa aberta: situacao_invalida');

-- ---------------------------------------------------------------------------
-- 7. Lead escreve
-- ---------------------------------------------------------------------------
-- em_espera → aberta, mesmo atendimento.
select atendimento_id as at4 from public.conversas where id = :'conv1' \gset
select public.colocar_em_espera(:'conta', :'conv1', :'a1', now() + interval '1 hour');
update public.conversas set nao_lidas = 0 where id = :'conv1';
select mensagem_id as m_espera from public.registrar_mensagem_recebida(:'cx', '5511966660001', 'Lead 1', 'DA3', false, 'texto', 'oi de novo') \gset
select results_eq(
  format($$select situacao::text, espera_ate, responsavel_id, atendimento_id, nao_lidas from public.conversas where id = %L$$, :'conv1'),
  format($$values ('aberta', null::timestamptz, %L::uuid, %L::uuid, 1)$$, :'a1', :'at4'),
  'lead escreve em espera: aberta, mesmo atendimento e responsável');
select is(
  (select dados ->> 'motivo' from public.conversa_eventos where conversa_id = :'conv1' and tipo = 'espera_encerrada'),
  'lead_escreveu', 'evento espera_encerrada com motivo lead_escreveu');

-- finalizada → atendimento novo com o atendente principal do lead (a2).
select * from public.finalizar_atendimento(:'conta', :'conv1', :'a1');
select mensagem_id as m_reab from public.registrar_mensagem_recebida(:'cx', '5511966660001', 'Lead 1', 'DA4', false, 'texto', 'voltei') \gset
select results_eq(
  format($$select c.situacao::text, c.responsavel_id, a.numero, a.aberto_por, c.nao_lidas from public.conversas c
             join public.atendimentos a on a.id = c.atendimento_id where c.id = %L$$, :'conv1'),
  format($$values ('aberta', %L::uuid, 5::bigint, null::uuid, 1)$$, :'a2'),
  'lead escreve finalizada: atendimento #5, responsável = atendente principal');
select is(
  (select count(*)::int from public.automacao_eventos where tipo = 'mensagem_recebida' and dados ->> 'mensagem_id' = :'m_reab'),
  1, 'mensagem do lead em conversa reaberta dispara o gatilho de mensagem');
select is((select aguardando_desde from public.conversas where id = :'conv1'),
  (select criado_em from public.mensagens where id = :'m_reab'), 'aguardando_desde começa na mensagem que reabriu');

-- finalizada sem atendente principal → fila.
select * from public.finalizar_atendimento(:'conta', :'conv2', :'a1');
select count(*) from public.registrar_mensagem_recebida(:'cx', '5511966660002', 'Lead 2', 'DA5', false, 'texto', 'oi?');
select results_eq(
  format($$select situacao::text, responsavel_id from public.conversas where id = %L$$, :'conv2'),
  $$values ('aberta', null::uuid)$$,
  'lead sem atendente principal: reabre na fila');

-- arquivada: grava a mensagem, sem não lidas, gatilho nem entrada/reentrada no funil.
select id as etapa_ganho from public.etapas where funil_id = :'funil' and tipo = 'ganho' \gset
select public.mover_lead(:'conta', :'lead2', :'etapa_ganho', 'manual', :'a1');
select count(*)::int as negocios_lead2 from public.negocios where lead_id = :'lead2' \gset
select agendadas_canceladas from public.arquivar_conversa(:'conta', :'conv2', :'a1');
select mensagem_id as m_arq, reentrou as reentrou_arq from public.registrar_mensagem_recebida(
  :'cx', '5511966660002', 'Lead 2', 'DA6', false, 'texto', 'alô') \gset
select results_eq(
  format($$select situacao::text, nao_lidas from public.conversas where id = %L$$, :'conv2'),
  $$values ('arquivada', 0)$$, 'arquivada: continua arquivada e sem não lidas');
select ok(:'m_arq'::uuid is not null and exists (select 1 from public.mensagens where id = :'m_arq'), 'arquivada: a mensagem é gravada');
select is(
  (select count(*)::int from public.automacao_eventos where dados ->> 'mensagem_id' = :'m_arq'), 0,
  'arquivada: nenhum evento de automação');
select ok(not :'reentrou_arq'::boolean and (select count(*)::int from public.negocios where lead_id = :'lead2') = :negocios_lead2,
  'arquivada: sem entrada nem reentrada no funil');
select is((select aguardando_desde from public.conversas where id = :'conv2'), null::timestamptz,
  'arquivada: aguardando_desde não é preenchido');
select conversa_id as conv_rg from public.registrar_chamada_perdida(:'cx', '5511966660002', 'CALL1') \gset
select is((select nao_lidas from public.conversas where id = :'conv2'), 0, 'arquivada: chamada perdida não soma não lidas');

-- Fora do horário: só um dia com faixa (daqui a 3 dias), então agora está fechado.
insert into public.respostas_fora_horario (conta_id, ativo) values (:'conta', true);
select public.salvar_horario_comercial(:'conta', jsonb_build_array(jsonb_build_object(
  'diaSemana', ((extract(dow from now() at time zone 'America/Sao_Paulo')::int + 3) % 7), 'inicio', '08:00', 'fim', '09:00')));
select is(public.periodo_resposta_fora_horario(:'conta', :'conv2', :'m_arq'), null::timestamptz,
  'arquivada: não responde fora do horário');
select isnt(public.periodo_resposta_fora_horario(:'conta', :'conv1', :'m_reab'), null::timestamptz,
  'controle: conversa aberta responde fora do horário');
delete from public.respostas_fora_horario where conta_id = :'conta';

-- ---------------------------------------------------------------------------
-- 8. Eco do celular
-- ---------------------------------------------------------------------------
select * from public.finalizar_atendimento(:'conta', :'conv1', :'a1');
select count(*) from public.registrar_mensagem_recebida(:'cx', '5511966660001', null, 'DA7', true, 'texto', 'escrevi do celular');
select results_eq(
  format($$select c.situacao::text, c.responsavel_id, a.numero from public.conversas c
             join public.atendimentos a on a.id = c.atendimento_id where c.id = %L$$, :'conv1'),
  $$values ('aberta', null::uuid, 7::bigint)$$,
  'eco do celular em finalizada: atendimento novo sem responsável');
select public.colocar_em_espera(:'conta', :'conv1', :'a1', null);
select count(*) from public.registrar_mensagem_recebida(:'cx', '5511966660001', null, 'DA8', true, 'texto', 'outra do celular');
select is((select situacao::text from public.conversas where id = :'conv1'), 'aberta', 'eco do celular em espera: retoma');
select is(
  (select dados ->> 'motivo' from public.conversa_eventos where conversa_id = :'conv1' and tipo = 'retomada'
    order by criado_em desc limit 1),
  'celular', 'retomada pelo celular');
select count(*) from public.registrar_mensagem_recebida(:'cx', '5511966660002', null, 'DA9', true, 'texto', 'celular na arquivada');
select is((select situacao::text from public.conversas where id = :'conv2'), 'arquivada', 'eco do celular em arquivada: continua');

-- ---------------------------------------------------------------------------
-- 9. Envio: atendente, automação e agendada
-- ---------------------------------------------------------------------------
-- Atendente em finalizada → atendimento novo com ele.
select * from public.finalizar_atendimento(:'conta', :'conv1', :'a1');
select public.registrar_mensagem_enviada(:'conta', :'conv1', :'a2', 'texto', 'oi, voltei') as m_env \gset
select results_eq(
  format($$select c.situacao::text, c.responsavel_id, a.numero, a.aberto_por from public.conversas c
             join public.atendimentos a on a.id = c.atendimento_id where c.id = %L$$, :'conv1'),
  format($$values ('aberta', %L::uuid, 8::bigint, %L::uuid)$$, :'a2', :'a2'),
  'atendente envia em finalizada: atendimento novo com ele');
-- Atendente em espera → retoma.
select public.colocar_em_espera(:'conta', :'conv1', :'a2', null);
select public.registrar_mensagem_enviada(:'conta', :'conv1', :'a2', 'texto', 'retomando');
select is((select situacao::text from public.conversas where id = :'conv1'), 'aberta', 'atendente envia em espera: retoma');

-- Automação e agendada não reabrem nem retomam.
select public.colocar_em_espera(:'conta', :'conv1', :'a2', null);
select public.registrar_mensagem_enviada(:'conta', :'conv1', null, 'texto', 'msg da automação', p_origem => 'automacao');
select public.registrar_mensagem_enviada(:'conta', :'conv1', :'a2', 'texto', 'agendada', p_agendada => true);
select is((select situacao::text from public.conversas where id = :'conv1'), 'em_espera', 'automação e agendada: continua em espera');
select * from public.finalizar_atendimento(:'conta', :'conv1', :'a2');
select atendimento_id as at_fin from public.conversas where id = :'conv1' \gset
select public.registrar_mensagem_enviada(:'conta', :'conv1', null, 'texto', 'automação de novo', p_origem => 'automacao');
select public.registrar_mensagem_enviada(:'conta', :'conv1', :'a2', 'texto', 'agendada de novo', p_agendada => true);
select results_eq(
  format($$select situacao::text, responsavel_id, atendimento_id from public.conversas where id = %L$$, :'conv1'),
  format($$values ('finalizada', null::uuid, %L::uuid)$$, :'at_fin'),
  'automação e agendada em finalizada: não reabrem nem atribuem');

-- Arquivada: ninguém envia.
select throws_ok(format($$select public.registrar_mensagem_enviada(%L, %L, %L, 'texto', 'x')$$, :'conta', :'conv2', :'a1'),
  '55000', 'conversa_arquivada', 'atendente em arquivada: conversa_arquivada');
select throws_ok(format($$select public.registrar_mensagem_enviada(%L, %L, null, 'texto', 'x', p_origem => 'automacao')$$, :'conta', :'conv2'),
  '55000', 'conversa_arquivada', 'automação em arquivada: conversa_arquivada');
select throws_ok(format($$select public.registrar_mensagem_enviada(%L, %L, %L, 'texto', 'x', p_agendada => true)$$, :'conta', :'conv2', :'a1'),
  '55000', 'conversa_arquivada', 'agendada em arquivada: conversa_arquivada');

-- ---------------------------------------------------------------------------
-- 10. com_falha, aguardando_desde, em_automacao
-- ---------------------------------------------------------------------------
select public.reabrir_atendimento(:'conta', :'conv1', :'a2');
-- Nesta transação now() não anda: as saídas ganham clock_timestamp() para "a última" ser a mais nova.
select public.registrar_mensagem_enviada(:'conta', :'conv1', :'a2', 'texto', 'vai falhar') as m_f \gset
update public.mensagens set criado_em = clock_timestamp() where id = :'m_f';
select is((select com_falha from public.conversas where id = :'conv1'), false, 'envio pendente: sem falha');
select public.falhar_envio(:'conta', :'m_f', 'erro');
select is((select com_falha from public.conversas where id = :'conv1'), true, 'última saída falhou: com_falha');
select public.confirmar_envio(:'conta', :'m_f', 'EXT-F1');
select is((select com_falha from public.conversas where id = :'conv1'), false, 'reenviada com sucesso: sem falha');
select public.registrar_mensagem_enviada(:'conta', :'conv1', null, 'texto', 'automação depois', p_origem => 'automacao') as m_auto \gset
update public.mensagens set criado_em = clock_timestamp() where id = :'m_auto';
select public.confirmar_envio(:'conta', :'m_auto', 'EXT-A1');
select public.atualizar_status_mensagem(:'cx', 'EXT-A1', 'falhou');
select is((select com_falha from public.conversas where id = :'conv1'), true, 'falha vinda do webhook (automação): com_falha');
update public.mensagens set criado_em = now() - interval '1 minute' where id in (:'m_f', :'m_auto');
select public.registrar_mensagem_enviada(:'conta', :'conv1', :'a2', 'texto', 'nova tentativa');
select is((select com_falha from public.conversas where id = :'conv1'), false, 'saída mais nova não falhou: sem falha');

-- aguardando_desde
select mensagem_id as m_ag1 from public.registrar_mensagem_recebida(:'cx', '5511966660001', 'Lead 1', 'DA10', false, 'texto', 'oi?') \gset
select count(*) from public.registrar_mensagem_recebida(:'cx', '5511966660001', 'Lead 1', 'DA11', false, 'texto', 'alguém?');
select is((select aguardando_desde from public.conversas where id = :'conv1'),
  (select criado_em from public.mensagens where id = :'m_ag1'), 'aguardando_desde: a mais antiga sem resposta');
insert into public.mensagens (conta_id, conversa_id, direcao, origem, tipo, texto, status)
values (:'conta', :'conv1', 'saida', 'fora_horario', 'texto', 'estamos fechados', 'pendente');
select isnt((select aguardando_desde from public.conversas where id = :'conv1'), null::timestamptz,
  'resposta fora do horário não zera aguardando_desde');
select is(public.conversa_aguardando_desde(:'conv1'), (select criado_em from public.mensagens where id = :'m_ag1'),
  'conversa_aguardando_desde (backfill) dá o mesmo valor');
select public.registrar_mensagem_enviada(:'conta', :'conv1', null, 'texto', 'automação responde', p_origem => 'automacao') as m_resp \gset
update public.mensagens set criado_em = clock_timestamp() where id = :'m_resp';
select is((select aguardando_desde from public.conversas where id = :'conv1'), null::timestamptz, 'saída da automação zera aguardando_desde');
select is(public.conversa_aguardando_desde(:'conv1'), null::timestamptz, 'conversa_aguardando_desde: nada pendente');

-- em_automacao
insert into public.automacoes (id, conta_id, nome) values ('00000000-0000-0000-0000-0000000da0a1', :'conta', 'Fluxo DA');
select public.publicar_automacao(:'conta', '00000000-0000-0000-0000-0000000da0a1',
  '{"nos":[{"id":"g","tipo":"gatilho","config":{}},{"id":"n1","tipo":"esperar_tempo","config":{}}],"arestas":[{"id":"e1","origem":"g","saida":"padrao","destino":"n1"}]}'::jsonb,
  'manual', '{}'::jsonb, 'apos_terminar', '{}'::jsonb, :'a1') as versao \gset
insert into public.automacao_execucoes (conta_id, automacao_id, versao_id, lead_id, conversa_id, status, no_atual, trava_token, trava_ate)
values (:'conta', '00000000-0000-0000-0000-0000000da0a1', :'versao', :'lead1', :'conv1', 'ativa', 'n1',
  '00000000-0000-0000-0000-00000000d0c1', now() + interval '2 minutes')
returning id as exec1 \gset
select is((select em_automacao from public.conversas where id = :'conv1'), true, 'execução ativa: em_automacao');
update public.automacao_execucoes set status = 'esperando' where id = :'exec1';
select is((select em_automacao from public.conversas where id = :'conv1'), true, 'esperando continua em_automacao');
update public.automacao_execucoes set status = 'concluida', finalizado_em = now() where id = :'exec1';
select is((select em_automacao from public.conversas where id = :'conv1'), false, 'execução concluída: sai de em_automacao');
update public.automacao_execucoes set status = 'ativa', finalizado_em = null where id = :'exec1';
update public.automacao_execucoes set conversa_id = :'conv3' where id = :'exec1';
select results_eq(
  format($$select id, em_automacao from public.conversas where id in (%L, %L) order by id = %L$$, :'conv1', :'conv3', :'conv3'),
  format($$values (%L::uuid, false), (%L::uuid, true)$$, :'conv1', :'conv3'),
  'execução troca de conversa: as duas recalculam');
delete from public.automacao_execucoes where id = :'exec1';
select is((select em_automacao from public.conversas where id = :'conv3'), false, 'execução apagada: sai de em_automacao');

-- ---------------------------------------------------------------------------
-- 11. Nós de automação: definir responsável e finalizar atendimento
-- ---------------------------------------------------------------------------
insert into public.automacao_execucoes (conta_id, automacao_id, versao_id, lead_id, conversa_id, status, no_atual, trava_token, trava_ate)
values (:'conta', '00000000-0000-0000-0000-0000000da0a1', :'versao', :'lead1', :'conv1', 'ativa', 'n1',
  '00000000-0000-0000-0000-00000000d0c2', now() + interval '2 minutes')
returning id as exec2 \gset
select is(
  (select status::text from public.automacao_definir_responsavel(:'conta', :'exec2', '00000000-0000-0000-0000-00000000d0c2', 'd1', :'a1', false, 'n1')),
  'ok', 'definir responsável ok');
select is(
  (select dados ->> 'motivo' from public.conversa_eventos where conversa_id = :'conv1' and tipo = 'atendente_alterado'
    order by criado_em desc limit 1),
  'automacao', 'definir responsável grava atendente_alterado (automação)');
select throws_ok(
  format($$select * from public.automacao_finalizar_atendimento(%L, %L, gen_random_uuid(), 'f1')$$, :'conta', :'exec2'),
  '55000', 'lease_perdido', 'finalizar pela automação confere o lease');
select results_eq(
  format($$select status::text, numero, detalhe from public.automacao_finalizar_atendimento(%L, %L, %L, 'f1')$$,
    :'conta', :'exec2', '00000000-0000-0000-0000-00000000d0c2'),
  format($$values ('ok', (select a.numero from public.atendimentos a join public.conversas c on c.atendimento_id = a.id where c.id = %L), null::text)$$, :'conv1'),
  'nó finalizar atendimento: ok com o número');
select results_eq(
  format($$select c.situacao::text, c.responsavel_id, a.finalizado_em is not null, a.finalizado_por from public.conversas c
             join public.atendimentos a on a.id = c.atendimento_id where c.id = %L$$, :'conv1'),
  $$values ('finalizada', null::uuid, true, null::uuid)$$,
  'finalizado pela automação: finalizado_por nulo');
select results_eq(
  format($$select status::text, no_tipo from public.automacao_passos where execucao_id = %L and no_id = 'f1'$$, :'exec2'),
  $$values ('ok', 'finalizar_atendimento')$$,
  'passo finalizar_atendimento gravado');
select is((select status::text from public.automacao_execucoes where id = :'exec2'), 'concluida', 'sem próximo nó, a execução conclui');
insert into public.automacao_execucoes (conta_id, automacao_id, versao_id, lead_id, conversa_id, status, no_atual, trava_token, trava_ate)
values (:'conta', '00000000-0000-0000-0000-0000000da0a1', :'versao', :'lead1', :'conv1', 'ativa', 'n1',
  '00000000-0000-0000-0000-00000000d0c3', now() + interval '2 minutes')
returning id as exec3 \gset
select results_eq(
  format($$select status::text, detalhe from public.automacao_finalizar_atendimento(%L, %L, %L, 'f1', 'n1')$$,
    :'conta', :'exec3', '00000000-0000-0000-0000-00000000d0c3'),
  $$values ('pulado', 'atendimento_nao_aberto')$$,
  'conversa já finalizada: pulado, e avança');
select is((select status::text || ':' || no_atual from public.automacao_execucoes where id = :'exec3'), 'ativa:n1',
  'pulado avança para o próximo nó');

-- ---------------------------------------------------------------------------
-- 12. Arquivar e desarquivar
-- ---------------------------------------------------------------------------
select public.reabrir_atendimento(:'conta', :'conv1', :'a2');
select atendimento_id as at_arq from public.conversas where id = :'conv1' \gset
insert into public.mensagens_agendadas (id, conta_id, conversa_id, usuario_id, tipo, texto, agendada_para) values
  ('00000000-0000-0000-0000-0000000da9a1', :'conta', :'conv1', :'a2', 'texto', 'lembrete', now() + interval '1 day');
insert into public.mensagens_agendadas (id, conta_id, conversa_id, usuario_id, tipo, texto, agendada_para, status) values
  ('00000000-0000-0000-0000-0000000da9a2', :'conta', :'conv1', :'a2', 'texto', 'já enviada', now() - interval '1 day', 'enviada');
update public.conversas set nao_lidas = 2 where id = :'conv1';
select results_eq(
  format($$select atendimento_id, agendadas_canceladas from public.arquivar_conversa(%L, %L, %L)$$, :'conta', :'conv1', :'a2'),
  format($$values (%L::uuid, array[%L::uuid])$$, :'at_arq', '00000000-0000-0000-0000-0000000da9a1'),
  'arquivar devolve o atendimento e as agendadas canceladas');
select results_eq(
  format($$select c.situacao::text, c.responsavel_id, c.nao_lidas, a.finalizado_por from public.conversas c
             join public.atendimentos a on a.id = c.atendimento_id where c.id = %L$$, :'conv1'),
  format($$values ('arquivada', null::uuid, 0, %L::uuid)$$, :'a2'),
  'arquivada: atendimento finalizado, sem responsável e sem não lidas');
select results_eq(
  $$select id, status::text, erro from public.mensagens_agendadas where id in
      ('00000000-0000-0000-0000-0000000da9a1', '00000000-0000-0000-0000-0000000da9a2') order by id$$,
  $$values ('00000000-0000-0000-0000-0000000da9a1'::uuid, 'cancelada', 'conversa_arquivada'),
           ('00000000-0000-0000-0000-0000000da9a2'::uuid, 'enviada', null)$$,
  'só a agendada pendente é cancelada, com o motivo');
select results_eq(
  format($$select tipo::text from public.conversa_eventos where conversa_id = %L order by criado_em desc limit 2$$, :'conv1'),
  $$values ('arquivada'), ('atendimento_finalizado')$$,
  'arquivar grava atendimento_finalizado e arquivada');
select throws_ok(format($$select * from public.arquivar_conversa(%L, %L, %L)$$, :'conta', :'conv1', :'a2'),
  '55000', 'situacao_invalida', 'arquivar arquivada: situacao_invalida');
select public.desarquivar_conversa(:'conta', :'conv1', :'a2');
select is((select situacao::text from public.conversas where id = :'conv1'), 'finalizada', 'desarquivar volta como finalizada');
select throws_ok(format($$select public.desarquivar_conversa(%L, %L, %L)$$, :'conta', :'conv1', :'a2'),
  '55000', 'situacao_invalida', 'desarquivar não arquivada: situacao_invalida');
-- arquivar finalizada não grava outro atendimento_finalizado
select * from public.arquivar_conversa(:'conta', :'conv1', :'a2');
select is((select count(*)::int from public.atendimentos where id = :'at_arq' and finalizado_por = :'a2'), 1,
  'arquivar finalizada mantém a finalização original');
select public.desarquivar_conversa(:'conta', :'conv1', :'a2');

-- ---------------------------------------------------------------------------
-- 13. Finalizar em massa
-- ---------------------------------------------------------------------------
select public.reabrir_atendimento(:'conta', :'conv1', :'a2');
select public.colocar_em_espera(:'conta', :'conv3', :'a2', null);
select is(public.finalizar_atendimentos_em_massa(:'conta', :'a1', array[:'conv1', :'conv2', :'conv3', :'convb']::uuid[]), 2,
  'em massa: finaliza só as abertas/em espera da conta');
select is(
  (select array_agg(situacao::text order by array_position(array[:'conv1', :'conv2', :'conv3', :'convb']::uuid[], id))
     from public.conversas where id in (:'conv1', :'conv2', :'conv3', :'convb')),
  array['finalizada', 'arquivada', 'finalizada', 'aberta'],
  'em massa: arquivada e outra conta intactas');
select throws_ok(
  format($$select public.finalizar_atendimentos_em_massa(%L, %L, (select array_agg(gen_random_uuid()) from generate_series(1, 1001)))$$,
    :'conta', :'a1'),
  '22023', 'limite_excedido', 'em massa: mais de 1000 ids recusado');

-- ---------------------------------------------------------------------------
-- 14. Esperas vencidas
-- ---------------------------------------------------------------------------
select public.reabrir_atendimento(:'conta', :'conv1', :'a2');
select public.colocar_em_espera(:'conta', :'conv1', :'a2', now() + interval '1 hour');
select public.reabrir_atendimento(:'conta', :'conv3', :'a2');
select public.colocar_em_espera(:'conta', :'conv3', :'a2', null);
update public.conversas set espera_ate = now() - interval '1 minute' where id = :'conv1';
select results_eq(
  'select conversa_id, conta_id, responsavel_id from public.encerrar_esperas_vencidas(100)',
  format($$values (%L::uuid, %L::uuid, %L::uuid)$$, :'conv1', :'conta', :'a2'),
  'esperas vencidas: devolve a conversa, a conta e o responsável');
select results_eq(
  format($$select id, situacao::text, espera_ate from public.conversas where id in (%L, %L) order by id = %L$$, :'conv1', :'conv3', :'conv3'),
  format($$values (%L::uuid, 'aberta', null::timestamptz), (%L::uuid, 'em_espera', null)$$, :'conv1', :'conv3'),
  'vencida volta a aberta; sem prazo continua em espera');
select is(
  (select dados ->> 'motivo' from public.conversa_eventos where conversa_id = :'conv1' and tipo = 'espera_encerrada'
    order by criado_em desc limit 1),
  'prazo', 'evento espera_encerrada com motivo prazo');
select is((select count(*)::int from public.encerrar_esperas_vencidas(100)), 0, 'segunda chamada não encerra de novo');

-- ---------------------------------------------------------------------------
-- 15. RLS e grants
-- ---------------------------------------------------------------------------
select count(*)::int as eventos_conv1 from public.conversa_eventos where conversa_id = :'conv1' \gset
-- conv1 é do a2: o a3 (sem acesso à conexão) não vê; o a2 vê. A conta B não vê nada da conta A.
set local role authenticated;
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'a2'), true);
select is((select count(*)::int from public.conversa_eventos where conversa_id = :'conv1'), :eventos_conv1,
  'quem vê a conversa vê os eventos');
select ok((select count(*) > 0 from public.atendimentos where conversa_id = :'conv1'), 'quem vê a conversa vê os atendimentos');
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'a3'), true);
select is((select count(*)::int from public.conversa_eventos where conversa_id = :'conv1'), 0,
  'membro que não vê a conversa não vê os eventos');
select is((select count(*)::int from public.atendimentos where conversa_id = :'conv1'), 0,
  'membro que não vê a conversa não vê os atendimentos');
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'b1'), true);
select is((select count(*)::int from public.conversa_eventos where conta_id = :'conta'), 0, 'outra conta não vê eventos');
select throws_ok('select * from public.atendimento_contadores', '42501', null, 'contadores fechados para o front');
select throws_ok(
  format($$insert into public.conversa_eventos (conta_id, conversa_id, lead_id, tipo) values (%L, %L, %L, 'arquivada')$$,
    :'conta_b', :'convb', :'leadb'),
  '42501', null, 'front não grava eventos');
select throws_ok(format($$select * from public.finalizar_atendimento(%L, %L, %L)$$, :'conta_b', :'convb', :'b1'),
  '42501', null, 'front não chama finalizar_atendimento');
reset role;

select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('finalizar_atendimento', 'desfazer_finalizacao', 'colocar_em_espera', 'retomar_atendimento',
        'reabrir_atendimento', 'arquivar_conversa', 'desarquivar_conversa', 'finalizar_atendimentos_em_massa',
        'encerrar_esperas_vencidas', 'automacao_finalizar_atendimento', 'abrir_atendimento', 'conversa_finalizar',
        'conversa_travar', 'conversa_registrar_evento', 'conversa_aguardando_desde', 'conversa_recalcular_com_falha',
        'conversa_recalcular_em_automacao', 'registrar_mensagem_enviada', 'atribuir_responsavel_conversa',
        'registrar_mensagem_recebida', 'registrar_chamada_perdida', 'periodo_resposta_fora_horario')
      and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))),
  null, 'authenticated e anon não executam as funções de atendimento');
select is(
  (select count(*)::int from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('registrar_mensagem_enviada', 'atribuir_responsavel_conversa')),
  2, 'sem overload de registrar_mensagem_enviada e atribuir_responsavel_conversa');

-- ---------------------------------------------------------------------------
-- 16. Exclusão: a conversa sai com atendimentos e eventos
-- ---------------------------------------------------------------------------
select lives_ok(format('delete from public.leads where id = %L', :'lead2'), 'apagar lead com conversa, atendimentos e eventos');
select is((select count(*)::int from public.atendimentos where conversa_id = :'conv2'), 0, 'atendimentos saem junto');

-- ---------------------------------------------------------------------------
-- 17. Atendente só com a conversa aberta ou em espera
-- ---------------------------------------------------------------------------
-- conv1: aberta (a2). conv3: em espera sem prazo (a2).
select public.atribuir_responsavel_conversa(:'conta', :'conv3', :'a1', false, :'a1');
select results_eq(format($$select situacao::text, responsavel_id from public.conversas where id = %L$$, :'conv3'),
  format($$values ('em_espera', %L::uuid)$$, :'a1'), 'em espera: atribuir troca o atendente normalmente');
select * from public.finalizar_atendimento(:'conta', :'conv3', :'a1');
select throws_ok(format($$select * from public.atribuir_responsavel_conversa(%L, %L, %L, false, %L)$$, :'conta', :'conv3', :'a2', :'a1'),
  '55000', 'situacao_invalida', 'finalizada: atribuir recusa com situacao_invalida');
select throws_ok(format($$select * from public.atribuir_responsavel_conversa(%L, %L, %L, true, %L)$$, :'conta', :'conv3', :'a2', :'a2'),
  '55000', 'situacao_invalida', 'finalizada: assumir recusa com situacao_invalida');

-- Nós de automação em conversa finalizada: pulado (conversa_nao_aberta), sem mexer no responsável nem no rodízio.
select public.parar_execucao(:'conta', :'exec3', 'abre espaço para a próxima execução do lead 1');
insert into public.automacao_execucoes (conta_id, automacao_id, versao_id, lead_id, conversa_id, status, no_atual, trava_token, trava_ate)
values (:'conta', '00000000-0000-0000-0000-0000000da0a1', :'versao', :'lead1', :'conv3', 'ativa', 'n1',
  '00000000-0000-0000-0000-00000000d0c4', now() + interval '2 minutes')
returning id as exec4 \gset
select results_eq(
  format($$select status::text, usuario_id, detalhe from public.automacao_definir_responsavel(%L, %L, %L, 'd2', %L, false, 'n1')$$,
    :'conta', :'exec4', '00000000-0000-0000-0000-00000000d0c4', :'a2'),
  $$values ('pulado', null::uuid, 'conversa_nao_aberta')$$,
  'definir responsável em finalizada: pulado conversa_nao_aberta');
select results_eq(
  format($$select status::text, usuario_id, detalhe from public.automacao_rodizio(%L, %L, %L, 'r1', array[%L]::uuid[], false, 'n1')$$,
    :'conta', :'exec4', '00000000-0000-0000-0000-00000000d0c4', :'a2'),
  $$values ('pulado', null::uuid, 'conversa_nao_aberta')$$,
  'rodízio em finalizada: pulado conversa_nao_aberta');
select ok(
  (select responsavel_id is null from public.conversas where id = :'conv3')
    and not exists (select 1 from public.automacao_rodizio_ponteiros where no_id = 'r1'),
  'pulado: responsável e ponteiro do rodízio intactos');

select * from public.arquivar_conversa(:'conta', :'conv3', :'a1');
select throws_ok(format($$select * from public.atribuir_responsavel_conversa(%L, %L, %L, false, %L)$$, :'conta', :'conv3', :'a2', :'a1'),
  '55000', 'situacao_invalida', 'arquivada: atribuir recusa com situacao_invalida');
select results_eq(
  format($$select status::text, detalhe from public.automacao_definir_responsavel(%L, %L, %L, 'd3', %L, false, 'n1')$$,
    :'conta', :'exec4', '00000000-0000-0000-0000-00000000d0c4', :'a2'),
  $$values ('pulado', 'conversa_nao_aberta')$$,
  'definir responsável em arquivada: pulado conversa_nao_aberta');

-- ---------------------------------------------------------------------------
-- 18. Chamada perdida: em espera soma e continua em espera; finalizada não soma nem reabre
-- ---------------------------------------------------------------------------
select public.colocar_em_espera(:'conta', :'conv1', :'a2', null);
update public.conversas set nao_lidas = 0 where id = :'conv1';
select count(*) from public.registrar_chamada_perdida(:'cx', '5511966660001', 'CALL2');
select results_eq(format($$select situacao::text, nao_lidas from public.conversas where id = %L$$, :'conv1'),
  $$values ('em_espera', 1)$$, 'em espera: chamada perdida soma não lidas e mantém a espera');
select * from public.finalizar_atendimento(:'conta', :'conv1', :'a2');
select atendimento_id as at_ch from public.conversas where id = :'conv1' \gset
select count(*) from public.registrar_chamada_perdida(:'cx', '5511966660001', 'CALL3');
select results_eq(format($$select situacao::text, nao_lidas, atendimento_id from public.conversas where id = %L$$, :'conv1'),
  format($$values ('finalizada', 0, %L::uuid)$$, :'at_ch'), 'finalizada: chamada perdida não soma não lidas nem reabre');
select ok(
  (select bool_and(dados ? 'responsavel_anterior') from public.conversa_eventos where tipo = 'atendimento_finalizado'),
  'todos os atendimento_finalizado gravam responsavel_anterior');

-- ---------------------------------------------------------------------------
-- 19. Ordem de travas: quem muda status de mensagem ou de execução pega antes a advisory do lead (e, depois dela,
--     a linha do lead e a conversa). Leads gravados direto, sem passar por função que trave.
-- ---------------------------------------------------------------------------
create function pg_temp.com_advisory(p_conta uuid, p_telefone text) returns boolean language sql as $f$
  select exists (
    select 1 from pg_locks l
     where l.locktype = 'advisory' and l.pid = pg_backend_pid() and l.objsubid = 1 and l.granted
       and ((l.classid::bigint << 32) | l.objid::bigint) = hashtextextended(p_conta::text || ':' || p_telefone, 0)
  );
$f$;
insert into public.leads (conta_id, telefone, nome) values
  (:'conta', '5511966660071', 'Trava 1'), (:'conta', '5511966660072', 'Trava 2'),
  (:'conta', '5511966660073', 'Trava 3'), (:'conta', '5511966660074', 'Trava 4');
insert into public.conversas (conta_id, lead_id, conexao_id)
select :'conta', l.id, :'cx' from public.leads l where l.conta_id = :'conta' and l.telefone like '551196666007_';
select c.id as cv71, c.lead_id as ld71 from public.conversas c join public.leads l on l.id = c.lead_id where l.telefone = '5511966660071' \gset
select c.id as cv72 from public.conversas c join public.leads l on l.id = c.lead_id where l.telefone = '5511966660072' \gset
select c.id as cv73, c.lead_id as ld73 from public.conversas c join public.leads l on l.id = c.lead_id where l.telefone = '5511966660073' \gset
select c.id as cv74, c.lead_id as ld74 from public.conversas c join public.leads l on l.id = c.lead_id where l.telefone = '5511966660074' \gset
insert into public.mensagens (conta_id, conversa_id, direcao, origem, tipo, texto, status)
values (:'conta', :'cv71', 'saida', 'crm', 'texto', 'vai falhar', 'pendente') returning id as m71 \gset
insert into public.mensagens (conta_id, conversa_id, direcao, origem, tipo, texto, status, externo_id)
values (:'conta', :'cv72', 'saida', 'automacao', 'texto', 'falha no webhook', 'enviada', 'EXT-T72');
insert into public.automacao_execucoes (conta_id, automacao_id, versao_id, lead_id, conversa_id, status, no_atual)
values (:'conta', '00000000-0000-0000-0000-0000000da0a1', :'versao', :'ld73', :'cv73', 'esperando', 'n1')
returning id as exec73 \gset
insert into public.automacao_execucoes (conta_id, automacao_id, versao_id, lead_id, conversa_id, status, no_atual, trava_token, trava_ate)
values (:'conta', '00000000-0000-0000-0000-0000000da0a1', :'versao', :'ld74', :'cv74', 'ativa', 'n1',
  '00000000-0000-0000-0000-00000000d0c5', now() + interval '2 minutes')
returning id as exec74 \gset

select ok(not pg_temp.com_advisory(:'conta', '5511966660071') and not pg_temp.com_advisory(:'conta', '5511966660072')
  and not pg_temp.com_advisory(:'conta', '5511966660073') and not pg_temp.com_advisory(:'conta', '5511966660074'),
  'controle: nenhuma advisory dos leads novos');
select public.falhar_envio(:'conta', :'m71', 'erro');
select ok(pg_temp.com_advisory(:'conta', '5511966660071') and (select com_falha from public.conversas where id = :'cv71'),
  'falhar_envio trava o lead antes da mensagem (e marca com_falha)');
select is(public.atualizar_status_mensagem(:'cx', 'EXT-T72', 'falhou'), 1, 'atualizar_status_mensagem marca a falha');
select ok(pg_temp.com_advisory(:'conta', '5511966660072') and (select com_falha from public.conversas where id = :'cv72'),
  'atualizar_status_mensagem trava o lead antes da mensagem (e marca com_falha)');
select ok(public.parar_execucao(:'conta', :'exec73', 'parada'), 'parar_execucao para a execução');
select ok(pg_temp.com_advisory(:'conta', '5511966660073') and not (select em_automacao from public.conversas where id = :'cv73'),
  'parar_execucao trava o lead antes da execução (e tira de em_automacao)');
select public.automacao_avancar(:'exec74', '00000000-0000-0000-0000-00000000d0c5', null, p_status => 'concluida');
select ok(pg_temp.com_advisory(:'conta', '5511966660074') and not (select em_automacao from public.conversas where id = :'cv74'),
  'automacao_avancar com status final trava o lead antes da execução');

-- excluir_automacao cancela as execuções ativas e a conversa sai de em_automacao.
select public.pausar_automacao(:'conta', '00000000-0000-0000-0000-0000000da0a1');
select public.excluir_automacao(:'conta', '00000000-0000-0000-0000-0000000da0a1');
select ok(
  not exists (select 1 from public.automacao_execucoes where automacao_id = '00000000-0000-0000-0000-0000000da0a1'
                and status in ('ativa', 'esperando'))
    and not exists (select 1 from public.conversas where conta_id = :'conta' and em_automacao),
  'excluir_automacao cancela as execuções e zera em_automacao');

-- ---------------------------------------------------------------------------
-- 20. Visibilidade de finalizada/arquivada (plano, item 9b): sem responsável, só o último responsável e quem vê
--     todas. Atendente A (v1) e B (v2) no mesmo número, sem ver_todas; S (v3) Supervisor (ver_todas).
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000000dc1', 'va.da@example.test'),
  ('00000000-0000-0000-0000-000000000dc2', 'vb.da@example.test'),
  ('00000000-0000-0000-0000-000000000dc3', 'vs.da@example.test');
\set v1 '00000000-0000-0000-0000-000000000dc1'
\set v2 '00000000-0000-0000-0000-000000000dc2'
\set v3 '00000000-0000-0000-0000-000000000dc3'
select id as cargo_supervisor from public.cargos where conta_id = :'conta' and nome = 'Supervisor' \gset
insert into public.membros (conta_id, usuario_id, cargo_id, nome, email) values
  (:'conta', :'v1', :'cargo_atendente', 'Vis A', 'va.da@example.test'),
  (:'conta', :'v2', :'cargo_atendente', 'Vis B', 'vb.da@example.test'),
  (:'conta', :'v3', :'cargo_supervisor', 'Vis S', 'vs.da@example.test');
insert into public.usuario_conexoes (conta_id, usuario_id, conexao_id) values
  (:'conta', :'v1', :'cx'), (:'conta', :'v2', :'cx'), (:'conta', :'v3', :'cx');

create function pg_temp.ve(p_usuario uuid, p_conversa uuid) returns jsonb
language plpgsql as $f$
declare v jsonb; v_lead uuid;
begin
  select c.lead_id into v_lead from public.conversas c where c.id = p_conversa;
  perform set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', p_usuario), true);
  set local role authenticated;
  select jsonb_build_object(
    'conversa', (select count(*) from public.conversas where id = p_conversa),
    'mensagens', (select count(*) > 0 from public.mensagens where conversa_id = p_conversa),
    'eventos', (select count(*) > 0 from public.conversa_eventos where conversa_id = p_conversa),
    'atendimentos', (select count(*) > 0 from public.atendimentos where conversa_id = p_conversa),
    'notas', (select count(*) > 0 from public.notas_internas where conversa_id = p_conversa),
    'pode_ver_conversa', public.pode_ver_conversa(p_conversa),
    'pode_ver_lead', public.pode_ver_lead(v_lead)
  ) into v;
  reset role;
  return v;
end;
$f$;

select conversa_id as cv80, lead_id as ld80 from public.registrar_mensagem_recebida(
  :'cx', '5511966660080', 'Lead V80', 'DV80', false, 'texto', 'oi') \gset
select ok((pg_temp.ve(:'v2', :'cv80') ->> 'conversa')::int = 1, '9b: aberta sem responsável é fila para B');
select public.atribuir_responsavel_conversa(:'conta', :'cv80', :'v1', false, :'v1');
select public.registrar_nota_interna(:'conta', :'cv80', :'v1', 'nota da conversa');
select ok((pg_temp.ve(:'v2', :'cv80') ->> 'conversa')::int = 0, '9b: aberta com A: B não vê (regra de sempre)');
select * from public.finalizar_atendimento(:'conta', :'cv80', :'v1');
select is((select ultimo_responsavel_id from public.conversas where id = :'cv80'), :'v1'::uuid,
  '9b: finalizar grava o último responsável');
select is(pg_temp.ve(:'v2', :'cv80'),
  '{"conversa":0,"mensagens":false,"eventos":false,"atendimentos":false,"notas":false,"pode_ver_conversa":false,"pode_ver_lead":false}'::jsonb,
  '9b: finalizada por A: B não vê conversa, mensagens, eventos, atendimentos, notas nem o lead');
select is(pg_temp.ve(:'v1', :'cv80'),
  '{"conversa":1,"mensagens":true,"eventos":true,"atendimentos":true,"notas":true,"pode_ver_conversa":true,"pode_ver_lead":true}'::jsonb,
  '9b: finalizada por A: A vê tudo');
select is(pg_temp.ve(:'v3', :'cv80'),
  '{"conversa":1,"mensagens":true,"eventos":true,"atendimentos":true,"notas":true,"pode_ver_conversa":true,"pode_ver_lead":true}'::jsonb,
  '9b: quem tem conversas.ver_todas vê');
select is(pg_temp.ve(:'a1', :'cv80'),
  '{"conversa":1,"mensagens":true,"eventos":true,"atendimentos":true,"notas":true,"pode_ver_conversa":true,"pode_ver_lead":true}'::jsonb,
  '9b: admin vê');
set local role authenticated;
select set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', :'v2'), true);
select is((select count(*)::int from public.leads where id = :'ld80'), 0, '9b: B não vê o lead pela policy');
reset role;
select ok(
  not public.membro_ve_conversa(:'v2', :'cv80') and public.membro_ve_conversa(:'v1', :'cv80')
    and public.membro_ve_conversa(:'v3', :'cv80') and public.membro_ve_conversa(:'a1', :'cv80'),
  '9b: membro_ve_conversa segue a mesma regra (menção em nota)');

-- Lead volta com o atendente principal: aberta com A (regra normal).
select public.registrar_mensagem_recebida(:'cx', '5511966660080', 'Lead V80', 'DV80b', false, 'texto', 'voltei');
select results_eq(
  format($$select situacao::text, responsavel_id from public.conversas where id = %L$$, :'cv80'),
  format($$values ('aberta', %L::uuid)$$, :'v1'),
  '9b: lead volta com principal: aberta com A');
select ok((pg_temp.ve(:'v2', :'cv80') ->> 'conversa')::int = 0 and (pg_temp.ve(:'v1', :'cv80') ->> 'conversa')::int = 1,
  '9b: aberta com A: A vê, B não');

-- Sem principal: lead volta e a conversa cai na fila (B vê de novo). Quem finaliza da fila vira o último responsável
-- (continua vendo e pode desfazer); A deixa de ver.
select * from public.finalizar_atendimento(:'conta', :'cv80', :'v1');
update public.leads set responsavel_id = null where id = :'ld80';
select public.registrar_mensagem_recebida(:'cx', '5511966660080', 'Lead V80', 'DV80c', false, 'texto', 'de novo');
select results_eq(
  format($$select situacao::text, responsavel_id from public.conversas where id = %L$$, :'cv80'),
  $$values ('aberta', null::uuid)$$,
  '9b: lead volta sem principal: aberta sem responsável');
select ok((pg_temp.ve(:'v2', :'cv80') ->> 'conversa')::int = 1, '9b: de volta à fila, B vê');
select * from public.finalizar_atendimento(:'conta', :'cv80', :'v2');
select is((select ultimo_responsavel_id from public.conversas where id = :'cv80'), :'v2'::uuid,
  '9b: finalizar sem responsável grava quem finalizou como último responsável');
select ok((pg_temp.ve(:'v2', :'cv80') ->> 'conversa')::int = 1 and (pg_temp.ve(:'v1', :'cv80') ->> 'conversa')::int = 0,
  '9b: finalizada da fila: B (quem finalizou) vê, A não');

-- Outra pessoa arquiva conversa aberta com A: o último responsável continua A (não quem arquivou).
select conversa_id as cv89 from public.registrar_mensagem_recebida(
  :'cx', '5511966660089', 'Lead V89', 'DV89', false, 'texto', 'oi') \gset
select public.atribuir_responsavel_conversa(:'conta', :'cv89', :'v1', false, :'v1');
select * from public.arquivar_conversa(:'conta', :'cv89', :'v2');
select is((select ultimo_responsavel_id from public.conversas where id = :'cv89'), :'v1'::uuid,
  '9b: arquivada por outro: último responsável continua quem atendia');

-- Arquivar.
select conversa_id as cv81 from public.registrar_mensagem_recebida(
  :'cx', '5511966660081', 'Lead V81', 'DV81', false, 'texto', 'oi') \gset
select public.atribuir_responsavel_conversa(:'conta', :'cv81', :'v1', false, :'v1');
select * from public.arquivar_conversa(:'conta', :'cv81', :'v1');
select is((select ultimo_responsavel_id from public.conversas where id = :'cv81'), :'v1'::uuid,
  '9b: arquivar grava o último responsável');
select is(pg_temp.ve(:'v2', :'cv81'),
  '{"conversa":0,"mensagens":false,"eventos":false,"atendimentos":false,"notas":false,"pode_ver_conversa":false,"pode_ver_lead":false}'::jsonb,
  '9b: arquivada por A: B não vê');
select ok((pg_temp.ve(:'v1', :'cv81') ->> 'pode_ver_conversa')::boolean
    and (pg_temp.ve(:'v3', :'cv81') ->> 'pode_ver_conversa')::boolean
    and (pg_temp.ve(:'a1', :'cv81') ->> 'pode_ver_conversa')::boolean,
  '9b: arquivada: A, quem vê todas e admin veem');
select public.desarquivar_conversa(:'conta', :'cv81', :'v1');
select ok((pg_temp.ve(:'v2', :'cv81') ->> 'conversa')::int = 0 and (pg_temp.ve(:'v1', :'cv81') ->> 'conversa')::int = 1,
  '9b: desarquivada (finalizada): continua só para A');

-- Finalizar em massa.
select conversa_id as cv82 from public.registrar_mensagem_recebida(
  :'cx', '5511966660082', 'Lead V82', 'DV82', false, 'texto', 'oi') \gset
select public.atribuir_responsavel_conversa(:'conta', :'cv82', :'v1', false, :'v1');
select is(public.finalizar_atendimentos_em_massa(:'conta', :'v3', array[:'cv82'::uuid]), 1, '9b: em massa finaliza');
select is((select ultimo_responsavel_id from public.conversas where id = :'cv82'), :'v1'::uuid,
  '9b: finalizar em massa grava o último responsável');
select ok((pg_temp.ve(:'v2', :'cv82') ->> 'conversa')::int = 0 and (pg_temp.ve(:'v1', :'cv82') ->> 'conversa')::int = 1,
  '9b: finalizada em massa: A vê, B não');

-- Membro removido: a FK zera o último responsável.
delete from public.membros where conta_id = :'conta' and usuario_id = :'v1';
select is((select ultimo_responsavel_id from public.conversas where id = :'cv82'), null::uuid,
  '9b: membro removido: ultimo_responsavel_id vira nulo');

select * from finish();
rollback;
