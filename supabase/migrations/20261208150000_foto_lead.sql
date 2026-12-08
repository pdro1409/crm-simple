-- Foto de perfil do lead, buscada na Evolution pela API (service role).
-- foto_path: caminho no bucket fotos-leads ({conta_id}/{lead_id}.jpg) ou null quando o contato não tem foto.
-- foto_atualizada_em: última tentativa de busca (com ou sem foto). Null = nunca buscou.
-- A coluna entra no Realtime sozinha: leads já está na publicação supabase_realtime.

alter table public.leads
  add column foto_path text,
  add column foto_atualizada_em timestamptz;

-- ---------------------------------------------------------------------------
-- Storage: bucket privado de fotos. Caminho: {conta_id}/{lead_id}.jpg
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos-leads', 'fotos-leads', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy fotos_leads_select on storage.objects for select to authenticated
  using (
    bucket_id = 'fotos-leads'
    and array_length(storage.foldername(name), 1) = 1
    and (storage.foldername(name))[1] = (select public.minha_conta())::text
    and case
      when storage.filename(name) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'
        then public.pode_ver_lead((left(storage.filename(name), 36))::uuid)
      else false
    end
  );
