-- Cargos e permissões: policies de storage.objects (segue 20261209000511_cargos.sql).
-- Separada da migration das tabelas para a trava em storage.objects (pedida por drop/create policy) ficar numa
-- transação curta, sem segurar as tabelas do CRM.
begin;
set local lock_timeout = '5s';

-- Mídias das conversas: mesma regra das mensagens (conversa visível e mensagens.ver).
drop policy midias_select on storage.objects;
create policy midias_select on storage.objects for select to authenticated
  using (
    bucket_id = 'midias'
    and (storage.foldername(name))[1] = (select public.minha_conta())::text
    and (select public.tenho_permissao('mensagens.ver'))
    and case
      when (storage.foldername(name))[2] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then public.pode_ver_conversa(((storage.foldername(name))[2])::uuid)
      else false
    end
  );

-- Mídias dos fluxos: automacoes.ver no lugar de sou_admin().
drop policy midias_automacoes_select on storage.objects;
create policy midias_automacoes_select on storage.objects for select to authenticated
  using (
    bucket_id = 'midias'
    and (storage.foldername(name))[1] = (select public.minha_conta())::text
    and (storage.foldername(name))[2] = 'automacoes'
    and (select public.tenho_permissao('automacoes.ver'))
  );

commit;
