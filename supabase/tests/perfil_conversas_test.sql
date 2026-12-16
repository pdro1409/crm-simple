begin;
create extension if not exists pgtap with schema extensions;
select plan(100);

-- Conta A: admin, atendente 1 (acesso à conexão), atendente 2 (sem acesso). Conta B: admin.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000009a1', 'admin.pa@example.test'),
  ('00000000-0000-0000-0000-0000000009a2', 'at1.pa@example.test'),
  ('00000000-0000-0000-0000-0000000009a3', 'at2.pa@example.test'),
  ('00000000-0000-0000-0000-0000000009b1', 'admin.pb@example.test');

select public.criar_conta('00000000-0000-0000-0000-0000000009a1', 'admin.pa@example.test', 'Conta PA', 'Admin PA') as conta_a \gset
select public.criar_conta('00000000-0000-0000-0000-0000000009b1', 'admin.pb@example.test', 'Conta PB', 'Admin PB') as conta_b \gset
select id as cargo_atendente from public.cargos where conta_id = :'conta_a' and nome = 'Atendente' \gset
insert into public.membros (conta_id, usuario_id, cargo_id, nome, email) values
  (:'conta_a', '00000000-0000-0000-0000-0000000009a2', :'cargo_atendente', 'At 1', 'at1.pa@example.test'),
  (:'conta_a', '00000000-0000-0000-0000-0000000009a3', :'cargo_atendente', 'At 2', 'at2.pa@example.test');

select id as funil_a from public.funis where conta_id = :'conta_a' \gset
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  ('00000000-0000-0000-0000-00000000c9a1', :'conta_a', 'Vendas', 'https://evo-pa.example.test', 'vendas-pa', :'funil_a');
insert into public.usuario_conexoes (conta_id, usuario_id, conexao_id)
  values (:'conta_a', '00000000-0000-0000-0000-0000000009a2', '00000000-0000-0000-0000-00000000c9a1');

select conversa_id as conv1, lead_id as lead1 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c9a1', '5511977770001', 'Lead 1', 'PA1', false, 'texto', 'oi') \gset
select conversa_id as conv2, lead_id as lead2 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c9a1', '5511977770002', 'Lead 2', 'PA2', false, 'texto', 'oi') \gset
-- conv2 atribuída ao admin: o atendente 1 deixa de ver o lead 2
update public.conversas set responsavel_id = '00000000-0000-0000-0000-0000000009a1' where id = :'conv2';

-- ---------------------------------------------------------------------------
-- Colunas e bucket
-- ---------------------------------------------------------------------------
select has_column('public', 'membros', 'foto_path', 'membros.foto_path existe');
select has_column('public', 'conversa_previas', 'tipo', 'conversa_previas.tipo existe');
select is(
  (select (public, file_size_limit, allowed_mime_types) from storage.buckets where id = 'avatares'),
  (false, 524288::bigint, array['image/webp']),
  'bucket avatares: privado, 512 KB, só webp'
);

select lives_ok(
  format($$update public.membros set foto_path = %L where usuario_id = '00000000-0000-0000-0000-0000000009a2'$$,
    :'conta_a' || '/avatares/00000000-0000-0000-0000-0000000009a2-0123456789ab.webp'),
  'foto_path no formato da própria conta é aceita'
);
select throws_ok(
  format($$update public.membros set foto_path = %L where usuario_id = '00000000-0000-0000-0000-0000000009a3'$$,
    :'conta_b' || '/avatares/00000000-0000-0000-0000-0000000009a3-0123456789ab.webp'),
  '23514', null, 'foto_path com a pasta de outra conta é recusada'
);
select throws_ok(
  format($$update public.membros set foto_path = %L where usuario_id = '00000000-0000-0000-0000-0000000009a3'$$,
    :'conta_a' || '/avatares/00000000-0000-0000-0000-0000000009a2-0123456789ab.webp'),
  '23514', null, 'foto_path com o id de outro membro é recusada'
);
select throws_ok(
  format($$update public.membros set foto_path = %L where usuario_id = '00000000-0000-0000-0000-0000000009a3'$$,
    :'conta_a' || '/avatares/../x.webp'),
  '23514', null, 'foto_path fora do padrão é recusada'
);

-- ---------------------------------------------------------------------------
-- Tipo da última mensagem
-- ---------------------------------------------------------------------------
select is((select tipo::text from public.conversa_previas where conversa_id = :'conv1'), 'texto', 'prévia de texto: tipo texto');
-- Na mesma transação now() não anda: as mensagens anteriores vão para trás antes de cada nova.
update public.mensagens set criado_em = criado_em - interval '1 minute' where conversa_id = :'conv1';
select public.registrar_mensagem_recebida('00000000-0000-0000-0000-00000000c9a1', '5511977770001', null, 'PA3', false,
  'imagem', 'foto do produto') \gset
select is((select tipo::text from public.conversa_previas where conversa_id = :'conv1'), 'imagem', 'imagem nova: tipo imagem');
update public.mensagens set criado_em = criado_em - interval '1 minute' where conversa_id = :'conv1';
-- Quem responde (atendente 1) vira o responsável: a conversa continua visível para ele.
select ok(
  public.registrar_mensagem_enviada(:'conta_a', :'conv1', '00000000-0000-0000-0000-0000000009a2', 'texto', 'resposta') is not null,
  'envio registrado'
);
select is((select tipo::text from public.conversa_previas where conversa_id = :'conv1'), 'texto', 'envio de texto: tipo volta a texto');
update public.mensagens set criado_em = criado_em - interval '1 minute' where conversa_id = :'conv1';
select public.registrar_mensagem_recebida('00000000-0000-0000-0000-00000000c9a1', '5511977770001', null, 'PA4', false,
  'audio', null) \gset
select is((select tipo::text from public.conversa_previas where conversa_id = :'conv1'), 'audio', 'áudio novo: tipo audio');

-- ---------------------------------------------------------------------------
-- Funções: search_path vazio, só service role
-- ---------------------------------------------------------------------------
select is(
  (select proconfig from pg_proc where proname = 'cancelar_troca_email'),
  array['search_path=""'],
  'cancelar_troca_email com search_path vazio'
);
select ok(
  (select prosecdef from pg_proc where proname = 'cancelar_troca_email'),
  'cancelar_troca_email é security definer'
);
select ok(not has_function_privilege('authenticated', 'public.cancelar_troca_email(uuid)', 'execute'),
  'authenticated não executa cancelar_troca_email');
select ok(not has_function_privilege('anon', 'public.cancelar_troca_email(uuid)', 'execute'),
  'anon não executa cancelar_troca_email');
select ok(has_function_privilege('service_role', 'public.cancelar_troca_email(uuid)', 'execute'),
  'service_role executa cancelar_troca_email');
select ok(not has_function_privilege('authenticated', 'public.sincronizar_email_membro()', 'execute'),
  'authenticated não executa sincronizar_email_membro');

-- Troca pendente: cancelar limpa os campos; sem troca, devolve false
update auth.users
   set email_change = 'novo.pa@example.test', email_change_token_new = 'token-de-teste', email_change_sent_at = now()
 where id = '00000000-0000-0000-0000-0000000009a2';
select ok(public.cancelar_troca_email('00000000-0000-0000-0000-0000000009a2'), 'cancelar com troca pendente devolve true');
select is(
  (select (email_change, email_change_token_new, email_change_sent_at is null)
     from auth.users where id = '00000000-0000-0000-0000-0000000009a2'),
  (''::varchar, ''::varchar, true),
  'troca pendente limpa (campos vazios, sem data de envio)'
);
select ok(not public.cancelar_troca_email('00000000-0000-0000-0000-0000000009a2'), 'sem troca pendente devolve false');

-- E-mail confirmado no Auth: membros.email acompanha
update auth.users set email = 'Novo.At1@example.test' where id = '00000000-0000-0000-0000-0000000009a2';
select is((select email from public.membros where usuario_id = '00000000-0000-0000-0000-0000000009a2'),
  'novo.at1@example.test', 'membros.email segue o e-mail do Auth (minúsculo)');

-- ---------------------------------------------------------------------------
-- Storage: avatares por conta, fotos de lead pela visibilidade do lead
-- ---------------------------------------------------------------------------
insert into storage.objects (bucket_id, name) values
  ('avatares', :'conta_a' || '/avatares/00000000-0000-0000-0000-0000000009a2-0123456789ab.webp'),
  ('avatares', :'conta_a' || '/avatares/00000000-0000-0000-0000-0000000009a1-0123456789ab.webp'),
  ('avatares', :'conta_a' || '/outra/x.webp'),
  ('avatares', :'conta_a' || '/avatares/sub/x.webp'),
  ('avatares', :'conta_b' || '/avatares/00000000-0000-0000-0000-0000000009b1-0123456789ab.webp'),
  ('fotos-leads', :'conta_a' || '/leads/' || :'lead1' || '.webp'),
  ('fotos-leads', :'conta_a' || '/leads/' || :'lead2' || '.webp'),
  ('fotos-leads', :'conta_a' || '/' || :'lead2' || '.jpg'),
  ('fotos-leads', :'conta_a' || '/leads/' || :'lead1' || '.jpg'),
  ('fotos-leads', :'conta_a' || '/outra/' || :'lead1' || '.webp');

set local role authenticated;

-- Admin A
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000009a1","role":"authenticated"}', true);
select is((select count(*)::int from storage.objects where bucket_id = 'avatares'), 2, 'admin A vê os avatares da conta A');
select is((select count(*)::int from storage.objects where bucket_id = 'fotos-leads'), 3,
  'admin A vê as fotos novas dos dois leads e a antiga (.jpg), não as fora do padrão');

-- Atendente 2 (sem conexão, sem conversa): vê os avatares da conta, nenhuma foto de lead
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000009a3","role":"authenticated"}', true);
select is((select count(*)::int from storage.objects where bucket_id = 'avatares'), 2,
  'qualquer membro da conta vê os avatares dela');
select is((select count(*)::int from storage.objects where bucket_id = 'fotos-leads'), 0, 'sem lead visível, sem foto de lead');

-- Atendente 1: só a foto do lead visível
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000009a2","role":"authenticated"}', true);
select is(
  (select array_agg(name) from storage.objects where bucket_id = 'fotos-leads'),
  array[:'conta_a' || '/leads/' || :'lead1' || '.webp'],
  'atendente 1 vê só a foto do lead 1'
);
select throws_ok(
  $$update public.membros set foto_path = null where usuario_id = '00000000-0000-0000-0000-0000000009a2'$$,
  '42501', null, 'o front não grava foto_path'
);
select throws_ok(
  format($$insert into storage.objects (bucket_id, name) values ('avatares', %L)$$,
    :'conta_a' || '/avatares/00000000-0000-0000-0000-0000000009a2-ffffffffffff.webp'),
  '42501', null, 'o front não sobe avatar'
);
select throws_ok(
  $$select public.cancelar_troca_email('00000000-0000-0000-0000-0000000009a2')$$,
  '42501', null, 'o front não cancela troca de e-mail pela função'
);

-- Admin B: isolamento entre contas
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000009b1","role":"authenticated"}', true);
select is(
  (select array_agg(name) from storage.objects where bucket_id = 'avatares'),
  array[:'conta_b' || '/avatares/00000000-0000-0000-0000-0000000009b1-0123456789ab.webp'],
  'conta B vê só o próprio avatar'
);
select is((select count(*)::int from storage.objects where bucket_id = 'fotos-leads'), 0, 'conta B não vê foto de lead da A');
select is((select count(*)::int from public.membros where foto_path is not null), 0, 'conta B não lê membros da A');

-- ===========================================================================
-- Responsável automático, atendente principal do lead, direção da prévia e notas internas
-- (20261209214704_responsavel_notas_filtros.sql)
-- ===========================================================================
reset role;
select set_config('request.jwt.claims', '', true);
\set cx '00000000-0000-0000-0000-00000000c9a1'
\set adm '00000000-0000-0000-0000-0000000009a1'
\set at1 '00000000-0000-0000-0000-0000000009a2'
\set at2 '00000000-0000-0000-0000-0000000009a3'

select has_column('public', 'leads', 'responsavel_id', 'leads.responsavel_id existe');
select has_column('public', 'conversa_previas', 'aguardando_resposta', 'conversa_previas.aguardando_resposta existe');
select fk_ok('public', 'leads', array['conta_id', 'responsavel_id'], 'public', 'membros', array['conta_id', 'usuario_id'],
  'leads.responsavel_id aponta para o membro da mesma conta');

-- Lead 3: chega sem responsável.
select conversa_id as conv3, lead_id as lead3 from public.registrar_mensagem_recebida(
  :'cx', '5511977770003', 'Lead 3', 'PA5', false, 'texto', 'oi') \gset
select is((select aguardando_resposta from public.conversa_previas where conversa_id = :'conv3'), true,
  'mensagem do lead: aguardando resposta');

-- Automação não define responsável.
update public.mensagens set criado_em = criado_em - interval '1 minute' where conversa_id = :'conv3';
select ok(
  public.registrar_mensagem_enviada(:'conta_a', :'conv3', null, 'texto', 'msg da automação', p_origem => 'automacao') is not null,
  'envio de automação registrado'
);
select is((select responsavel_id from public.conversas where id = :'conv3'), null, 'automação não define o responsável da conversa');
select is((select responsavel_id from public.leads where id = :'lead3'), null, 'automação não define o atendente principal');
select is((select aguardando_resposta from public.conversa_previas where conversa_id = :'conv3'), true,
  'automação não é resposta de pessoa: continua aguardando resposta');

-- Eco do celular (fromMe) não define responsável.
update public.mensagens set criado_em = criado_em - interval '1 minute' where conversa_id = :'conv3';
select public.registrar_mensagem_recebida(:'cx', '5511977770003', null, 'PA6', true, 'texto', 'respondi pelo celular') \gset
select is((select responsavel_id from public.conversas where id = :'conv3'), null, 'mensagem do celular não define responsável');
select is((select responsavel_id from public.leads where id = :'lead3'), null, 'nem o atendente principal');
select is((select aguardando_resposta from public.conversa_previas where conversa_id = :'conv3'), false,
  'eco do celular é resposta de pessoa: respondida');

-- Resposta fora do horário não define responsável.
select public.salvar_horario_comercial(:'conta_a', '[{"diaSemana":1,"inicio":"08:00","fim":"18:00"}]'::jsonb) as horario \gset
insert into public.respostas_fora_horario (conta_id, ativo, mensagem) values (:'conta_a', true, 'Voltamos amanhã.');
select conversa_id as conv4, lead_id as lead4, mensagem_id as m4 from public.registrar_mensagem_recebida(
  :'cx', '5511977770004', 'Lead 4', 'PA7', false, 'texto', 'oi', p_criado_em => '2027-01-04 22:00:00-03') \gset
select isnt(
  public.registrar_resposta_fora_horario(:'conta_a', :'conv4', :'m4', '2027-01-04 18:00:00-03', 'Voltamos amanhã.',
    '2027-01-04 22:00:00-03'),
  null, 'resposta fora do horário registrada'
);
select is((select responsavel_id from public.conversas where id = :'conv4'), null, 'fora do horário não define responsável');
select is((select responsavel_id from public.leads where id = :'lead4'), null, 'fora do horário não define atendente principal');
select is((select aguardando_resposta from public.conversa_previas where conversa_id = :'conv4'), true,
  'lead escreve e sai a resposta fora do horário: continua aguardando resposta');

-- O lead escreve depois da resposta: volta a aguardar.
update public.mensagens set criado_em = criado_em - interval '1 minute' where conversa_id = :'conv3';
select public.registrar_mensagem_recebida(:'cx', '5511977770003', null, 'PA6B', false, 'texto', 'e aí?') \gset
select is((select aguardando_resposta from public.conversa_previas where conversa_id = :'conv3'), true,
  'lead escreve depois da resposta de pessoa: volta a aguardar resposta');

-- CRM: quem envia vira responsável da conversa e do lead, só quando vazio.
update public.mensagens set criado_em = criado_em - interval '1 minute' where conversa_id = :'conv3';
select public.registrar_mensagem_enviada(:'conta_a', :'conv3', :'at1', 'texto', 'olá, sou o At 1') \gset
select is((select responsavel_id from public.conversas where id = :'conv3'), :'at1'::uuid,
  'envio pelo CRM numa conversa sem responsável: quem enviou vira responsável');
select is((select responsavel_id from public.leads where id = :'lead3'), :'at1'::uuid,
  'e também atendente principal do lead sem principal');
select is((select aguardando_resposta from public.conversa_previas where conversa_id = :'conv3'), false,
  'envio pelo CRM é resposta de pessoa: respondida');
update public.mensagens set criado_em = criado_em - interval '1 minute' where conversa_id = :'conv3';
select public.registrar_mensagem_enviada(:'conta_a', :'conv3', :'adm', 'texto', 'admin entrou') \gset
select is((select responsavel_id from public.conversas where id = :'conv3'), :'at1'::uuid,
  'conversa com responsável: outro envio pelo CRM não troca');
select is((select responsavel_id from public.leads where id = :'lead3'), :'at1'::uuid, 'nem o atendente principal');

-- Assumir/transferir pela função (trava advisory → lead → conversa).
select is(
  (select count(*)::int from public.atribuir_responsavel_conversa(:'conta_a', :'conv3', :'adm', true)),
  0, 'assumir conversa que já tem responsável não grava nada'
);
select throws_ok(
  format($$select * from public.atribuir_responsavel_conversa(%L, %L, %L)$$, :'conta_b', :'conv3', '00000000-0000-0000-0000-0000000009b1'),
  'P0002', 'conversa_inexistente', 'atribuir: conversa de outra conta é recusada'
);

-- Transferência e distribuição: preenchem o principal só se vazio.
select public.atribuir_responsavel_conversa(:'conta_a', :'conv3', :'adm') \gset
select is((select responsavel_id from public.leads where id = :'lead3'), :'at1'::uuid,
  'transferência não troca o atendente principal já definido');
select public.atribuir_responsavel_conversa(:'conta_a', :'conv4', :'adm') \gset
select is((select responsavel_id from public.leads where id = :'lead4'), :'adm'::uuid,
  'primeira atribuição (transferência/distribuição) define o atendente principal');
update public.leads set responsavel_id = :'at1' where id = :'lead4';
select is((select responsavel_id from public.leads where id = :'lead4'), :'at1'::uuid, 'a ficha (API) troca o principal');

-- Ex-membro: o atendente principal vira null.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000009a4', 'at3.pa@example.test');
insert into public.membros (conta_id, usuario_id, cargo_id, nome, email)
  values (:'conta_a', '00000000-0000-0000-0000-0000000009a4', :'cargo_atendente', 'At 3', 'at3.pa@example.test');
update public.leads set responsavel_id = '00000000-0000-0000-0000-0000000009a4' where id = :'lead4';
delete from public.membros where usuario_id = '00000000-0000-0000-0000-0000000009a4';
select is((select responsavel_id from public.leads where id = :'lead4'), null, 'membro removido: atendente principal fica vazio');
select throws_ok(
  format($$update public.leads set responsavel_id = %L where id = %L$$, '00000000-0000-0000-0000-0000000009b1', :'lead4'),
  '23503', null, 'atendente principal de outra conta é recusado pela FK'
);

-- Backfill: lead sem principal recebe o responsável da conversa mais recente que tem responsável.
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  ('00000000-0000-0000-0000-00000000c9a2', :'conta_a', 'Suporte', 'https://evo-pa2.example.test', 'suporte-pa', :'funil_a');
select conversa_id as conv5b from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c9a2', '5511977770003', null, 'PA8', false, 'texto', 'oi pelo suporte') \gset
update public.conversas set responsavel_id = :'at1', ultima_mensagem_em = now() - interval '2 days' where id = :'conv3';
update public.conversas set responsavel_id = :'adm', ultima_mensagem_em = now() - interval '1 day' where id = :'conv5b';
update public.leads set responsavel_id = null where id in (:'lead3', :'lead4');
select is(public.preencher_responsavel_dos_leads(), 2, 'backfill preenche só os dois leads sem principal');
select is((select responsavel_id from public.leads where id = :'lead3'), :'adm'::uuid,
  'backfill: responsável da conversa mais recente com responsável');
select is((select responsavel_id from public.leads where id = :'lead4'), :'adm'::uuid,
  'backfill: lead com uma conversa atribuída recebe o responsável dela');
update public.leads set responsavel_id = :'at1' where id = :'lead3';
select public.preencher_responsavel_dos_leads() \gset
select is((select responsavel_id from public.leads where id = :'lead3'), :'at1'::uuid, 'backfill não sobrescreve principal já definido');

-- ---------------------------------------------------------------------------
-- Nota interna
-- ---------------------------------------------------------------------------
-- conv3 volta para o At 1 (ele vê); o At 2 não tem o número.
update public.conversas set responsavel_id = :'at1', nao_lidas = 2 where id = :'conv3';
select (c.nao_lidas, c.ultima_mensagem_em, c.responsavel_id, p.previa, p.tipo, p.aguardando_resposta, l.etapa_id, l.ultima_mensagem_em)::text as antes
  from public.conversas c join public.conversa_previas p on p.conversa_id = c.id join public.leads l on l.id = c.lead_id
 where c.id = :'conv3' \gset
select count(*)::int as msgs_antes from public.mensagens where conversa_id = :'conv3' \gset
select count(*)::int as eventos_antes from public.automacao_eventos where lead_id = :'lead3' \gset

-- Funil: vê a conversa (funil.ver + o número), mas não tem mensagens.ver: não lê nem é mencionado.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000009a5', 'funil.pa@example.test');
select public.salvar_cargo(:'conta_a', null, 'Só funil', array['funil.ver']) as cargo_funil \gset
insert into public.membros (conta_id, usuario_id, cargo_id, nome, email)
  values (:'conta_a', '00000000-0000-0000-0000-0000000009a5', :'cargo_funil', 'Funil', 'funil.pa@example.test');
insert into public.usuario_conexoes (conta_id, usuario_id, conexao_id)
  values (:'conta_a', '00000000-0000-0000-0000-0000000009a5', :'cx');
\set fun '00000000-0000-0000-0000-0000000009a5'
update public.conversas set responsavel_id = null where id = :'conv4';

select nota_id as nota1, mencionados as mencionados1, ignoradas as ignoradas1
  from public.registrar_nota_interna(:'conta_a', :'conv3', :'adm', '@At 1 confere o pedido, @At 2 também',
    array[:'at1', :'at2', :'adm', :'fun', '00000000-0000-0000-0000-0000000009b1']::uuid[]) \gset
select is(:'mencionados1'::uuid[], array[:'at1', :'adm']::uuid[], 'menção de quem vê a conversa fica na nota');
select is(:'ignoradas1'::uuid[], array[:'at2', :'fun', '00000000-0000-0000-0000-0000000009b1']::uuid[],
  'menção de quem não vê a conversa, sem mensagens.ver ou de outra conta é ignorada e devolvida');
select is((select mencoes from public.notas_internas where id = :'nota1'), array[:'at1', :'adm']::uuid[], 'nota guarda só os válidos');
select is(
  (select array_agg(usuario_id order by usuario_id) from public.nota_mencoes where nota_id = :'nota1'),
  array[:'at1']::uuid[],
  'alerta só para os mencionados válidos, sem o próprio autor'
);
select is(
  (select (c.nao_lidas, c.ultima_mensagem_em, c.responsavel_id, p.previa, p.tipo, p.aguardando_resposta, l.etapa_id, l.ultima_mensagem_em)::text
     from public.conversas c join public.conversa_previas p on p.conversa_id = c.id join public.leads l on l.id = c.lead_id
    where c.id = :'conv3'),
  :'antes',
  'nota não mexe em nao_lidas, última mensagem, responsável, prévia nem funil'
);
select is((select count(*)::int from public.mensagens where conversa_id = :'conv3'), :msgs_antes, 'nota não vira mensagem');
select is((select count(*)::int from public.automacao_eventos where lead_id = :'lead3'), :eventos_antes,
  'nota não gera evento de automação');
select throws_ok(
  format($$select * from public.registrar_nota_interna(%L, %L, %L, '   ')$$, :'conta_a', :'conv3', :'adm'),
  '22023', 'texto_invalido', 'nota vazia é recusada'
);
select throws_ok(
  format($$select * from public.registrar_nota_interna(%L, %L, %L, %L)$$, :'conta_a', :'conv3', :'adm', repeat('x', 4001)),
  '22023', 'texto_invalido', 'nota acima de 4000 caracteres é recusada'
);
select throws_ok(
  format($$select * from public.registrar_nota_interna(%L, %L, %L, 'x')$$, :'conta_b', :'conv3', '00000000-0000-0000-0000-0000000009b1'),
  'P0002', 'conversa_inexistente', 'conversa de outra conta é recusada'
);
-- Nota na conv2 (do admin): o At 1 não a vê.
select nota_id as nota2 from public.registrar_nota_interna(:'conta_a', :'conv2', :'adm', 'só do admin') \gset
select ok(public.membro_ve_conversa(:'at1', :'conv3'), 'membro_ve_conversa: responsável vê');
select ok(not public.membro_ve_conversa(:'at1', :'conv2'), 'membro_ve_conversa: conversa de outro, sem ver_todas, não vê');
select ok(not public.membro_ve_conversa('00000000-0000-0000-0000-0000000009b1', :'conv3'), 'membro_ve_conversa: outra conta não vê');
select ok(not public.membro_ve_conversa(:'fun', :'conv4'), 'membro_ve_conversa: sem mensagens.ver não vê, mesmo com o número');
select is(
  (select array_agg(u order by u) from public.mencionaveis_da_conversa(:'conta_a', :'conv3') as u),
  array[:'adm', :'at1']::uuid[],
  'mencionáveis: só quem vê a conversa'
);
select ok(not has_function_privilege('authenticated', 'public.registrar_nota_interna(uuid, uuid, uuid, text, uuid[])', 'execute'),
  'authenticated não executa registrar_nota_interna');
select ok(not has_function_privilege('authenticated', 'public.membro_ve_conversa(uuid, uuid)', 'execute'),
  'authenticated não executa membro_ve_conversa');
select ok(not has_function_privilege('authenticated', 'public.preencher_responsavel_dos_leads()', 'execute'),
  'authenticated não executa preencher_responsavel_dos_leads');
select ok(not has_function_privilege('authenticated', 'public.mencionaveis_da_conversa(uuid, uuid)', 'execute'),
  'authenticated não executa mencionaveis_da_conversa');
select ok(not has_function_privilege('authenticated', 'public.atribuir_responsavel_conversa(uuid, uuid, uuid, boolean, uuid)', 'execute'),
  'authenticated não executa atribuir_responsavel_conversa');
select is(
  (select array_agg(distinct array_to_string(proconfig, ',')) from pg_proc
    where proname in ('registrar_nota_interna', 'membro_ve_conversa', 'mencionaveis_da_conversa',
                      'preencher_responsavel_dos_leads', 'lead_responsavel_da_conversa', 'atribuir_responsavel_conversa')),
  array['search_path=""'],
  'funções novas com search_path vazio'
);

-- RLS das notas e menções.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000009a2","role":"authenticated"}', true);
select is((select array_agg(id) from public.notas_internas), array[:'nota1']::uuid[], 'At 1 vê só a nota da conversa que vê');
select is((select count(*)::int from public.nota_mencoes where lida_em is null), 1, 'At 1 vê a própria menção não lida');
select is((select responsavel_id from public.leads where id = :'lead3'), :'at1'::uuid, 'o front lê o atendente principal');
select throws_ok(
  format($$insert into public.notas_internas (conta_id, conversa_id, autor_id, texto) values (%L, %L, %L, 'x')$$,
    :'conta_a', :'conv3', :'at1'),
  '42501', null, 'o front não grava nota'
);
select throws_ok(
  format($$update public.leads set responsavel_id = null where id = %L$$, :'lead3'),
  '42501', null, 'o front não troca o atendente principal'
);
select throws_ok(
  $$update public.nota_mencoes set lida_em = now()$$,
  '42501', null, 'o front não marca menção como lida direto'
);

-- Funil: vê a conversa sem responsável do número, mas não as notas.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000009a5","role":"authenticated"}', true);
select ok(exists (select 1 from public.conversas where id = :'conv4'), 'membro só com funil.ver vê a conversa');
select is((select count(*)::int from public.notas_internas), 0, 'sem mensagens.ver não lê notas');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000009a3","role":"authenticated"}', true);
select is((select count(*)::int from public.notas_internas), 0, 'At 2 (não vê a conversa) não vê nota');
select is((select count(*)::int from public.nota_mencoes), 0, 'At 2 não vê menções');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000009a1","role":"authenticated"}', true);
select is((select count(*)::int from public.notas_internas), 2, 'admin A vê as notas da conta');
select is((select count(*)::int from public.nota_mencoes), 0, 'admin A não vê menções dos outros');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000009b1","role":"authenticated"}', true);
select is((select count(*)::int from public.notas_internas), 0, 'conta B não vê notas da A');
select is((select count(*)::int from public.nota_mencoes), 0, 'conta B não vê menções da A');

select * from finish();
rollback;
