-- Perfil do atendente e conversas mais visuais.
--
--   * membros.foto_path: foto do atendente no bucket privado `avatares` ({conta}/avatares/{usuario}-{versao}.webp).
--     Gravada só pela API (service role), depois de recortar e converter com sharp. Leitura: qualquer membro da
--     conta (policy na migration de storage, logo depois desta).
--   * conversa_previas.tipo: tipo da última mensagem da conversa, para o ícone da lista. Preenchido por trigger
--     sempre que a prévia muda (as funções que gravam a prévia não mudam).
--   * cancelar_troca_email(usuario): desfaz a troca de e-mail pendente no Auth (só service role). O Auth não tem
--     rota para isso: o link enviado ao endereço novo deixa de valer.
--   * Trigger em auth.users: quando o e-mail de acesso muda (troca confirmada), membros.email acompanha.
--
-- Travas: `add column` pede access exclusive em conversa_previas e membros; a transação fica só com DDL para a
-- trava durar pouco (o preenchimento de conversa_previas.tipo das prévias que já existem é DML e fica na migration
-- 20261209165200, sem trava de tabela). Ordem fixa, a mesma das outras migrations (lead → conversa → prévia → membros).
-- lock_timeout curto para não enfileirar leituras atrás da migration se alguma transação longa segurar a tabela.
begin;
set local lock_timeout = '5s';
lock table public.conversa_previas in access exclusive mode;
lock table public.membros in access exclusive mode;

-- ---------------------------------------------------------------------------
-- Foto do atendente
-- ---------------------------------------------------------------------------
alter table public.membros
  add column foto_path text,
  add constraint membros_foto_path_formato check (
    foto_path is null
    or (
      foto_path ~ '^[0-9a-f-]{36}/avatares/[0-9a-f-]{36}-[0-9a-f]{12}\.webp$'
      and foto_path like conta_id::text || '/avatares/' || usuario_id::text || '-%'
    )
  );

comment on column public.membros.foto_path is
  'Foto do atendente no bucket avatares ({conta}/avatares/{usuario}-{versao}.webp). Null = iniciais. Só a API grava.';

-- ---------------------------------------------------------------------------
-- Tipo da última mensagem (ícone na lista de conversas)
-- ---------------------------------------------------------------------------
alter table public.conversa_previas add column tipo public.mensagem_tipo;

comment on column public.conversa_previas.tipo is
  'Tipo da mensagem mais recente da conversa (preenchido pelo trigger conversa_previas_tipo).';

-- A prévia só é trocada pela mensagem mais recente da conversa (ou pela edição/apagamento dela), dentro da mesma
-- transação que gravou a mensagem: a mais recente por criado_em é a dona da prévia. Usa mensagens_conversa_idx.
create or replace function public.conversa_previa_tipo()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select m.tipo into new.tipo
    from public.mensagens m
   where m.conversa_id = new.conversa_id
   order by m.criado_em desc, m.id desc
   limit 1;
  return new;
end;
$$;

revoke all on function public.conversa_previa_tipo() from public, anon, authenticated;

create trigger conversa_previas_tipo
  before insert or update of previa on public.conversa_previas
  for each row execute function public.conversa_previa_tipo();

-- Prévias que já existem: preenchidas na migration 20261209165200 (DML, sem trava de tabela).

-- ---------------------------------------------------------------------------
-- Troca de e-mail: cancelar a pendente
-- ---------------------------------------------------------------------------
-- O front pede a troca pelo próprio Auth (`updateUser({ email })`): o Supabase manda o link ao endereço novo (e ao
-- atual, com "Secure email change") e o login continua com o e-mail antigo até a confirmação. Cancelar limpa os
-- campos da troca e os tokens: o link enviado deixa de valer. O Auth lê essas colunas como texto, então ficam ''
-- (não null). Devolve true se havia troca pendente.
-- Atenção: depende do esquema interno do GoTrue (colunas email_change* de auth.users e a tabela auth.one_time_tokens),
-- que não é API pública e pode mudar numa atualização do Supabase Auth. Depois de atualizar o Auth, rode o pgTAP
-- (perfil_conversas_test.sql) e o teste da rota DELETE /api/eu/email-pendente; se quebrar, ajuste em migration nova.
create or replace function public.cancelar_troca_email(p_usuario_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tinha boolean := false;
begin
  update auth.users
     set email_change = '',
         email_change_token_new = '',
         email_change_token_current = '',
         email_change_confirm_status = 0,
         email_change_sent_at = null
   where id = p_usuario_id
     and coalesce(email_change, '') <> ''
  returning true into v_tinha;

  delete from auth.one_time_tokens
   where user_id = p_usuario_id
     and token_type in ('email_change_token_new', 'email_change_token_current');

  return coalesce(v_tinha, false);
end;
$$;

revoke all on function public.cancelar_troca_email(uuid) from public, anon, authenticated;
grant execute on function public.cancelar_troca_email(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- E-mail confirmado: membros.email acompanha o Auth
-- ---------------------------------------------------------------------------
-- membros.email é usado pela API (convite repetido, lista de usuários). Sem isto, ficaria com o endereço antigo
-- depois da troca confirmada.
create or replace function public.sincronizar_email_membro()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is not null and new.email <> '' then
    update public.membros
       set email = lower(new.email)
     where usuario_id = new.id
       and email is distinct from lower(new.email);
  end if;
  return null;
end;
$$;

revoke all on function public.sincronizar_email_membro() from public, anon, authenticated;

create trigger membros_email_sincronizado
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function public.sincronizar_email_membro();

commit;
