import { Router } from 'express';
import { z } from 'zod';
import { exigirAdmin, membroDe } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok, talvez } from '../db/cliente.js';
import {
  alcanceFunis,
  alcanceLeads,
  esquemaAlcanceFunis,
  esquemaAlcanceLeads,
  type AlcanceFunis,
  type AlcanceLeads,
} from '../alcance.js';
import { ErroApi, conflito, naoEncontrado } from '../erros.js';
import { CHAVES, ehChave, validarChaves, type Chave } from '../permissoes.js';
import { esquemaUuid, idDe, texto, validar } from '../validacao.js';

const NOME_MAX = 60;
const chaves = z.array(z.string()).max(100);
const corpoCriar = z.object({
  nome: texto(NOME_MAX),
  chaves,
  alcanceFunis: esquemaAlcanceFunis.default('todos'),
  alcanceLeads: esquemaAlcanceLeads.default('todos'),
});
const corpoEditar = z.object({
  nome: texto(NOME_MAX).optional(),
  chaves: chaves.optional(),
  alcanceFunis: esquemaAlcanceFunis.optional(),
  alcanceLeads: esquemaAlcanceLeads.optional(),
});
const corpoExcluir = z.object({ substitutoId: esquemaUuid.nullish() });

const DUPLICADO = { '23505': 'Já existe um cargo com esse nome.' };

export interface CargoResposta {
  id: string;
  nome: string;
  sistema: boolean;
  acessoTotal: boolean;
  /** Chaves do cargo, na ordem do catálogo. Acesso total: todas. */
  chaves: Chave[];
  /** Funis que o cargo vê: todos ou só os em que a pessoa está. Acesso total: sempre todos. */
  alcanceFunis: AlcanceFunis;
  /** Leads da listagem: todos, os dos funis do alcance ou só os de que é o atendente principal. */
  alcanceLeads: AlcanceLeads;
  membros: number;
  criadoEm: string;
  atualizadoEm: string;
}

const SELECAO =
  'id, nome, sistema, acesso_total, alcance_funis, alcance_leads, criado_em, atualizado_em, cargo_permissoes(chave)';

export function rotasCargos(deps: Deps): Router {
  const r = Router();
  r.use('/cargos', exigirAdmin);

  /** Cargos da conta (Administrador primeiro, depois por nome), com as chaves e a contagem de membros. */
  async function listar(contaId: string, id?: string): Promise<CargoResposta[]> {
    let q = deps.supabase.from('cargos').select(SELECAO).eq('conta_id', contaId);
    if (id) q = q.eq('id', id);
    const cargos = ok(await q);
    let membros = deps.supabase.from('membros').select('cargo_id').eq('conta_id', contaId);
    if (id) membros = membros.eq('cargo_id', id);
    const contagem = new Map<string, number>();
    for (const m of ok(await membros)) contagem.set(m.cargo_id, (contagem.get(m.cargo_id) ?? 0) + 1);
    return cargos
      .map((c) => {
        const deles = new Set(c.cargo_permissoes.map((p) => p.chave).filter(ehChave));
        return {
          id: c.id,
          nome: c.nome,
          sistema: c.sistema,
          acessoTotal: c.acesso_total,
          chaves: c.acesso_total ? [...CHAVES] : CHAVES.filter((k) => deles.has(k)),
          alcanceFunis: c.acesso_total ? 'todos' : alcanceFunis(c.alcance_funis),
          alcanceLeads: c.acesso_total ? 'todos' : alcanceLeads(c.alcance_leads),
          membros: contagem.get(c.id) ?? 0,
          criadoEm: c.criado_em,
          atualizadoEm: c.atualizado_em,
        };
      })
      .sort((a, b) => Number(b.sistema) - Number(a.sistema) || a.nome.localeCompare(b.nome, 'pt-BR'));
  }

  async function umCargo(contaId: string, id: string): Promise<CargoResposta> {
    const [cargo] = await listar(contaId, id);
    if (!cargo) throw naoEncontrado('Cargo não encontrado.');
    return cargo;
  }

  interface Alcances {
    alcanceFunis: AlcanceFunis;
    alcanceLeads: AlcanceLeads;
  }

  async function salvar(
    contaId: string,
    cargoId: string | null,
    nome: string,
    lista: Chave[],
    alcance: Alcances,
  ): Promise<string> {
    return ok(
      await deps.supabase.rpc('salvar_cargo', {
        p_conta_id: contaId,
        p_cargo_id: cargoId as string,
        p_nome: nome,
        p_chaves: lista,
        p_alcance_funis: alcance.alcanceFunis,
        p_alcance_leads: alcance.alcanceLeads,
      }),
      DUPLICADO,
    );
  }

  r.get('/cargos', async (_req, res) => {
    res.json(await listar(membroDe(res).contaId));
  });

  r.post('/cargos', async (req, res) => {
    const membro = membroDe(res);
    const corpo = validar(corpoCriar, req.body);
    const id = await salvar(membro.contaId, null, corpo.nome, validarChaves(corpo.chaves), corpo);
    res.status(201).json(await umCargo(membro.contaId, id));
  });

  /** Edita nome, chaves (a lista substitui as chaves) e/ou alcance. O Administrador não se edita (409). */
  r.patch('/cargos/:id', async (req, res) => {
    const membro = membroDe(res);
    const atual = await umCargo(membro.contaId, idDe(req));
    if (atual.sistema) throw conflito('cargo_sistema', 'O cargo Administrador não pode ser alterado nem excluído.');
    const corpo = validar(corpoEditar, req.body);
    const lista = corpo.chaves !== undefined ? validarChaves(corpo.chaves) : atual.chaves;
    await salvar(membro.contaId, atual.id, corpo.nome ?? atual.nome, lista, {
      alcanceFunis: corpo.alcanceFunis ?? atual.alcanceFunis,
      alcanceLeads: corpo.alcanceLeads ?? atual.alcanceLeads,
    });
    res.json(await umCargo(membro.contaId, atual.id));
  });

  /** Copia nome, chaves e alcance: "<nome> (cópia)", ou "(cópia 2)", "(cópia 3)"… até achar um nome livre. */
  r.post('/cargos/:id/duplicar', async (req, res) => {
    const membro = membroDe(res);
    const origem = await umCargo(membro.contaId, idDe(req));
    if (origem.sistema) throw conflito('cargo_sistema', 'O cargo Administrador não pode ser duplicado.');
    for (let tentativa = 0; ; tentativa++) {
      const nomes = ok(await deps.supabase.from('cargos').select('nome').eq('conta_id', membro.contaId));
      const nome = nomeDeCopia(
        origem.nome,
        new Set(nomes.map((n) => n.nome.trim().toLowerCase())),
      );
      try {
        const id = await salvar(membro.contaId, null, nome, origem.chaves, origem);
        res.status(201).json(await umCargo(membro.contaId, id));
        return;
      } catch (e) {
        // Corrida: outro cargo pegou o nome entre a leitura e o insert.
        if (tentativa < 3 && e instanceof ErroApi && e.codigo === 'duplicado') continue;
        throw e;
      }
    }
  });

  /**
   * Apaga um cargo. Com membros, exige `substitutoId` (outro cargo da conta): os membros vão para ele na
   * mesma transação. Devolve quantos membros foram movidos.
   */
  r.delete('/cargos/:id', async (req, res) => {
    const membro = membroDe(res);
    const cargoId = idDe(req);
    const { substitutoId } = validar(corpoExcluir, req.body);
    const existe = talvez(
      await deps.supabase.from('cargos').select('id').eq('id', cargoId).eq('conta_id', membro.contaId).maybeSingle(),
    );
    if (!existe) throw naoEncontrado('Cargo não encontrado.');
    const movidos = ok(
      await deps.supabase.rpc('excluir_cargo', {
        p_conta_id: membro.contaId,
        p_cargo_id: cargoId,
        p_substituto_id: (substitutoId ?? null) as string,
      }),
    );
    res.json({ membrosMovidos: movidos });
  });

  return r;
}

/** Primeiro nome livre entre "<nome> (cópia)", "<nome> (cópia 2)"… cortando a base para caber em 60. */
export function nomeDeCopia(nome: string, usados: ReadonlySet<string>): string {
  for (let n = 1; ; n++) {
    const sufixo = n === 1 ? ' (cópia)' : ` (cópia ${n})`;
    const candidato = `${nome.trim().slice(0, NOME_MAX - sufixo.length).trimEnd()}${sufixo}`;
    if (!usados.has(candidato.toLowerCase())) return candidato;
  }
}
