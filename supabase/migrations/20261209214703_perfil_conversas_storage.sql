-- Perfil do atendente e conversas mais visuais: storage (segue 20261209214702_perfil_conversas.sql).
-- Separada para a trava em storage.objects (pedida por drop/create policy) ficar numa transação curta.
--
--   * Bucket privado `avatares`: fotos dos atendentes, WebP 256×256 gerado pela API.
--     Caminho {conta}/avatares/{usuario}-{versao}.webp (a versão no nome evita cache velho no navegador).
--     Leitura: qualquer membro da conta. Escrita: só a service role (sem policy de insert/update/delete).
--   * fotos-leads: a foto do lead passa a ser WebP 256 px em {conta}/leads/{lead}.webp. O caminho antigo
--     {conta}/{lead}.jpg continua legível até a próxima busca (no máximo 24 h depois da próxima mensagem do lead),
--     que grava o caminho novo e apaga o antigo. A regra de leitura não muda: membro da conta que vê o lead.
begin;
set local lock_timeout = '5s';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatares', 'avatares', false, 524288, array['image/webp'])
on conflict (id) do nothing;

create policy avatares_select on storage.objects for select to authenticated
  using (
    bucket_id = 'avatares'
    and array_length(storage.foldername(name), 1) = 2
    and (storage.foldername(name))[1] = (select public.minha_conta())::text
    and (storage.foldername(name))[2] = 'avatares'
  );

drop policy fotos_leads_select on storage.objects;
create policy fotos_leads_select on storage.objects for select to authenticated
  using (
    bucket_id = 'fotos-leads'
    and (storage.foldername(name))[1] = (select public.minha_conta())::text
    and case
      -- {conta}/leads/{lead}.webp (atual)
      when array_length(storage.foldername(name), 1) = 2
        and (storage.foldername(name))[2] = 'leads'
        and storage.filename(name) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$'
        then public.pode_ver_lead((left(storage.filename(name), 36))::uuid)
      -- {conta}/{lead}.jpg (antes desta migration)
      when array_length(storage.foldername(name), 1) = 1
        and storage.filename(name) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
        then public.pode_ver_lead((left(storage.filename(name), 36))::uuid)
      else false
    end
  );

commit;
