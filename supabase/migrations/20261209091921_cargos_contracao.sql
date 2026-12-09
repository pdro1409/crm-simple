-- Contração da frente de cargos (expand/contract).
-- A migration 20261209000511_cargos.sql manteve as colunas da época do papel para a API e o web antigos
-- não quebrarem durante o deploy. Com a API e o web novos no ar, nada mais lê essas colunas:
--   membros.papel e o tipo papel_membro;
--   usuario_conexoes.ver_todas / iniciar_conversa / transferir (viraram chaves do cargo);
--   conversas.ultima_mensagem_previa (a prévia mora em conversa_previas);
--   o trigger membros_cargo_por_papel (preenchia cargo_id a partir de papel na janela de deploy).
-- Transação explícita com travas antes do DDL, na ordem da aplicação.
begin;
set local lock_timeout = '5s';
lock table public.conversas, public.membros, public.usuario_conexoes in access exclusive mode;

drop trigger membros_cargo_por_papel on public.membros;
drop function public.membros_cargo_por_papel();

-- criar_conta deixa de gravar papel (mesmo corpo de 20261209000511_cargos.sql, sem a coluna).
create or replace function public.criar_conta(p_usuario_id uuid, p_email text, p_nome_conta text, p_nome text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_conta uuid;
  v_admin uuid;
begin
  insert into public.contas (nome) values (trim(p_nome_conta)) returning id into v_conta;
  v_admin := public.criar_cargos_padrao(v_conta);
  insert into public.membros (conta_id, usuario_id, cargo_id, nome, email)
    values (v_conta, p_usuario_id, v_admin, trim(p_nome), p_email);
  perform public.criar_funil(v_conta, 'Atendimento');
  return v_conta;
end;
$$;

alter table public.membros drop column papel;
drop type public.papel_membro;
alter table public.usuario_conexoes
  drop column ver_todas,
  drop column iniciar_conversa,
  drop column transferir;
alter table public.conversas drop column ultima_mensagem_previa;

commit;
