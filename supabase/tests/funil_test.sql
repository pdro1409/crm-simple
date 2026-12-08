begin;
create extension if not exists pgtap with schema extensions;
select plan(41);

-- Setup: conta, admin, conexão apontando para o funil padrão.
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'admin.funil@example.test');
select public.criar_conta('00000000-0000-0000-0000-0000000000a1', 'admin.funil@example.test', 'Conta A', 'Admin A') as conta \gset
select id as funil from public.funis where conta_id = :'conta' \gset
select id as novo from public.etapas where funil_id = :'funil' and posicao = 1 \gset
select id as atendimento from public.etapas where funil_id = :'funil' and posicao = 2 \gset
select id as ganho from public.etapas where funil_id = :'funil' and tipo = 'ganho' \gset
select id as perdido from public.etapas where funil_id = :'funil' and tipo = 'perdido' \gset

insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id)
values ('00000000-0000-0000-0000-00000000c001', :'conta', 'Vendas', 'https://evo.example.test', 'vendas', :'funil');

-- 1. Funil padrão
select is((select count(*)::int from public.etapas where funil_id = :'funil'), 4, 'funil padrão tem 4 etapas');

-- 2. Lead novo entra na etapa de entrada
select * from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c001', '5511999990001', 'Maria', 'MSG1', false, 'texto', 'oi'
) \gset r1_
select ok(:'r1_lead_criado'::boolean, 'primeira mensagem cria o lead');
select is((select etapa_id from public.leads where id = :'r1_lead_id'), :'novo'::uuid, 'lead novo cai na primeira etapa');
select is((select nome from public.leads where id = :'r1_lead_id'), 'Maria', 'nome vem do pushName');
select is((select motivo::text from public.lead_movimentos where lead_id = :'r1_lead_id'), 'entrada', 'movimento de entrada registrado');
select is((select nao_lidas from public.conversas where id = :'r1_conversa_id'), 1, 'conversa com 1 não lida');

-- 3. Webhook repetido não duplica
select * from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c001', '5511999990001', 'Maria', 'MSG1', false, 'texto', 'oi'
) \gset r2_
select ok(:'r2_duplicada'::boolean, 'mesma mensagem é reconhecida como duplicada');
select is((select count(*)::int from public.mensagens where conversa_id = :'r1_conversa_id'), 1, 'sem mensagem duplicada');

-- 4. Lead em etapa normal não se move
select public.mover_lead(:'conta', :'r1_lead_id', :'atendimento', 'manual', '00000000-0000-0000-0000-0000000000a1');
select * from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c001', '5511999990001', 'Maria', 'MSG2', false, 'texto', 'e aí?'
) \gset r3_
select ok(not :'r3_reentrou'::boolean, 'mensagem em etapa normal não reentra');
select is((select etapa_id from public.leads where id = :'r1_lead_id'), :'atendimento'::uuid, 'continua em Em atendimento');

-- 5. Lead em etapa ganho volta para a entrada
select public.mover_lead(:'conta', :'r1_lead_id', :'ganho', 'manual', '00000000-0000-0000-0000-0000000000a1');
select * from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c001', '5511999990001', 'Maria', 'MSG3', false, 'texto', 'quero mais'
) \gset r4_
select ok(:'r4_reentrou'::boolean, 'mensagem com lead em Ganho reentra');
select is((select etapa_id from public.leads where id = :'r1_lead_id'), :'novo'::uuid, 'volta para a etapa de entrada');
select is(
  (select motivo::text from public.lead_movimentos where lead_id = :'r1_lead_id' order by criado_em desc, motivo desc limit 1),
  'reentrada_automatica', 'movimento de reentrada registrado');

-- 6. Perdido também reentra
select public.mover_lead(:'conta', :'r1_lead_id', :'perdido', 'manual', null);
select * from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c001', '5511999990001', null, 'MSG4', false, 'audio', null, 'x/y/z.ogg', 'audio/ogg'
) \gset r5_
select ok(:'r5_reentrou'::boolean, 'mensagem com lead em Perdido reentra');

-- 7. Mensagem do celular (fromMe) não move nem cria
select public.mover_lead(:'conta', :'r1_lead_id', :'ganho', 'manual', null);
select * from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c001', '5511999990001', null, 'MSG5', true, 'texto', 'obrigado!'
) \gset r6_
select ok(not :'r6_reentrou'::boolean, 'fromMe não reentra');
select is((select etapa_id from public.leads where id = :'r1_lead_id'), :'ganho'::uuid, 'lead segue em Ganho após fromMe');
select is((select origem::text from public.mensagens where id = :'r6_mensagem_id'), 'celular', 'fromMe gravada com origem celular');

select ok(
  (select mensagem_id from public.registrar_mensagem_recebida(
    '00000000-0000-0000-0000-00000000c001', '5511999990099', null, 'MSG6', true, 'texto', 'oi desconhecido'
  )) is null,
  'fromMe para não-lead é descartada');
select is((select count(*)::int from public.leads where telefone = '5511999990099'), 0, 'nenhum lead criado por fromMe');

-- 8. Reentrada usa o funil de entrada da conexão que recebeu
select public.criar_funil(:'conta', 'Pós-venda') as funil2 \gset
select id as novo2 from public.etapas where funil_id = :'funil2' and posicao = 1 \gset
insert into public.conexoes (id, conta_id, nome, evolution_url, instancia, funil_entrada_id)
values ('00000000-0000-0000-0000-00000000c002', :'conta', 'Suporte', 'https://evo.example.test', 'suporte', :'funil2');
select * from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c002', '5511999990001', null, 'MSG7', false, 'texto', 'oi suporte'
) \gset r8_
select is((select etapa_id from public.leads where id = :'r1_lead_id'), :'novo2'::uuid, 'reentrada vai para a entrada do funil da conexão');
select isnt(:'r8_conversa_id'::uuid, :'r1_conversa_id'::uuid, 'outra conexão gera outra conversa para o mesmo lead');

-- 9. Status não regride
select public.registrar_mensagem_enviada(:'conta', :'r1_conversa_id', '00000000-0000-0000-0000-0000000000a1', 'texto', 'olá') as env \gset
select public.confirmar_envio(:'conta', :'env', 'OUT1');
select public.atualizar_status_mensagem('00000000-0000-0000-0000-00000000c001', 'OUT1', 'lida');
select public.atualizar_status_mensagem('00000000-0000-0000-0000-00000000c001', 'OUT1', 'entregue');
select is((select status::text from public.mensagens where id = :'env'), 'lida', 'status não regride de lida para entregue');
select public.atualizar_status_mensagem('00000000-0000-0000-0000-00000000c001', 'OUT1', 'falhou');
select is((select status::text from public.mensagens where id = :'env'), 'lida', 'erro não sobrescreve mensagem lida');
select is((select responsavel_id from public.conversas where id = :'r1_conversa_id'), '00000000-0000-0000-0000-0000000000a1'::uuid, 'quem responde vira responsável');

-- 10. Funil: entrada precisa ser normal; excluir etapa com leads exige destino
select throws_ok(
  format('select public.reordenar_etapas(%L, %L, array[%L, %L, %L, %L]::uuid[]); set constraints all immediate', :'conta', :'funil', :'ganho', :'novo', :'atendimento', :'perdido'),
  '23514', null, 'primeira etapa não pode ser ganho');
select throws_ok(
  format('select public.excluir_etapa(%L, %L, null, null)', :'conta', :'novo2'),
  '23503', null, 'excluir etapa com leads sem destino falha');

-- 11. Trigger: update direto do tipo da primeira etapa também é barrado
select throws_ok(
  format($q$update public.etapas set tipo = 'ganho' where id = %L; set constraints all immediate$q$, :'novo'),
  '23514', null, 'primeira etapa não vira ganho por update direto');

-- 12. Excluir etapa movendo leads e renumerando
select id as at2 from public.etapas where funil_id = :'funil2' and posicao = 2 \gset
select lives_ok(format('select public.excluir_etapa(%L, %L, %L, null)', :'conta', :'novo2', :'at2'), 'exclui etapa movendo leads');
select is((select etapa_id from public.leads where id = :'r1_lead_id'), :'at2'::uuid, 'lead movido para o destino');
select is((select posicao from public.etapas where id = :'at2'), 1, 'posições renumeradas');

-- 13. Reordenar válido
select lives_ok(format('select public.reordenar_etapas(%L, %L, array[%L, %L, %L, %L]::uuid[]); set constraints all immediate',
  :'conta', :'funil', :'atendimento', :'novo', :'ganho', :'perdido'), 'reordenação válida');
select is(public.etapa_entrada(:'funil'), :'atendimento'::uuid, 'entrada passa a ser a nova primeira etapa');

-- 14. Eco fromMe antes da confirmação: confirmar_envio funde
select public.registrar_mensagem_enviada(:'conta', :'r1_conversa_id', '00000000-0000-0000-0000-0000000000a1', 'texto', 'eco') as env2 \gset
select public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c001', '5511999990001', null, 'OUT2', true, 'texto', 'eco');
select is((select count(*)::int from public.mensagens where texto = 'eco'), 1, 'eco antes da confirmação já se junta à pendente');
select public.confirmar_envio(:'conta', :'env2', 'OUT2');
select is((select count(*)::int from public.mensagens where texto = 'eco'), 1, 'confirmação remove a cópia do eco');
select is((select status::text from public.mensagens where id = :'env2'), 'enviada', 'mensagem do CRM fica enviada com externo_id');
select public.atualizar_status_mensagem('00000000-0000-0000-0000-00000000c001', 'OUT2', 'falhou');
select is((select status::text from public.mensagens where id = :'env2'), 'falhou', 'erro do WhatsApp marca enviada como falhou');
-- eco depois da confirmação é reconhecido como duplicado
select ok((select duplicada from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c001', '5511999990001', null, 'OUT2', true, 'texto', 'eco')), 'eco tardio é duplicado');

-- 15. Eco de envio sem confirmação (timeout) casa com a pendente
select public.registrar_mensagem_enviada(:'conta', :'r1_conversa_id', '00000000-0000-0000-0000-0000000000a1', 'texto', 'timeout') as env3 \gset
select ok((select duplicada from public.registrar_mensagem_recebida(
  '00000000-0000-0000-0000-00000000c001', '5511999990001', null, 'OUT3', true, 'texto', 'timeout')), 'eco casa com pendente sem externo_id');
select is((select count(*)::int from public.mensagens where texto = 'timeout'), 1, 'sem cópia do eco');
select is((select status::text || ':' || externo_id from public.mensagens where id = :'env3'), 'enviada:OUT3', 'pendente vira enviada com o id do eco');

-- 16. Escrita com conta errada não atravessa contas
select throws_ok(
  format('select public.mover_lead(gen_random_uuid(), %L, %L, %L, null)', :'r1_lead_id', :'novo', 'manual'),
  'P0002', null, 'mover_lead com outra conta falha');

select * from finish();
rollback;
