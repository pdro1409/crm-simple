-- Figurinhas favoritas: policy de storage.objects (segue 20261209130716_tipos_mensagem.sql).
-- Separada da migration das tabelas para a trava em storage.objects ficar numa transação curta, como em
-- 20261209000512_cargos_storage.sql.
-- Caminho: {conta_id}/figurinhas/{sha256}.webp. A favorita é da empresa (não de uma conversa): quem tem
-- mensagens.ver na conta lê. Escrita só pela API (service role).
begin;
set local lock_timeout = '5s';

create policy midias_figurinhas_select on storage.objects for select to authenticated
  using (
    bucket_id = 'midias'
    and (storage.foldername(name))[1] = (select public.minha_conta())::text
    and (storage.foldername(name))[2] = 'figurinhas'
    and (select public.tenho_permissao('mensagens.ver'))
  );

commit;
