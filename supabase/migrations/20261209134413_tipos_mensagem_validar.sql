-- Valida os checks de mensagens criados "not valid" em 20261209130716_tipos_mensagem.sql.
-- Fica numa migration própria, depois de soltar o access exclusive daquela: "validate constraint" varre a tabela
-- com share update exclusive, que não bloqueia leitura nem escrita de mensagens. Se abortar, basta reaplicar
-- (validar de novo um check já válido não faz nada).
begin;
set local lock_timeout = '5s';

alter table public.mensagens validate constraint mensagens_dados_valido;
alter table public.mensagens validate constraint mensagens_texto_anterior_tamanho;

commit;
