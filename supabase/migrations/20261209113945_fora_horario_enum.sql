-- Resposta automática fora do horário comercial: origem nova de mensagem.
-- Fica numa migration própria porque um valor criado por "add value" não pode ser usado na mesma transação em que
-- nasce (mesmo padrão de 20261208161253_automacoes_enums.sql). "add value" só trava o tipo, não as tabelas.
begin;
set local lock_timeout = '5s';

-- Mensagem enviada pela resposta automática fora do horário: não dá a posse da conversa, não zera nao_lidas,
-- não dispara automação e não conta como "atendente respondeu".
alter type public.mensagem_origem add value if not exists 'fora_horario';

commit;
