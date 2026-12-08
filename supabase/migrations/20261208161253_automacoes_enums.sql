-- Automações: novos valores de enums já existentes.
-- Fica numa migration própria porque um valor criado por "add value" não pode ser usado
-- na mesma transação em que nasce.
-- Transação explícita com lock_timeout, como as outras migrations: "add value" só trava o tipo (não as tabelas
-- que o usam), então não precisa de lock table.
begin;
set local lock_timeout = '5s';

-- Movimento de etapa feito por um nó "mover_etapa" de uma automação.
alter type public.movimento_motivo add value if not exists 'automacao';

-- Mensagem enviada por uma automação (não dá a posse da conversa nem zera nao_lidas).
alter type public.mensagem_origem add value if not exists 'automacao';

commit;
