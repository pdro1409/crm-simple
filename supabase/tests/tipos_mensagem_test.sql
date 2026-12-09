begin;
create extension if not exists pgtap with schema extensions;
select plan(51);

-- Conta T: admin, atendente (mensagens.ver) e "sem mensagens" (só funil.ver). Conta U: outra empresa.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000007a1', 'admin.t@example.test'),
  ('00000000-0000-0000-0000-0000000007a2', 'atendente.t@example.test'),
  ('00000000-0000-0000-0000-0000000007a3', 'funil.t@example.test'),
  ('00000000-0000-0000-0000-0000000007b1', 'admin.u@example.test');

select public.criar_conta('00000000-0000-0000-0000-0000000007a1', 'admin.t@example.test', 'Conta T', 'Admin T') as conta \gset
select id as cargo_atendente from public.cargos where conta_id = :'conta' and nome = 'Atendente' \gset
select public.salvar_cargo(:'conta', null, 'Só funil', array['funil.ver']) as cargo_funil \gset
insert into public.membros (conta_id, usuario_id, cargo_id, nome, email) values
  (:'conta', '00000000-0000-0000-0000-0000000007a2', :'cargo_atendente', 'At T', 'atendente.t@example.test'),
  (:'conta', '00000000-0000-0000-0000-0000000007a3', :'cargo_funil', 'Fu T', 'funil.t@example.test');
select id as funil from public.funis where conta_id = :'conta' \gset
select id as entrada from public.etapas where funil_id = :'funil' order by posicao limit 1 \gset
select id as ganho from public.etapas where funil_id = :'funil' and tipo = 'ganho' \gset
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  ('00000000-0000-0000-0000-00000000c7a1', :'conta', 'Vendas', 'https://evo-t.example.test', 'vendas-t', :'funil');
\set cx '00000000-0000-0000-0000-00000000c7a1'

select public.criar_conta('00000000-0000-0000-0000-0000000007b1', 'admin.u@example.test', 'Conta U', 'Admin U') as conta_u \gset
select id as funil_u from public.funis where conta_id = :'conta_u' \gset
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  ('00000000-0000-0000-0000-00000000c7b1', :'conta_u', 'Vendas U', 'https://evo-u.example.test', 'vendas-u', :'funil_u');
\set cx_u '00000000-0000-0000-0000-00000000c7b1'

-- ---------------------------------------------------------------------------
-- Chamadas antigas continuam funcionando (posicional e nomeada, sem p_dados)
-- ---------------------------------------------------------------------------
select conversa_id as conv, lead_id as lead from public.registrar_mensagem_recebida(
  :'cx', '5511955550001', 'Maria', 'T1', false, 'texto', 'oi') \gset
select ok(:'conv' is not null, 'chamada posicional de 7 argumentos (antiga) funciona');
select ok((select mensagem_id from public.registrar_mensagem_recebida(
  p_conexao_id => :'cx', p_telefone => '5511955550001', p_nome => null, p_externo_id => 'T2', p_from_me => false,
  p_tipo => 'texto', p_texto => 'citando', p_citacao_externo_id => 'T1', p_citacao_previa => 'oi')) is not null,
  'chamada nomeada com citação (antiga) funciona');
select is((select count(*)::int from pg_proc where proname = 'registrar_mensagem_recebida'), 1,
  'registrar_mensagem_recebida: uma função só, sem overload');
select is((select count(*)::int from pg_proc where proname = 'registrar_mensagem_enviada'), 1,
  'registrar_mensagem_enviada: uma função só');
select ok(public.registrar_mensagem_enviada(:'conta', :'conv', '00000000-0000-0000-0000-0000000007a1', 'texto', 'resposta') is not null,
  'registrar_mensagem_enviada (5 argumentos) continua funcionando');
select ok(public.registrar_mensagem_enviada(:'conta', :'conv', null, 'texto', 'auto', null, null, null, 'automacao') is not null,
  'registrar_mensagem_enviada posicional com p_origem (como automacao_iniciar_envio) funciona');

-- ---------------------------------------------------------------------------
-- Tipos novos: mensagem nova normal
-- ---------------------------------------------------------------------------
update public.conversas set nao_lidas = 0 where id = :'conv';
select public.registrar_mensagem_recebida(:'cx', '5511955550001', null, 'F1', false, 'figurinha', null,
  p_dados => '{"animada": true}') \gset
select is((select previa from public.conversa_previas where conversa_id = :'conv'), '🏷️ Figurinha', 'prévia da figurinha');
select is((select dados from public.mensagens where externo_id = 'F1'), '{"animada": true}'::jsonb, 'dados da figurinha gravados');
select public.registrar_mensagem_recebida(:'cx', '5511955550001', null, 'L1', false, 'localizacao', 'Loja',
  p_dados => '{"latitude": -23.5, "longitude": -46.6, "nome": "Loja", "endereco": null, "ao_vivo": false}') \gset
select is((select previa from public.conversa_previas where conversa_id = :'conv'), '📍 Localização', 'prévia da localização');
select public.registrar_mensagem_recebida(:'cx', '5511955550001', null, 'C1', false, 'contato', 'João Exemplo',
  p_dados => '{"contatos": [{"nome": "João Exemplo", "telefones": []}]}') \gset
select is((select previa from public.conversa_previas where conversa_id = :'conv'), '👤 Contato: João Exemplo', 'prévia do contato');
select public.registrar_mensagem_recebida(:'cx', '5511955550001', null, 'E1', false, 'enquete', 'Qual cor?',
  p_dados => '{"pergunta": "Qual cor?", "opcoes": ["Azul"], "multipla": false}') \gset
select is((select previa from public.conversa_previas where conversa_id = :'conv'), '📊 Enquete: Qual cor?', 'prévia da enquete');
select public.registrar_mensagem_recebida(:'cx', '5511955550001', null, 'V1', false, 'visualizacao_unica', null,
  p_dados => '{"midia": "imagem"}') \gset
select is((select previa from public.conversa_previas where conversa_id = :'conv'), '📷 Visualização única',
  'prévia da visualização única');
select is((select nao_lidas from public.conversas where id = :'conv'), 5, 'os cinco tipos novos contam como não lidas');
select is((select count(*)::int from public.automacao_eventos
            where conta_id = :'conta' and tipo = 'mensagem_recebida'
              and dados ->> 'mensagem_id' in (select id::text from public.mensagens where externo_id in ('F1','L1','C1','E1','V1'))),
  5, 'os cinco tipos novos geram evento de mensagem recebida');
select throws_ok($$select public.registrar_mensagem_recebida('00000000-0000-0000-0000-00000000c7a1', '5511955550001', null, 'X',
  false, 'texto', 'x', p_dados => '[1,2]')$$, '23514', null, 'dados precisa ser objeto');
select throws_ok($$select public.registrar_mensagem_recebida('00000000-0000-0000-0000-00000000c7a1', '5511955550001', null, 'X',
  false, 'texto', 'x', p_dados => jsonb_build_object('a', repeat('x', 17000)))$$, '23514', null, 'dados acima de 16 KB é recusado');
select throws_ok($$select public.registrar_mensagem_recebida('00000000-0000-0000-0000-00000000c7a1', '5511955550001', null, 'X',
  false, 'chamada', null)$$, '22023', 'tipo_invalido', 'chamada não passa por registrar_mensagem_recebida');

-- Tipo novo de lead em ganho reentra (como texto).
update public.leads set etapa_id = :'ganho' where id = :'lead';
select reentrou from public.registrar_mensagem_recebida(:'cx', '5511955550001', null, 'F2', false, 'figurinha', null) \gset
select ok(:'reentrou', 'figurinha de lead em ganho reentra no funil');

-- Localização em tempo real: repetição atualiza a posição.
select public.registrar_mensagem_recebida(:'cx', '5511955550001', null, 'LV', false, 'localizacao', null,
  p_dados => '{"latitude": 1, "longitude": 1, "nome": null, "endereco": null, "ao_vivo": true}') \gset
select duplicada from public.registrar_mensagem_recebida(:'cx', '5511955550001', null, 'LV', false, 'localizacao', null,
  p_dados => '{"latitude": 2, "longitude": 1, "nome": null, "endereco": null, "ao_vivo": true}') \gset
select ok(:'duplicada', 'repetição da localização ao vivo é duplicada');
select is((select (dados ->> 'latitude')::int from public.mensagens where externo_id = 'LV'), 2, 'ao vivo fica com a última posição');

-- ---------------------------------------------------------------------------
-- Chamada perdida: não lida sim, funil e automação não
-- ---------------------------------------------------------------------------
update public.leads set etapa_id = :'ganho' where id = :'lead';
update public.conversas set nao_lidas = 0 where id = :'conv';
select count(*) as eventos_antes from public.automacao_eventos where conta_id = :'conta' \gset
select count(*) as movs_antes from public.lead_movimentos where lead_id = :'lead' \gset
select mensagem_id as chamada1, duplicada as dup1 from public.registrar_chamada_perdida(:'cx', '5511955550001', 'CALL1', true) \gset
select ok(:'chamada1' is not null and not :'dup1', 'chamada perdida registrada');
select is((select nao_lidas from public.conversas where id = :'conv'), 1, 'chamada conta como não lida');
select is((select previa from public.conversa_previas where conversa_id = :'conv'), '📞 Chamada perdida', 'prévia da chamada');
select is((select etapa_id from public.leads where id = :'lead'), :'ganho'::uuid, 'chamada não reentra no funil');
select is((select count(*) from public.lead_movimentos where lead_id = :'lead'), :'movs_antes'::bigint, 'chamada não gera movimento');
select is((select count(*) from public.automacao_eventos where conta_id = :'conta'), :'eventos_antes'::bigint,
  'chamada não gera evento de automação');
select is((select row(origem, direcao, status, dados)::text from public.mensagens where id = :'chamada1'),
  row('lead'::public.mensagem_origem, 'entrada'::public.mensagem_direcao, 'recebida'::public.mensagem_status, '{"video": true}'::jsonb)::text,
  'chamada é mensagem do lead, recebida, com o tipo de chamada');
select ok((select duplicada from public.registrar_chamada_perdida(:'cx', '5511955550001', 'CALL1', true)), 'mesmo id: repetida');
select ok((select duplicada from public.registrar_chamada_perdida(:'cx', '5511955550001', 'STUB-X', true)),
  'mesmo tipo a menos de 2 minutos com outro id: repetida');
select is((select nao_lidas from public.conversas where id = :'conv'), 1, 'repetição não soma não lida');
select ok((select mensagem_id is null and not duplicada from public.registrar_chamada_perdida(:'cx', '5511900009999', 'CALL2', false)),
  'chamada de número que não é lead é ignorada');
select is((select count(*)::int from public.leads where conta_id = :'conta' and telefone = '5511900009999'), 0,
  'chamada não cria lead');

-- ---------------------------------------------------------------------------
-- Apagada e editada
-- ---------------------------------------------------------------------------
select public.registrar_mensagem_recebida(:'cx', '5511955550001', null, 'A1', false, 'texto', 'antes') \gset
update public.conversas set nao_lidas = 0 where id = :'conv';
select is(public.editar_mensagem_recebida(:'cx', 'A1', 'depois', '5511955550001', false), 'ok', 'edição aplicada');
select is((select row(texto, texto_anterior)::text from public.mensagens where externo_id = 'A1'), row('depois', 'antes')::text,
  'texto novo e o anterior guardado');
select is((select previa from public.conversa_previas where conversa_id = :'conv'), 'depois', 'prévia acompanha a edição da última');
select is(public.editar_mensagem_recebida(:'cx', 'A1', 'depois'), 'sem_mudanca', 'edição repetida não muda nada');
select is(public.editar_mensagem_recebida(:'cx', 'A1', 'outra', '5511955550001', true), 'nao_encontrada',
  'fromMe true não edita mensagem do lead');
select is(public.apagar_mensagem_recebida(:'cx', 'A1', '5511955550001', false), 'ok', 'apagada');
select is((select texto from public.mensagens where externo_id = 'A1'), 'depois', 'conteúdo mantido depois de apagar');
select is((select previa from public.conversa_previas where conversa_id = :'conv'), '🚫 Mensagem apagada', 'prévia de apagada');
select is(public.apagar_mensagem_recebida(:'cx', 'A1'), 'sem_mudanca', 'apagar de novo não muda nada');
select is((select nao_lidas from public.conversas where id = :'conv'), 0, 'apagar e editar não contam não lida');
select is(public.apagar_mensagem_recebida(:'cx', 'NAO-EXISTE'), 'nao_encontrada', 'original fora do CRM');

-- Original de outra conta não é afetada.
select public.registrar_mensagem_recebida(:'cx_u', '5511955550001', null, 'U1', false, 'texto', 'da conta U') \gset
select is(public.apagar_mensagem_recebida(:'cx', 'U1'), 'nao_encontrada', 'apagar pela conexão de T não acha mensagem de U');
select is(public.editar_mensagem_recebida(:'cx', 'U1', 'x'), 'nao_encontrada', 'editar pela conexão de T não acha mensagem de U');
select is((select row(texto, apagada_em)::text from public.mensagens where externo_id = 'U1'), row('da conta U', null::timestamptz)::text,
  'mensagem de U intacta');

-- ---------------------------------------------------------------------------
-- Figurinhas favoritas: RLS
-- ---------------------------------------------------------------------------
insert into public.figurinhas_favoritas (conta_id, midia_path) values
  (:'conta', :'conta' || '/figurinhas/' || repeat('a', 64) || '.webp'),
  (:'conta_u', :'conta_u' || '/figurinhas/' || repeat('b', 64) || '.webp');
select throws_ok(format($$insert into public.figurinhas_favoritas (conta_id, midia_path) values (%L, %L)$$,
  :'conta', :'conta_u' || '/figurinhas/' || repeat('c', 64) || '.webp'), '23514', null, 'caminho precisa ser da própria conta');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000007a2","role":"authenticated"}', true);
select is((select count(*)::int from public.figurinhas_favoritas), 1, 'atendente (mensagens.ver) vê só as favoritas da conta');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000007a3","role":"authenticated"}', true);
select is((select count(*)::int from public.figurinhas_favoritas), 0, 'cargo sem mensagens.ver não vê favoritas');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000007b1","role":"authenticated"}', true);
select is((select midia_path from public.figurinhas_favoritas), :'conta_u' || '/figurinhas/' || repeat('b', 64) || '.webp',
  'admin de U vê só a de U');
select throws_ok(format($$insert into public.figurinhas_favoritas (conta_id, midia_path) values (%L, %L)$$,
  :'conta_u', :'conta_u' || '/figurinhas/' || repeat('d', 64) || '.webp'), '42501', null, 'authenticated não escreve favoritas');
reset role;

select * from finish();
rollback;
