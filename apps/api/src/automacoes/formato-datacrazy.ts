import { z } from 'zod';
import { MAX_NOS, MAX_OPCOES_MENU, MAX_TEXTO, MAX_TEXTO_OPCAO, noEmCiclo, validarRascunho, type Aresta, type No, type Saida, type TipoNo } from './grafo.js';
import {
  Coletor,
  ErroArquivo,
  MAX_AUTOMACOES_ARQUIVO,
  chaveEtapa,
  type AutomacaoPacote,
  type Pacote,
  type Reentrada,
  type RefPacote,
} from './importacao.js';

/**
 * Arquivo exportado pelo DataCrazy: `{ data: { pipelines: [{ id, name, stages: [{ id, name }] }],
 * automations: [{ name, group, blocks: [{ id, type, presentation: { x, y }, options }] }] } }`.
 *
 * Blocos:
 *  - trigger:   options.triggers[0] (message-received-trigger) → gatilho mensagem_recebida; options.nextBlockId
 *  - condition: options.conditions[0] (conversation-has-attendant-condition) → condicao tem_responsavel;
 *               trueNextBlockId → sim, falseNextBlockId → nao
 *  - action:    options.actions[] → uma sequência de nós (change-conversation-attendant-action → definir_responsavel,
 *               create-business-action → mover_etapa); o resto é ignorado e vira aviso; options.nextBlockId.
 *               Não há nó "criar negócio": `mover_etapa` move o negócio aberto do lead naquele funil ou, se não
 *               houver, cria um na etapa (automacao_mover_etapa), o que mais se aproxima de "criar negócio na etapa X".
 *  - chat:      options.messages[] (send-text-message) → enviar_mensagem; com botões → menu, cada botão uma opção
 *               ligada ao nextBlockId do botão; options.nextBlockId depois da última mensagem
 * Bloco sem nenhum nó equivalente é atravessado: quem apontava para ele passa a apontar para o próximo.
 */

const esquemaBloco = z.object({
  id: z.string().min(1).max(100),
  type: z.string().max(60),
  presentation: z.object({ x: z.number().optional(), y: z.number().optional() }).nullish(),
  options: z.record(z.string(), z.unknown()).nullish(),
});

export const esquemaArquivoDataCrazy = z.object({
  data: z.object({
    pipelines: z
      .array(
        z.object({
          id: z.string(),
          name: z.string(),
          stages: z.array(z.object({ id: z.string(), name: z.string() })).nullish(),
        }),
      )
      .max(500)
      .nullish(),
    automations: z
      .array(
        z.object({
          name: z.string().nullish(),
          group: z.string().nullish(),
          blocks: z.array(esquemaBloco).max(2000),
        }),
      )
      .min(1, 'O arquivo não tem automações.')
      .max(MAX_AUTOMACOES_ARQUIVO, `O arquivo passa de ${MAX_AUTOMACOES_ARQUIVO} automações.`),
  }),
});

/** O JSON parece uma exportação do DataCrazy? (decide o formato antes de validar). */
export function pareceDataCrazy(dados: unknown): boolean {
  const d = (dados as { data?: { automations?: unknown } } | null)?.data;
  return !!d && typeof d === 'object' && Array.isArray(d.automations);
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Rótulo do que foi ignorado, para o aviso. */
function rotuloIgnorado(nome: string): string {
  if (nome === 'create-lead-action') return 'Criar lead';
  if (/department/i.test(nome)) return 'Departamento';
  if (/loss-reason|lost-reason|loss_reason/i.test(nome)) return 'Motivo de perda';
  return `"${nome || 'sem nome'}"`;
}

const ESPACO_Y = 140;

export function lerDataCrazy(dados: unknown): Pacote {
  const arq = esquemaArquivoDataCrazy.safeParse(dados);
  if (!arq.success) {
    const m = arq.error.issues
      .slice(0, 3)
      .map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message))
      .join('; ')
      .replace(/\.$/, '');
    throw new ErroArquivo(`Arquivo do DataCrazy inválido: ${m}.`);
  }

  // Etapas pelo id: da lista de funis do arquivo; na falta, das resolvedReferences da própria ação.
  const etapas = new Map<string, { funil: string; etapa: string }>();
  for (const p of arq.data.data.pipelines ?? []) {
    for (const s of p.stages ?? []) etapas.set(s.id, { funil: p.name, etapa: s.name });
  }

  const coletor = new Coletor();
  const automacoes = arq.data.data.automations.map((a, i): AutomacaoPacote => {
    const nome = (a.name ?? '').trim().slice(0, 120) || `Automação importada ${i + 1}`;
    const nos: No[] = [];
    const refs: RefPacote[] = [];
    const pendentes: { origem: string; saida: Saida; bloco: string }[] = [];
    const entrada = new Map<string, string>();
    const atravessa = new Map<string, string>();
    let reentrada: Reentrada = 'apos_terminar';
    let temGatilho = false;
    let seq = 0;

    const novoNo = (tipo: TipoNo, config: Obj, base: { x: number; y: number }, ordem: number): No => {
      const no: No = {
        id: tipo === 'gatilho' ? 'gatilho' : `${tipo.replace(/_/g, '-')}-${++seq}`,
        tipo,
        config,
        posicao: { x: Math.round(base.x), y: Math.round(base.y + ordem * ESPACO_Y) },
      };
      nos.push(no);
      return no;
    };
    const ligar = (origem: string, saida: Saida, bloco: unknown) => {
      const b = str(bloco);
      if (b) pendentes.push({ origem, saida, bloco: b });
    };
    const refMembro = (no: No, id: string) =>
      refs.push({
        no: no.id,
        campo: 'usuarioId',
        chave: coletor.ref({ chave: `membro:dc:${id}`, tipo: 'membro', nome: `Atendente do DataCrazy (${id.slice(0, 8)})` }),
      });

    for (const b of a.blocks) {
      const o = obj(b.options);
      const pos = { x: b.presentation?.x ?? 0, y: b.presentation?.y ?? 0 };
      /** Encadeia os nós do bloco pela saída padrao; devolve o último. */
      const cadeia: No[] = [];
      const anexar = (no: No) => {
        const ant = cadeia[cadeia.length - 1];
        if (ant) ligar(ant.id, 'padrao', `#no:${no.id}`);
        cadeia.push(no);
      };

      if (b.type === 'trigger') {
        const triggers = lista(o.triggers).map(obj);
        if (temGatilho) {
          coletor.aviso('Gatilho a mais (o Atendy usa um por automação): ignorado');
          continue;
        }
        temGatilho = true;
        if (triggers.length > 1) coletor.aviso('Só o primeiro gatilho do bloco foi usado');
        const t = triggers[0] ?? {};
        const to = obj(t.options);
        let config: Obj;
        if (str(t.name) === 'message-received-trigger') {
          config = { tipo: 'mensagem_recebida' };
          const palavras = lista(to.keywords).map(str).map((s) => s.trim()).filter(Boolean);
          if (palavras.length > 0) config.palavraChave = palavras[0]!.slice(0, 100);
          if (palavras.length > 1) coletor.aviso('Só a primeira palavra-chave do gatilho foi usada');
          if (palavras.length > 0 && to.type && to.type !== 'contains') coletor.aviso('Palavra-chave do gatilho passou a valer como "contém"');
          if (to.listenGroup === true) coletor.aviso('Gatilho em grupos do WhatsApp: ignorado');
          const sessao = str(to.initializeSession);
          if (sessao && sessao !== 'only-if-finished') coletor.aviso(`Reentrada "${sessao}" virou "Depois de terminar"`);
          reentrada = 'apos_terminar';
        } else {
          config = { tipo: 'manual' };
          coletor.aviso(`Gatilho ${rotuloIgnorado(str(t.name))} sem equivalente: virou Disparo manual`);
        }
        const no = novoNo('gatilho', config, pos, 0);
        const instancia = str(to.instanceId).trim();
        if (instancia && config.tipo === 'mensagem_recebida') {
          refs.push({
            no: no.id,
            campo: 'conexaoId',
            chave: coletor.ref({ chave: `conexao:dc:${instancia}`, tipo: 'conexao', nome: `Conexão do DataCrazy (${instancia.slice(-6)})` }),
          });
        }
        entrada.set(b.id, no.id);
        ligar(no.id, 'padrao', o.nextBlockId);
        continue;
      }

      if (b.type === 'condition') {
        const conds = lista(o.conditions).map(obj);
        if (conds.length > 1) coletor.aviso('Condição com mais de um teste: só o primeiro foi usado');
        const c = conds[0] ?? {};
        let config: Obj = {};
        if (str(c.name) === 'conversation-has-attendant-condition') {
          config = { teste: 'tem_responsavel' };
          if (lista(obj(c.options).attendantIds).length > 0) coletor.aviso('Condição por atendente específico virou "Tem responsável"');
        } else {
          coletor.aviso(`Condição ${rotuloIgnorado(str(c.name))} sem equivalente: escolha o teste no editor`);
        }
        const no = novoNo('condicao', config, pos, 0);
        entrada.set(b.id, no.id);
        ligar(no.id, 'sim', o.trueNextBlockId);
        ligar(no.id, 'nao', o.falseNextBlockId);
        continue;
      }

      if (b.type === 'action') {
        for (const ac of lista(o.actions).map(obj)) {
          const nomeAc = str(ac.name);
          const ao = obj(ac.options);
          if (nomeAc === 'change-conversation-attendant-action') {
            const no = novoNo('definir_responsavel', { soSemResponsavel: false }, pos, cadeia.length);
            const id = str(ao.attendantId).trim();
            if (id) refMembro(no, id);
            anexar(no);
          } else if (nomeAc === 'create-business-action') {
            const no = novoNo('mover_etapa', {}, pos, cadeia.length);
            const stageId = str(ao.stageId);
            const resolvida = lista(obj(ao.resolvedReferences).stages)
              .map(obj)
              .find((s) => str(s.id) === stageId);
            const etapa =
              etapas.get(stageId) ??
              (resolvida && str(resolvida.name) && str(resolvida.pipelineName)
                ? { funil: str(resolvida.pipelineName), etapa: str(resolvida.name) }
                : null);
            if (etapa) {
              refs.push({
                no: no.id,
                campo: 'etapaId',
                chave: coletor.ref({ chave: chaveEtapa(etapa.funil, etapa.etapa), tipo: 'etapa', nome: etapa.etapa, funil: etapa.funil }),
              });
            } else {
              coletor.aviso('Etapa do negócio não encontrada no arquivo: escolha no editor');
            }
            anexar(no);
          } else {
            coletor.aviso(`${rotuloIgnorado(nomeAc)}: sem equivalente, ignorado`);
          }
        }
      } else if (b.type === 'chat') {
        let menuCriado = false;
        for (const m of lista(o.messages).map(obj)) {
          if (menuCriado) {
            coletor.aviso('Mensagem depois de um menu no mesmo bloco: ignorada');
            continue;
          }
          const nomeM = str(m.name);
          const mo = obj(m.options);
          const texto = str(mo.text).slice(0, MAX_TEXTO);
          const botoes = lista(mo.buttons).map(obj).filter((x) => str(x.text).trim());
          if (nomeM === 'send-text-message' && botoes.length > 0) {
            if (botoes.length > MAX_OPCOES_MENU) coletor.aviso(`Menu com mais de ${MAX_OPCOES_MENU} botões: só os primeiros ${MAX_OPCOES_MENU} foram usados`);
            const usados = botoes.slice(0, MAX_OPCOES_MENU);
            const opcoes = usados.map((x, n) => ({ id: `o${n + 1}`, texto: str(x.text).trim().slice(0, MAX_TEXTO_OPCAO) }));
            const no = novoNo('menu', { texto, opcoes, quantidade: 1, unidade: 'dias', soHorarioComercial: false }, pos, cadeia.length);
            anexar(no);
            usados.forEach((x, n) => ligar(no.id, `opcao:o${n + 1}`, x.nextBlockId));
            menuCriado = true;
          } else if (nomeM === 'send-text-message') {
            anexar(novoNo('enviar_mensagem', { tipo: 'texto', texto, soHorarioComercial: false }, pos, cadeia.length));
          } else if (/image/i.test(nomeM) || /file|document/i.test(nomeM)) {
            const tipo = /image/i.test(nomeM) ? 'imagem' : 'documento';
            const arquivo = str(mo.fileName ?? mo.name).trim().slice(0, 200) || (tipo === 'imagem' ? 'imagem' : 'documento');
            anexar(
              novoNo('enviar_mensagem', { tipo, texto: texto || null, midia: null, arquivoFaltando: arquivo, soHorarioComercial: false }, pos, cadeia.length),
            );
          } else {
            coletor.aviso(`Mensagem ${rotuloIgnorado(nomeM)}: sem equivalente, ignorada`);
          }
        }
      } else {
        coletor.aviso(`Bloco "${b.type}": sem equivalente, ignorado`);
      }

      const primeiro = cadeia[0];
      const ultimo = cadeia[cadeia.length - 1];
      if (!primeiro || !ultimo) {
        // Sem nós: quem chega neste bloco segue direto para o próximo.
        const prox = str(o.nextBlockId);
        if (prox) atravessa.set(b.id, prox);
        continue;
      }
      entrada.set(b.id, primeiro.id);
      // Depois do menu, a saída do bloco (se houver) vale para "Não entendeu / não respondeu".
      ligar(ultimo.id, ultimo.tipo === 'menu' ? 'nao_entendeu' : 'padrao', o.nextBlockId);
    }

    if (!temGatilho) {
      coletor.aviso('Automação sem gatilho: virou Disparo manual');
      novoNo('gatilho', { tipo: 'manual' }, { x: 0, y: 0 }, 0);
    }

    // Destino de um bloco, atravessando os blocos sem nós (com proteção contra laço).
    const destino = (bloco: string): string | null => {
      const vistos = new Set<string>();
      let atual: string | undefined = bloco;
      while (atual && !vistos.has(atual)) {
        if (atual.startsWith('#no:')) return atual.slice(4);
        const no = entrada.get(atual);
        if (no) return no;
        vistos.add(atual);
        atual = atravessa.get(atual);
      }
      return null;
    };
    const arestas: Aresta[] = [];
    const usadas = new Set<string>();
    for (const p of pendentes) {
      const d = destino(p.bloco);
      if (!d || d === 'gatilho' || d === p.origem || usadas.has(`${p.origem}\u0000${p.saida}`)) continue;
      usadas.add(`${p.origem}\u0000${p.saida}`);
      arestas.push({ id: `a-${arestas.length + 1}`, origem: p.origem, saida: p.saida, destino: d });
    }

    const grafo = { nos, arestas };
    if (nos.length > MAX_NOS) throw new ErroArquivo(`O fluxo de "${nome}" passa do limite de ${MAX_NOS} passos.`);
    const forma = validarRascunho(grafo);
    if (!forma.grafo) throw new ErroArquivo(`O fluxo de "${nome}" não pôde ser convertido: ${forma.erros.map((e) => e.mensagem).join(' ')}`);
    // O DataCrazy aceita voltar para um bloco anterior; aqui isso impede publicar até a ligação ser trocada.
    const filhos = new Map<string, string[]>();
    for (const e of arestas) filhos.set(e.origem, [...(filhos.get(e.origem) ?? []), e.destino]);
    if (noEmCiclo(nos.map((n) => n.id), filhos)) {
      coletor.aviso(`"${nome}" volta para um passo anterior (ciclo): troque essa ligação no editor antes de publicar`);
    }

    return {
      nome,
      grupo: (a.group ?? '').trim().slice(0, 60) || null,
      reentrada,
      saida: {},
      grafo: forma.grafo,
      refs,
    };
  });

  return { formato: 'datacrazy', automacoes, referencias: [...coletor.itens.values()], avisos: coletor.avisos() };
}
