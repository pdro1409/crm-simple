-- Redesign do funil (docs/plano-redesign-funis.md, seção 1): índices do quadro em leads.
-- Ordenação por criação e por nome dentro da etapa (e intervalo por criado_em).
--
-- Separada de 20261209172819_redesign_funis.sql para travar só leads: create index pega share lock na tabela
-- e não disputa funis/etapas com o webhook.
begin;
set local lock_timeout = '5s';
lock table public.leads in share mode;

create index leads_etapa_criado_idx on public.leads (etapa_id, criado_em desc);
create index leads_etapa_nome_idx on public.leads (etapa_id, nome);

commit;
