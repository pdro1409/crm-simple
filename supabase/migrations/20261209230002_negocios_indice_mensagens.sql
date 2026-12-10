-- Negócios: índice de mensagens por conta e data para o dashboard (filtro m.conta_id + período em criado_em).
-- Separado de 20261209230000_negocios.sql para não segurar o lock de mensagens junto com o resto da expansão.
-- Transação curta (padrão do mensagens_figurinhas_idx em 20261209130716_tipos_mensagem.sql): o create index trava
-- escrita em mensagens enquanto constrói; se não conseguir a trava em 5 s, aborta e basta reaplicar.
begin;
set local lock_timeout = '5s';
create index if not exists mensagens_conta_criado_idx on public.mensagens (conta_id, criado_em);
commit;
