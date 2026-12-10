-- Negócios: bucket e policy de storage.objects (segue 20261209230000_negocios.sql).
-- Separada da migration das tabelas para a trava em storage.objects ficar numa transação curta, como em
-- 20261209000512_cargos_storage.sql.
-- Caminho: {conta_id}/{negocio_id}/{arquivo}. Bucket privado, 20 MB, PDF, imagens (jpg, png, webp), Word, Excel e
-- texto. Escrita só pela API (service role); leitura (URL assinada) para quem vê o negócio.
begin;
set local lock_timeout = '5s';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('negocios', 'negocios', false, 20971520, array[
  'application/pdf',
  'image/jpeg', 'image/png', 'image/webp',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain'
])
on conflict (id) do nothing;

-- Negócio visível: a RLS de negocios (conta e lead visível) decide.
create policy negocios_arquivos_select on storage.objects for select to authenticated
  using (
    bucket_id = 'negocios'
    and (storage.foldername(name))[1] = (select public.minha_conta())::text
    and case
      when (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then ((storage.foldername(name))[2])::uuid in (select n.id from public.negocios n)
      else false
    end
  );

commit;
