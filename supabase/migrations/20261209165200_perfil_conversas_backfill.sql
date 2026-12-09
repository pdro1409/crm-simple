-- Backfills de 20261209145929_perfil_conversas.sql e 20261209154708_responsavel_notas_filtros.sql.
-- Só DML, sem trava de tabela explícita: as linhas são travadas uma a uma pelo update, e leituras continuam.
-- As colunas e o trigger já existem, então prévia gravada durante este backfill já sai certa pelo trigger;
-- o update daqui chega ao mesmo valor.
--
--   * conversa_previas.tipo e aguardando_resposta das prévias que já existem. Não dispara o trigger
--     conversa_previas_tipo (só dispara com `update of previa`).
--   * leads.responsavel_id: leads sem atendente principal recebem o responsável da conversa mais recente que tem
--     responsável (regra em preencher_responsavel_dos_leads).
set lock_timeout = '5s';

update public.conversa_previas p
   set tipo = (
         select m.tipo
           from public.mensagens m
          where m.conversa_id = p.conversa_id
          order by m.criado_em desc, m.id desc
          limit 1
       ),
       aguardando_resposta = public.conversa_aguardando_resposta(p.conversa_id);

select public.preencher_responsavel_dos_leads();

reset lock_timeout;
