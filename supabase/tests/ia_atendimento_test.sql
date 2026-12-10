begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

-- Conta A: admin e atendente. Conta B: admin.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin.a@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'at1.a@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'admin.b@example.test');

select public.criar_conta('00000000-0000-0000-0000-0000000000a1', 'admin.a@example.test', 'Conta A', 'Admin A') as conta_a \gset
select public.criar_conta('00000000-0000-0000-0000-0000000000b1', 'admin.b@example.test', 'Conta B', 'Admin B') as conta_b \gset
select id as cargo_atendente from public.cargos where conta_id = :'conta_a' and nome = 'Atendente' \gset
insert into public.membros (conta_id, usuario_id, cargo_id, nome, email) values
  (:'conta_a', '00000000-0000-0000-0000-0000000000a2', :'cargo_atendente', 'At 1', 'at1.a@example.test');

select id as funil_a from public.funis where conta_id = :'conta_a' \gset
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  ('00000000-0000-0000-0000-00000000c0a1', :'conta_a', 'Vendas', 'https://evo.example.test', 'vendas', :'funil_a');
select mensagem_id as msg_audio from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c0a1', '5511987654321', 'Lead 1', 'AUD1', false, 'audio', null) \gset

select conversa_id as conv1 from public.mensagens where id = :'msg_audio' \gset
select (public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c0a1', '5511987654322', 'Lead 2', 'AUD2', false, 'audio', null)).conversa_id as conv2 \gset

-- ---------------------------------------------------------------------------
-- consumir_uso_ia: cota dos atendentes (melhorar + copiloto)
-- ---------------------------------------------------------------------------
-- Limite por minuto do usuário: 2 passam, o terceiro não.
select is(public.consumir_uso_ia(:'conta_a', '00000000-0000-0000-0000-0000000000a1', 'melhorar', 500, 2), 'ok', 'primeiro uso passa');
select is(public.consumir_uso_ia(:'conta_a', '00000000-0000-0000-0000-0000000000a1', 'copiloto', 500, 2), 'ok', 'segundo uso passa');
select is(
  public.consumir_uso_ia(:'conta_a', '00000000-0000-0000-0000-0000000000a1', 'melhorar', 500, 2),
  'limite_minuto',
  'terceiro uso no mesmo minuto estoura o limite do usuário'
);
select is((select count(*)::int from public.ia_usos where conta_id = :'conta_a'), 2, 'uso recusado não é gravado');
select is(public.consumir_uso_ia(:'conta_a', '00000000-0000-0000-0000-0000000000a2', 'melhorar', 500, 2), 'ok', 'outro usuário tem o próprio limite por minuto');
select throws_ok(
  format($$select public.consumir_uso_ia(%L, null, 'transcricao', 500, 20)$$, :'conta_a'),
  '22023', 'uso_ia_invalido', 'consumir_uso_ia não aceita transcrição'
);

-- ---------------------------------------------------------------------------
-- consumir_uso_transcricao: cota própria, por empresa e por conversa
-- ---------------------------------------------------------------------------
select is(public.consumir_uso_transcricao(:'conta_a', :'conv1', 500, 2), 'ok', 'primeira transcrição da conversa');
select is(public.consumir_uso_transcricao(:'conta_a', :'conv1', 500, 2), 'ok', 'segunda transcrição da conversa');
select is(public.consumir_uso_transcricao(:'conta_a', :'conv1', 500, 2), 'limite_conversa', 'cota por conversa');
select is(public.consumir_uso_transcricao(:'conta_a', :'conv2', 500, 2), 'ok', 'outra conversa tem a própria cota');
select is(public.consumir_uso_transcricao(:'conta_a', :'conv2', 3, 30), 'limite_diario', 'cota diária de transcrição da empresa');

-- As cotas são separadas: 3 transcrições e 3 usos de atendente hoje; limite 3 de cada um.
select is(
  public.consumir_uso_ia(:'conta_a', '00000000-0000-0000-0000-0000000000b1', 'melhorar', 4, 20),
  'ok',
  'transcrições não gastam a cota dos atendentes'
);
select is(
  public.consumir_uso_ia(:'conta_a', '00000000-0000-0000-0000-0000000000a2', 'copiloto', 4, 20),
  'limite_diario',
  'cota diária dos atendentes (melhorar + copiloto)'
);
select is(public.consumir_uso_ia(:'conta_b', '00000000-0000-0000-0000-0000000000b1', 'melhorar', 4, 20), 'ok', 'cota diária é por empresa');

-- Limites inválidos e conversa inválida.
select throws_ok(
  format($$select public.consumir_uso_ia(%L, '00000000-0000-0000-0000-0000000000a1', 'melhorar', 0, 20)$$, :'conta_a'),
  '22023', 'limite_invalido', 'consumir_uso_ia: limite diário menor que 1'
);
select throws_ok(
  format($$select public.consumir_uso_ia(%L, '00000000-0000-0000-0000-0000000000a1', 'melhorar', 500, null)$$, :'conta_a'),
  '22023', 'limite_invalido', 'consumir_uso_ia: limite por minuto nulo'
);
select throws_ok(
  format($$select public.consumir_uso_transcricao(%L, %L, null, 30)$$, :'conta_a', :'conv1'),
  '22023', 'limite_invalido', 'consumir_uso_transcricao: limite diário nulo'
);
select throws_ok(
  format($$select public.consumir_uso_transcricao(%L, %L, 500, 0)$$, :'conta_a', :'conv1'),
  '22023', 'limite_invalido', 'consumir_uso_transcricao: limite por conversa menor que 1'
);
select throws_ok(
  format($$select public.consumir_uso_transcricao(%L, %L, 500, 30)$$, :'conta_b', :'conv1'),
  '23503', null, 'consumir_uso_transcricao: conversa de outra conta'
);
select throws_ok(
  format($$select public.consumir_uso_transcricao(%L, null, 500, 30)$$, :'conta_a'),
  '23514', null, 'consumir_uso_transcricao: conversa nula'
);

-- Uso de ontem (Brasília) não conta; registros com mais de 40 dias são apagados no próximo uso.
update public.ia_usos set criado_em = now() - interval '41 days' where conta_id = :'conta_a' and tipo = 'transcricao';
update public.ia_usos set criado_em = now() - interval '1 day' - interval '1 minute' where conta_id = :'conta_a' and tipo = 'copiloto';
select is(public.consumir_uso_ia(:'conta_a', '00000000-0000-0000-0000-0000000000a2', 'copiloto', 4, 20), 'ok', 'usos de outros dias não contam');
select is(
  (select count(*)::int from public.ia_usos where conta_id = :'conta_a' and tipo = 'transcricao'),
  0,
  'registros com mais de 40 dias são apagados'
);

-- ---------------------------------------------------------------------------
-- Front (authenticated): não lê nem grava o uso, não chama a função, não grava a transcrição
-- ---------------------------------------------------------------------------
update public.mensagens set transcricao = 'olá, tudo bem?', transcricao_status = 'pronta' where id = :'msg_audio';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);

select throws_ok($$select count(*) from public.ia_usos$$, '42501', null, 'front não lê ia_usos');
select throws_ok(
  format($$insert into public.ia_usos (conta_id, tipo) values (%L, 'melhorar')$$, :'conta_a'),
  '42501', null, 'front não grava ia_usos'
);
select throws_ok(
  format($$select public.consumir_uso_ia(%L, null, 'melhorar', 500, 20)$$, :'conta_a'),
  '42501', null, 'front não chama consumir_uso_ia'
);
select throws_ok(
  format($$select public.consumir_uso_transcricao(%L, %L, 500, 30)$$, :'conta_a', :'conv1'),
  '42501', null, 'front não chama consumir_uso_transcricao'
);
select is(
  (select (transcricao, transcricao_status::text) from public.mensagens where id = :'msg_audio'),
  ('olá, tudo bem?'::text, 'pronta'::text),
  'membro da conta lê a transcrição pela policy de mensagens'
);
select throws_ok(
  format($$update public.mensagens set transcricao = 'x' where id = %L$$, :'msg_audio'),
  '42501', null, 'front não grava a transcrição'
);

select * from finish();
rollback;
