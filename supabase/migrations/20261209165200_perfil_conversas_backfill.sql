-- Backfills de 20261209145929_perfil_conversas.sql e 20261209154708_responsavel_notas_filtros.sql.
-- Só DML, sem trava de tabela explícita: as linhas são travadas uma a uma pelo update, e leituras continuam.
--
-- Ordem: leads antes das prévias, a mesma do resto do código (lead → conversa → prévia). O arquivo roda numa
-- transação só; travar prévias primeiro e leads depois podia dar deadlock com um webhook que trava o lead e
-- depois espera a prévia.
--
--   * leads.responsavel_id: leads sem atendente principal recebem o responsável da conversa mais recente que tem
--     responsável (regra em preencher_responsavel_dos_leads).
--   * conversa_previas.tipo e aguardando_resposta das prévias que já existem. `set previa = previa` dispara o
--     trigger conversa_previas_tipo (`update of previa` dispara mesmo com o valor igual), que recalcula as duas
--     colunas com um retrato novo do banco. Assim, uma mensagem gravada durante o backfill não é sobrescrita por
--     um valor calculado com o retrato do início do update.
set lock_timeout = '5s';

select public.preencher_responsavel_dos_leads();

update public.conversa_previas set previa = previa;

reset lock_timeout;
