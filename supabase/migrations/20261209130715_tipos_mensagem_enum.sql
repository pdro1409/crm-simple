-- Tipos de mensagem novos (figurinha, localização, contato, enquete, visualização única e chamada perdida).
-- Fica numa migration própria porque um valor criado por "add value" não pode ser usado na mesma transação em que
-- nasce (mesmo padrão de 20261209113945_fora_horario_enum.sql). "add value" só trava o tipo, não as tabelas.
begin;
set local lock_timeout = '5s';

alter type public.mensagem_tipo add value if not exists 'figurinha';
alter type public.mensagem_tipo add value if not exists 'localizacao';
alter type public.mensagem_tipo add value if not exists 'contato';
alter type public.mensagem_tipo add value if not exists 'enquete';
alter type public.mensagem_tipo add value if not exists 'visualizacao_unica';
alter type public.mensagem_tipo add value if not exists 'chamada';

commit;
