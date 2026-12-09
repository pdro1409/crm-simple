begin;
create extension if not exists pgtap with schema extensions;
select plan(57);

-- Conta A: admin, atendente 1 (acesso à conexão), atendente 2 (sem acesso), a4 com a conexão e um cargo sem
-- nenhuma permissão, a5 com a conexão e cargo só com leads.ver (sem leads.editar). Conta B: admin.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin.a@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'at1.a@example.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'at2.a@example.test'),
  ('00000000-0000-0000-0000-0000000000a4', 'semver.a@example.test'),
  ('00000000-0000-0000-0000-0000000000a5', 'leitor.a@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'admin.b@example.test');

select public.criar_conta('00000000-0000-0000-0000-0000000000a1', 'admin.a@example.test', 'Conta A', 'Admin A') as conta_a \gset
select public.criar_conta('00000000-0000-0000-0000-0000000000b1', 'admin.b@example.test', 'Conta B', 'Admin B') as conta_b \gset
select id as cargo_atendente from public.cargos where conta_id = :'conta_a' and nome = 'Atendente' \gset
select public.salvar_cargo(:'conta_a', null, 'Sem ver', array[]::text[]) as cargo_sem_ver \gset
select public.salvar_cargo(:'conta_a', null, 'Leitor', array['leads.ver']) as cargo_leitor \gset
insert into public.membros (conta_id, usuario_id, cargo_id, nome, email) values
  (:'conta_a', '00000000-0000-0000-0000-0000000000a2', :'cargo_atendente', 'At 1', 'at1.a@example.test'),
  (:'conta_a', '00000000-0000-0000-0000-0000000000a3', :'cargo_atendente', 'At 2', 'at2.a@example.test'),
  (:'conta_a', '00000000-0000-0000-0000-0000000000a4', :'cargo_sem_ver', 'Sem ver', 'semver.a@example.test'),
  (:'conta_a', '00000000-0000-0000-0000-0000000000a5', :'cargo_leitor', 'Leitor', 'leitor.a@example.test');

select id as funil_a from public.funis where conta_id = :'conta_a' \gset
select id as funil_b from public.funis where conta_id = :'conta_b' \gset
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id) values
  ('00000000-0000-0000-0000-00000000c0a1', :'conta_a', 'Vendas', 'https://evo.example.test', 'vendas', :'funil_a'),
  ('00000000-0000-0000-0000-00000000c0b1', :'conta_b', 'Loja B', 'https://evo.example.test', 'loja-b', :'funil_b');
insert into public.usuario_conexoes (conta_id, usuario_id, conexao_id) values
  (:'conta_a', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-00000000c0a1'),
  (:'conta_a', '00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-00000000c0a1'),
  (:'conta_a', '00000000-0000-0000-0000-0000000000a5', '00000000-0000-0000-0000-00000000c0a1');

select lead_id as lead1 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c0a1', '5511988880001', 'Lead 1', 'X1', false, 'texto', 'oi') \gset
select lead_id as lead2 from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c0a1', '5511988880002', 'Lead 2', 'X2', false, 'texto', 'oi') \gset
select lead_id as lead_b from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c0b1', '5511988880009', 'Lead B', 'XB', false, 'texto', 'oi') \gset

-- ---------------------------------------------------------------------------
-- Atualização, histórico e documento
-- ---------------------------------------------------------------------------
select is(
  public.atualizar_dados_lead(:'conta_a', :'lead1', '00000000-0000-0000-0000-0000000000a2', jsonb_build_object(
    'email', ' Maria@Example.test ', 'documento', '98765432155', 'aniversario_dia', 12, 'aniversario_mes', 3,
    'empresa', 'Loja da Maria', 'cep', '01310100', 'cidade', 'São Paulo', 'uf', 'sp')),
  array['email', 'aniversario', 'cpf', 'empresa', 'endereco'],
  'atualizar_dados_lead devolve os campos alterados'
);
select is((select email from public.leads where id = :'lead1'), 'maria@example.test', 'e-mail sem espaços e em minúsculas');
select is((select uf from public.leads where id = :'lead1'), 'SP', 'UF em maiúsculas');
select is((select documento_mascarado from public.leads where id = :'lead1'), '***.***.***-55', 'CPF mascarado: só os 2 últimos dígitos');
select is(
  (select documento from public.lead_documentos where lead_id = :'lead1' and conta_id = :'conta_a'),
  '98765432155', 'o número inteiro fica em lead_documentos'
);
select is((select public.aniversario_md(l) from public.leads l where l.id = :'lead1'), 312, 'aniversario_md = mês * 100 + dia');
select hasnt_column('public', 'leads', 'aniversario_md', 'aniversário sem coluna gerada (índice de expressão)');
select ok(
  (select pg_get_indexdef('public.leads_aniversario_idx'::regclass)
     like '%(conta_id, (((aniversario_mes * 100) + aniversario_dia)))%WHERE (aniversario_dia IS NOT NULL)%'),
  'índice de expressão (conta_id, mês * 100 + dia), só com aniversário'
);
create function pg_temp.plano(p_sql text) returns text language plpgsql as $f$
declare
  v_linha text;
  v_plano text := '';
begin
  for v_linha in execute 'explain ' || p_sql loop
    v_plano := v_plano || v_linha || E'\n';
  end loop;
  return v_plano;
end;
$f$;
set local enable_seqscan = off;
select ok(
  pg_temp.plano(format('select id from public.leads l where l.conta_id = %L and public.aniversario_md(l) = any (array[312, 313])', :'conta_a'))
    like '%leads_aniversario_idx%',
  'o filtro pelo campo calculado usa o índice de expressão'
);
reset enable_seqscan;
select is(
  (select count(*)::int from public.lead_movimentos where lead_id = :'lead1' and tipo = 'dado_alterado'),
  5, 'um evento por campo alterado'
);
select is(
  public.atualizar_dados_lead(:'conta_a', :'lead1', '00000000-0000-0000-0000-0000000000a2', jsonb_build_object('email', 'maria@example.test')),
  array[]::text[], 'sem mudança de fato: nenhum campo e nenhum evento'
);
select is(
  (select count(*)::int from public.lead_movimentos where lead_id = :'lead1' and tipo = 'dado_alterado'),
  5, 'continua com 5 eventos'
);
select is(
  (select count(*)::int from public.automacao_eventos where lead_id = :'lead1' and tipo = 'lead_entrou_etapa'),
  1, 'evento da ficha não dispara lead_entrou_etapa'
);

select throws_ok(
  format('select public.atualizar_dados_lead(%L, %L, null, %L)', :'conta_a', :'lead2', '{"documento":"98765432155"}'),
  '23505', null, 'documento repetido na mesma conta: unique_violation'
);
select lives_ok(
  format('select public.atualizar_dados_lead(%L, %L, null, %L)', :'conta_b', :'lead_b', '{"documento":"98765432155"}'),
  'o mesmo documento em outra conta é permitido'
);
select lives_ok(
  format('select public.atualizar_dados_lead(%L, %L, null, %L)', :'conta_a', :'lead2', '{"documento":"11222333000181"}'),
  'CNPJ aceito'
);
select is((select documento_mascarado from public.leads where id = :'lead2'), '**.***.***/****-81', 'CNPJ mascarado: só os 2 últimos dígitos');
select throws_ok(
  format('select public.atualizar_dados_lead(%L, %L, null, %L)', :'conta_a', :'lead2', '{"documento":"123"}'),
  '23514', null, 'documento com tamanho errado: check'
);
select throws_ok(
  format('update public.leads set documento_mascarado = %L where id = %L', '***.456.789-**', :'lead2'),
  '23514', null, 'máscara antiga (com os dígitos do meio) não passa no check'
);
select throws_ok(
  format('select public.atualizar_dados_lead(%L, %L, null, %L)', :'conta_a', :'lead2', '{"aniversario_dia":29,"aniversario_mes":2,"aniversario_ano":2023}'),
  '23514', null, '29/02 em ano não bissexto: check'
);
select lives_ok(
  format('select public.atualizar_dados_lead(%L, %L, null, %L)', :'conta_a', :'lead2', '{"aniversario_dia":29,"aniversario_mes":2,"aniversario_ano":2024}'),
  '29/02 em ano bissexto'
);
select throws_ok(
  format('select public.atualizar_dados_lead(%L, %L, null, %L)', :'conta_a', :'lead2', '{"aniversario_dia":31,"aniversario_mes":4}'),
  '23514', null, '31/04 não existe'
);
select throws_ok(
  format('select public.atualizar_dados_lead(%L, %L, null, %L)', :'conta_a', :'lead2', '{"aniversario_dia":null,"aniversario_mes":null}'),
  '23514', null, 'ano sem dia e mês: check'
);
select throws_ok(
  format('select public.atualizar_dados_lead(%L, %L, null, %L)', :'conta_b', :'lead1', '{"nome":"X"}'),
  'P0002', 'lead_inexistente', 'lead de outra conta não é atualizado'
);

select is(
  public.revelar_documento(:'conta_a', :'lead1', '00000000-0000-0000-0000-0000000000a2'),
  '98765432155', 'revelar_documento devolve o número inteiro'
);
select is(
  (select campo from public.lead_movimentos where lead_id = :'lead1' and tipo = 'documento_revelado'),
  'cpf', 'revelar registra o evento com o tipo do documento'
);
select lives_ok(
  format('select public.registrar_evento_lead(%L, %L, %L, %L, %L)', :'conta_a', :'lead1', '00000000-0000-0000-0000-0000000000a2', 'documento_buscado', 'cpf'),
  'documento_buscado entra no histórico com o tipo do documento'
);
select throws_ok(
  format('select public.registrar_evento_lead(%L, %L, null, %L, %L)', :'conta_a', :'lead1', 'documento_buscado', 'email'),
  '23514', null, 'documento_buscado só com cpf ou cnpj'
);
select is(
  (select count(*)::int from public.lead_movimentos m
    where m.lead_id in (:'lead1', :'lead2')
      and (row(m.*)::text like '%98765432155%' or row(m.*)::text like '%11222333000181%' or row(m.*)::text like '%654.321%')),
  0, 'o histórico nunca guarda o número do documento'
);

select public.atualizar_dados_lead(:'conta_b', :'lead_b', null, '{"documento":null}'::jsonb) as _x \gset
select ok(
  not exists (select 1 from public.lead_documentos where lead_id = :'lead_b')
    and (select documento_mascarado from public.leads where id = :'lead_b') is null,
  'apagar o documento remove a linha de lead_documentos e a máscara'
);

-- ---------------------------------------------------------------------------
-- Telefones e anotações
-- ---------------------------------------------------------------------------
select public.adicionar_telefone_lead(:'conta_a', :'lead1', '00000000-0000-0000-0000-0000000000a2', '5511333330000', 'Trabalho') as tel1 \gset
select throws_ok(
  format('select public.adicionar_telefone_lead(%L, %L, null, %L, null)', :'conta_a', :'lead1', '5511333330000'),
  '23505', null, 'telefone repetido no lead'
);
select public.adicionar_telefone_lead(:'conta_b', :'lead_b', null, '5511444440000', null) as tel_b \gset

select public.adicionar_anotacao(:'conta_a', :'lead1', '00000000-0000-0000-0000-0000000000a2', 'Prefere contato à tarde.') as nota1 \gset
select public.adicionar_anotacao(:'conta_b', :'lead_b', '00000000-0000-0000-0000-0000000000b1', 'Nota B') as nota_b \gset
select throws_ok(
  format('select public.editar_anotacao(%L, %L, %L, %L)', :'conta_a', :'nota1', '00000000-0000-0000-0000-0000000000a1', 'outro texto'),
  '42501', 'sem_permissao', 'admin não edita a anotação de outro'
);
select lives_ok(
  format('select public.editar_anotacao(%L, %L, %L, %L)', :'conta_a', :'nota1', '00000000-0000-0000-0000-0000000000a2', 'Prefere contato de manhã.'),
  'o autor edita a própria anotação'
);
select isnt((select editado_em from public.lead_anotacoes where id = :'nota1'), null, 'editado_em preenchido');
select throws_ok(
  format('select public.apagar_anotacao(%L, %L, %L)', :'conta_a', :'nota1', '00000000-0000-0000-0000-0000000000a3'),
  '42501', 'sem_permissao', 'atendente (leads.editar) que não é autor não apaga'
);
select throws_ok(
  format('select public.adicionar_anotacao(%L, %L, %L, %L)', :'conta_a', :'lead1', '00000000-0000-0000-0000-0000000000a5', 'x'),
  '42501', 'sem_permissao', 'cargo sem leads.editar não escreve anotação'
);
select public.adicionar_anotacao(:'conta_a', :'lead1', '00000000-0000-0000-0000-0000000000a3', 'Nota do At 2') as nota2 \gset
select lives_ok(
  format('select public.apagar_anotacao(%L, %L, %L)', :'conta_a', :'nota2', '00000000-0000-0000-0000-0000000000a1'),
  'acesso total apaga a anotação de outro'
);
select throws_ok(
  format('select public.editar_anotacao(%L, %L, %L, %L)', :'conta_a', :'nota_b', '00000000-0000-0000-0000-0000000000a1', 'x'),
  'P0002', 'anotacao_inexistente', 'anotação de outra conta não existe para a conta A'
);
select throws_ok(
  format('select public.adicionar_anotacao(%L, %L, %L, %L)', :'conta_a', :'lead1', '00000000-0000-0000-0000-0000000000a2', repeat('a', 5001)),
  '23514', null, 'anotação com mais de 5000 caracteres'
);
select is(
  (select array_agg(distinct tipo::text order by tipo::text) from public.lead_movimentos
    where lead_id = :'lead1' and tipo in ('telefone_adicionado', 'anotacao_adicionada', 'anotacao_editada')),
  array['anotacao_adicionada', 'anotacao_editada', 'telefone_adicionado'], 'telefone e anotações entram no histórico'
);

-- ---------------------------------------------------------------------------
-- Privilégios e RLS
-- ---------------------------------------------------------------------------
select hasnt_column('public', 'leads', 'documento', 'leads não tem o documento inteiro');
select ok(has_table_privilege('authenticated', 'public.leads', 'select'), 'leads volta ao select normal (sem grant por coluna)');
select ok(
  not has_table_privilege('authenticated', 'public.lead_documentos', 'select, insert, update, delete, references, trigger, truncate')
    and not has_table_privilege('anon', 'public.lead_documentos', 'select, insert, update, delete, references, trigger, truncate'),
  'lead_documentos sem nenhum grant para authenticated e anon'
);
select ok(
  not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'lead_documentos'),
  'lead_documentos fora do Realtime'
);
select ok(
  (select count(*) = 2 from pg_publication_tables where pubname = 'supabase_realtime'
    and schemaname = 'public' and tablename in ('lead_telefones', 'lead_anotacoes')),
  'tabelas novas no Realtime'
);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select throws_ok('select * from public.lead_documentos', '42501', null, 'admin (authenticated) não lê lead_documentos');
select throws_ok(
  $$select id from public.leads where documento = '98765432155'$$, '42703', null,
  'authenticated não consegue filtrar leads por documento'
);
select is(
  (select documento_mascarado from public.leads where id = :'lead1'), '***.***.***-55',
  'authenticated lê só a máscara'
);
select is(
  (select array_agg(l.id) from public.leads l where public.aniversario_md(l) = any (array[312, 313])),
  array[:'lead1'::uuid], 'authenticated filtra aniversariantes pelo campo calculado aniversario_md'
);
select is((select count(*)::int from public.lead_telefones), 1, 'admin A vê os telefones da conta');
select is((select count(*)::int from public.lead_anotacoes), 1, 'admin A vê as anotações da conta, não as da conta B');
select throws_ok(
  format('insert into public.lead_anotacoes (conta_id, lead_id, texto) values (%L, %L, %L)', :'conta_a', :'lead1', 'x'),
  '42501', null, 'authenticated não insere anotação'
);

-- Atendente 1 vê o lead 1 (conversa sem responsável na conexão dele).
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}', true);
select is((select count(*)::int from public.lead_anotacoes where lead_id = :'lead1'), 1, 'atendente com acesso vê a anotação');

-- Atendente 2 não tem a conexão: não vê telefones nem anotações.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a3","role":"authenticated"}', true);
select is((select count(*)::int from public.lead_telefones) + (select count(*)::int from public.lead_anotacoes), 0,
  'atendente sem acesso não vê telefones nem anotações');

-- Cargo sem nenhuma permissão de ver, mesmo com a conexão: não vê telefones nem anotações.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a4","role":"authenticated"}', true);
select is((select count(*)::int from public.lead_telefones) + (select count(*)::int from public.lead_anotacoes), 0,
  'cargo sem nenhum "ver" não vê telefones nem anotações');
select throws_ok('select * from public.lead_documentos', '42501', null, 'nem lead_documentos');

-- Conta B: só o que é dela.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select is((select array_agg(id) from public.lead_telefones), array[:'tel_b'::uuid], 'conta B vê só o próprio telefone');

reset role;
select * from finish();
rollback;
