-- Importar automações (formato do Atendy e do DataCrazy): grava numa transação só o que a tela de
-- correspondência mandou criar (tags, funis, etapas, grupos de automação) e as automações importadas, sempre
-- como rascunho desligado (status 'rascunho', sem versão publicada).
--
-- A API converte o arquivo, resolve as referências que já existem na conta e manda o grafo de cada automação com
-- marcadores no lugar dos ids que ainda vão nascer aqui: strings "<prefixo><tipo>:<n>" (o prefixo leva um uuid
-- novo a cada importação, então não colide com texto do usuário). Esta função cria os registros, troca cada
-- marcador (o valor JSON inteiro, com as aspas) pelo id criado e confere que nenhum marcador sobrou.
--
-- O nó novo "menu" e as saídas "opcao:<id>" / "nao_entendeu" não pedem mudança no banco: o grafo é jsonb livre,
-- automacao_passos.no_tipo e .saida são text sem check. Duas consequências, aceitas: o envio do menu (e do
-- "Não entendi") abre o passo por automacao_iniciar_envio, que grava no_tipo 'enviar_mensagem', então o histórico
-- mostra esse passo como "enviar mensagem"; e a reivindicação do worker só pula a execução parada esperando a vez
-- do ritmo por conexão quando o nó atual é 'enviar_mensagem'. Parada num menu, ela é reivindicada antes da vez e
-- o motor a reagenda pela reserva de envio (automacao_reservar_envio): uma volta a mais, nenhum envio fora do ritmo.
--
-- Custo: quem limita a importação é a API (arquivo de até 900 KB, 300 referências, 100 registros criados, limite
-- de chamadas por conta). O `set statement_timeout = '15s'` da função não limita a chamada em curso: o relógio é
-- o do comando que chamou a função (no RPC, sob o timeout do papel do PostgREST) e não é rearmado ao entrar nela.
-- Fica pelo padrão das funções pesadas do repo, não como limite da importação.
begin;
set local lock_timeout = '5s';

-- Parâmetros (arrays jsonb; chaves em snake_case):
--   p_tags:       [{ "ref", "nome" }]                         tag com o mesmo nome (sem maiúsculas) é reaproveitada
--   p_funis:      [{ "ref", "nome" }]                         criar_funil (etapas padrão + as importadas)
--   p_etapas:     [{ "ref", "nome", "funil_id"? , "funil_ref"? }]
--                 etapa 'normal' entra antes da primeira ganho/perdido; mesmo nome no funil é reaproveitada
--   p_grupos:     [{ "ref", "nome" }]                         grupo com o mesmo nome é reaproveitado
--   p_automacoes: [{ "nome", "grupo_id"?, "grupo_ref"?, "grafo", "gatilho_tipo", "reentrada", "saida" }]
-- Devolve os ids das automações criadas, na ordem de p_automacoes.
-- Erros: referencia_invalida (22023) se sobrar marcador ou um *_ref não existir.
create or replace function public.importar_automacoes(
  p_conta_id uuid,
  p_usuario_id uuid,
  p_prefixo text,
  p_tags jsonb,
  p_funis jsonb,
  p_etapas jsonb,
  p_grupos jsonb,
  p_automacoes jsonb
)
returns uuid[]
language plpgsql security definer set search_path = '' set statement_timeout = '15s'
as $$
declare
  v_mapa jsonb := '{}'::jsonb;
  v_item jsonb;
  v_id uuid;
  v_funil uuid;
  v_pos integer;
  v_nome text;
  v_txt text;
  v_saida text;
  v_chave text;
  v_valor text;
  v_grupo uuid;
  v_ids uuid[] := '{}';
begin
  if coalesce(length(p_prefixo), 0) < 8 then
    raise exception 'referencia_invalida' using errcode = '22023';
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_tags, '[]'::jsonb)) loop
    v_nome := trim(v_item ->> 'nome');
    v_id := null;
    -- Outra transação pode criar a mesma tag ao mesmo tempo: insere sem erro e, se nada voltou, lê a que existe.
    insert into public.tags (conta_id, nome, cor) values (p_conta_id, v_nome, 'azul')
    on conflict (conta_id, lower(trim(nome))) do nothing
    returning id into v_id;
    if v_id is null then
      select t.id into v_id from public.tags t
       where t.conta_id = p_conta_id and lower(trim(t.nome)) = lower(v_nome);
    end if;
    v_mapa := v_mapa || jsonb_build_object(v_item ->> 'ref', v_id);
  end loop;

  for v_item in select * from jsonb_array_elements(coalesce(p_funis, '[]'::jsonb)) loop
    v_id := public.criar_funil(p_conta_id, v_item ->> 'nome');
    v_mapa := v_mapa || jsonb_build_object(v_item ->> 'ref', v_id);
  end loop;

  for v_item in select * from jsonb_array_elements(coalesce(p_etapas, '[]'::jsonb)) loop
    v_funil := coalesce((v_item ->> 'funil_id')::uuid, (v_mapa ->> (v_item ->> 'funil_ref'))::uuid);
    if v_funil is null or not exists (select 1 from public.funis f where f.id = v_funil and f.conta_id = p_conta_id) then
      raise exception 'referencia_invalida' using errcode = '22023';
    end if;
    -- Trava o funil: duas importações no mesmo funil não disputam a mesma posição.
    perform 1 from public.funis f where f.id = v_funil for no key update;
    v_nome := trim(v_item ->> 'nome');
    v_id := null;
    select e.id into v_id from public.etapas e
     where e.funil_id = v_funil and lower(trim(e.nome)) = lower(v_nome)
     order by e.posicao limit 1;
    if v_id is null then
      select coalesce(min(e.posicao) filter (where e.tipo <> 'normal'), max(e.posicao) + 1, 1) into v_pos
        from public.etapas e where e.funil_id = v_funil;
      -- unique (funil_id, posicao) é deferrable initially deferred: abre o espaço e insere.
      update public.etapas set posicao = posicao + 1 where funil_id = v_funil and posicao >= v_pos;
      insert into public.etapas (conta_id, funil_id, nome, posicao, tipo)
      values (p_conta_id, v_funil, v_nome, v_pos, 'normal')
      returning id into v_id;
    end if;
    v_mapa := v_mapa || jsonb_build_object(v_item ->> 'ref', v_id);
  end loop;

  for v_item in select * from jsonb_array_elements(coalesce(p_grupos, '[]'::jsonb)) loop
    v_nome := trim(v_item ->> 'nome');
    v_id := null;
    insert into public.automacao_grupos (conta_id, nome) values (p_conta_id, v_nome)
    on conflict (conta_id, lower(trim(nome))) do nothing
    returning id into v_id;
    if v_id is null then
      select g.id into v_id from public.automacao_grupos g
       where g.conta_id = p_conta_id and lower(trim(g.nome)) = lower(v_nome);
    end if;
    v_mapa := v_mapa || jsonb_build_object(v_item ->> 'ref', v_id);
  end loop;

  for v_item in select * from jsonb_array_elements(coalesce(p_automacoes, '[]'::jsonb)) loop
    v_txt := (v_item -> 'grafo')::text;
    v_saida := coalesce(v_item -> 'saida', '{}'::jsonb)::text;
    for v_chave, v_valor in select key, value from jsonb_each_text(v_mapa) loop
      v_txt := replace(v_txt, to_jsonb(v_chave)::text, to_jsonb(v_valor)::text);
      v_saida := replace(v_saida, to_jsonb(v_chave)::text, to_jsonb(v_valor)::text);
    end loop;
    -- Sobrou um valor que é marcador (começa com aspas + prefixo): referência sem registro criado.
    if strpos(v_txt, '"' || p_prefixo) > 0 or strpos(v_saida, '"' || p_prefixo) > 0 then
      raise exception 'referencia_invalida' using errcode = '22023';
    end if;

    v_grupo := (v_item ->> 'grupo_id')::uuid;
    -- Grupo existente só da própria conta (como o funil_id das etapas).
    if v_grupo is not null and not exists (
      select 1 from public.automacao_grupos g where g.id = v_grupo and g.conta_id = p_conta_id
    ) then
      raise exception 'grupo_invalido' using errcode = '23503';
    end if;
    if v_item ->> 'grupo_ref' is not null then
      v_grupo := (v_mapa ->> (v_item ->> 'grupo_ref'))::uuid;
      if v_grupo is null then
        raise exception 'referencia_invalida' using errcode = '22023';
      end if;
    end if;

    insert into public.automacoes (conta_id, nome, grupo_id)
    values (p_conta_id, trim(v_item ->> 'nome'), v_grupo)
    returning id into v_id;
    insert into public.automacao_rascunhos (automacao_id, conta_id, grafo, gatilho_tipo, reentrada, saida, atualizado_por)
    values (
      v_id, p_conta_id, v_txt::jsonb,
      (v_item ->> 'gatilho_tipo')::public.automacao_gatilho_tipo,
      (v_item ->> 'reentrada')::public.automacao_reentrada,
      v_saida::jsonb,
      p_usuario_id
    );
    v_ids := v_ids || v_id;
  end loop;

  return v_ids;
end;
$$;

revoke execute on function public.importar_automacoes(uuid, uuid, text, jsonb, jsonb, jsonb, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.importar_automacoes(uuid, uuid, text, jsonb, jsonb, jsonb, jsonb, jsonb) to service_role;

commit;
