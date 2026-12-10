import { Router } from 'express';
import { z } from 'zod';
import { leadVisivel } from '../acesso.js';
import { carregarMembro, exigir, membroDe, type Membro } from '../auth.js';
import type { Deps } from '../deps.js';
import { ok, talvez } from '../db/cliente.js';
import { digitos, documentoValido, normalizarTelefoneExtra, tipoDocumento } from '../documento.js';
import { ErroApi, erroDoBanco, invalido, naoEncontrado } from '../erros.js';
import { esquemaUuid, idDe, validar } from '../validacao.js';

export const UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
  'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const;

/** Texto vazio (ou só espaços) vira null: apagar o campo. */
const vazioNulo = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
/** Campo opcional (ausente = não muda) e anulável (null ou "" = apaga). */
const campo = <T extends z.ZodType>(esquema: T) => z.preprocess(vazioNulo, esquema.nullable()).optional();
const textoLivre = (max: number) => z.string().trim().min(1).max(max);

function diasNoMes(mes: number, ano: number | null): number {
  if (mes === 2) return ano === null || (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(mes) ? 30 : 31;
}

const esquemaAniversario = z
  .object({
    dia: z.number().int().min(1).max(31),
    mes: z.number().int().min(1).max(12),
    ano: z.number().int().min(1900).nullable().optional(),
  })
  .strict()
  .superRefine((a, ctx) => {
    const ano = a.ano ?? null;
    if (ano !== null && ano > new Date().getFullYear()) {
      ctx.addIssue({ code: 'custom', message: 'Ano no futuro.', path: ['ano'] });
    }
    if (a.dia > diasNoMes(a.mes, ano)) ctx.addIssue({ code: 'custom', message: 'Data inexistente.', path: ['dia'] });
  });

const corpoDados = z
  .object({
    nome: campo(textoLivre(120)),
    email: campo(z.string().trim().toLowerCase().pipe(z.email('E-mail inválido.').max(254))),
    aniversario: esquemaAniversario.nullable().optional(),
    documento: campo(
      z
        .string()
        .transform(digitos)
        .refine((d) => d.length === 11 || d.length === 14, 'Informe 11 dígitos (CPF) ou 14 (CNPJ).')
        .refine(documentoValido, 'CPF ou CNPJ inválido.'),
    ),
    empresa: campo(textoLivre(120)),
    cep: campo(z.string().transform(digitos).refine((d) => d.length === 8, 'CEP precisa de 8 dígitos.')),
    logradouro: campo(textoLivre(200)),
    numero: campo(textoLivre(20)),
    complemento: campo(textoLivre(100)),
    bairro: campo(textoLivre(100)),
    cidade: campo(textoLivre(100)),
    uf: campo(z.string().trim().toUpperCase().pipe(z.enum(UFS))),
  })
  .strict()
  .refine((c) => Object.values(c).some((v) => v !== undefined), 'Nenhum campo para alterar.');

const corpoTelefone = z
  .object({
    numero: z.string().max(40).transform(normalizarTelefoneExtra).refine((n) => n !== null, 'Telefone inválido.'),
    rotulo: campo(textoLivre(30)),
  })
  .strict();
const corpoTelefoneParcial = z
  .object({
    numero: corpoTelefone.shape.numero.optional(),
    rotulo: campo(textoLivre(30)),
  })
  .strict()
  .refine((c) => c.numero !== undefined || c.rotulo !== undefined, 'Nenhum campo para alterar.');

const corpoAnotacao = z
  .object({ texto: z.string().trim().min(1, 'Escreva a anotação.').max(5000, 'Até 5000 caracteres.') })
  .strict();

/** Atendente principal do lead (null = sem atendente principal). */
const corpoResponsavel = z.object({ usuarioId: esquemaUuid.nullable() }).strict();

const corpoBuscaDocumento = z
  .object({
    documento: z
      .string()
      .max(40)
      .transform(digitos)
      .refine((d) => d.length === 11 || d.length === 14, 'Informe 11 dígitos (CPF) ou 14 (CNPJ).'),
  })
  .strict();

/** 409 `documento_duplicado`. `leadId` só vai quando o membro vê aquele lead (senão revelaria um lead oculto). */
function documentoDuplicado(documento: string, leadId: string | null): ErroApi {
  return new ErroApi(409, 'documento_duplicado', `Já existe um lead com este ${tipoDocumento(documento)}.`, {
    extra: leadId ? { leadId } : undefined,
  });
}

/** Os campos do corpo, no formato de `atualizar_dados_lead` (só as chaves presentes). */
function dadosParaBanco(c: z.infer<typeof corpoDados>): Record<string, string | number | null> {
  const d: Record<string, string | number | null> = {};
  for (const chave of ['nome', 'email', 'documento', 'empresa', 'cep', 'logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf'] as const) {
    if (c[chave] !== undefined) d[chave] = c[chave];
  }
  if (c.aniversario !== undefined) {
    d.aniversario_dia = c.aniversario?.dia ?? null;
    d.aniversario_mes = c.aniversario?.mes ?? null;
    d.aniversario_ano = c.aniversario?.ano ?? null;
  }
  return d;
}

export function rotasFichaLead(deps: Deps): Router {
  const r = Router();

  /** Lead da conta com este documento (em `lead_documentos`, que só a service role lê). */
  async function leadComDocumento(contaId: string, documento: string, excetoId?: string): Promise<string | null> {
    let q = deps.supabase.from('lead_documentos').select('lead_id').eq('conta_id', contaId).eq('documento', documento);
    if (excetoId) q = q.neq('lead_id', excetoId);
    return talvez(await q.maybeSingle())?.lead_id ?? null;
  }

  /** O lead, se o membro o vê; senão null (sem distinguir de "não existe"). */
  async function seVisivel(membro: Membro, leadId: string): Promise<string | null> {
    try {
      return (await leadVisivel(deps, membro, leadId)).id;
    } catch (e) {
      if (e instanceof ErroApi && e.status === 404) return null;
      throw e;
    }
  }

  /**
   * Busca por CPF/CNPJ: devolve só o id do lead, e só se o membro o vê. Nunca o número. Achou: grava
   * "buscou pelo CPF" no histórico do lead (sem o valor).
   */
  r.post('/leads/busca-documento', exigir('mensagens.ver', 'funil.ver', 'leads.ver'), async (req, res) => {
    const membro = membroDe(res);
    const { documento } = validar(corpoBuscaDocumento, req.body);
    const achado = await leadComDocumento(membro.contaId, documento);
    const id = achado ? await seVisivel(membro, achado) : null;
    if (id) {
      ok(
        await deps.supabase.rpc('registrar_evento_lead', {
          p_conta_id: membro.contaId,
          p_lead_id: id,
          p_usuario_id: membro.usuarioId,
          p_tipo: 'documento_buscado',
          p_campo: documento.length === 14 ? 'cnpj' : 'cpf',
        }),
      );
    }
    res.json({ leadId: id });
  });

  /** Campos parciais da ficha (`leads.editar`). Cada campo alterado vira um evento no histórico. */
  r.patch('/leads/:id', exigir('leads.editar'), async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const corpo = validar(corpoDados, req.body);
    const duplicado = async (documento: string) => {
      const outro = await leadComDocumento(membro.contaId, documento, lead.id);
      return outro ? documentoDuplicado(documento, await seVisivel(membro, outro)) : null;
    };
    if (corpo.documento) {
      const erro = await duplicado(corpo.documento);
      if (erro) throw erro;
    }
    const r1 = await deps.supabase.rpc('atualizar_dados_lead', {
      p_conta_id: membro.contaId,
      p_lead_id: lead.id,
      p_usuario_id: membro.usuarioId,
      p_dados: dadosParaBanco(corpo),
    });
    if (r1.error) {
      // Corrida: outro lead recebeu o mesmo documento entre a checagem e a gravação.
      if (r1.error.code === '23505' && corpo.documento && r1.error.message?.includes('lead_documentos_documento_unico')) {
        const erro = await duplicado(corpo.documento);
        if (erro) throw erro;
      }
      throw erroDoBanco(r1.error);
    }
    const atualizado = ok(
      await deps.supabase.from('leads').select('*').eq('id', lead.id).eq('conta_id', membro.contaId).single(),
    );
    res.json(atualizado);
  });

  /**
   * Atendente principal do lead (`leads.editar`). Escolhido na ficha; precisa ser membro da mesma conta (a FK
   * composta também garante). Depois de definido, só muda por aqui: envio, transferência e distribuição só o
   * preenchem quando está vazio (trigger no banco).
   */
  r.patch('/leads/:id/responsavel', exigir('leads.editar'), async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const { usuarioId } = validar(corpoResponsavel, req.body);
    if (usuarioId && !(await carregarMembro(deps, usuarioId, membro.contaId))) {
      throw invalido('usuario_invalido', 'O atendente escolhido não é membro desta conta.');
    }
    const atualizado = ok(
      await deps.supabase
        .from('leads')
        .update({ responsavel_id: usuarioId })
        .eq('id', lead.id)
        .eq('conta_id', membro.contaId)
        .select('*')
        .single(),
    );
    res.json(atualizado);
  });

  /**
   * Único caminho para o documento inteiro. Registra "revelou o CPF" no histórico. Não há chave própria para o
   * documento no catálogo de cargos: vale `leads.editar` (quem edita o CPF também o vê).
   */
  r.post('/leads/:id/documento/revelar', exigir('leads.editar'), async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const documento = talvez(
      await deps.supabase.rpc('revelar_documento', {
        p_conta_id: membro.contaId,
        p_lead_id: lead.id,
        p_usuario_id: membro.usuarioId,
      }),
    );
    if (!documento) throw naoEncontrado('O lead não tem CPF ou CNPJ.');
    res.set('Cache-Control', 'no-store');
    res.json({ documento });
  });

  async function telefoneDoLead(contaId: string, leadId: string, telefoneId: string) {
    const t = talvez(
      await deps.supabase
        .from('lead_telefones')
        .select('*')
        .eq('id', telefoneId)
        .eq('lead_id', leadId)
        .eq('conta_id', contaId)
        .maybeSingle(),
    );
    if (!t) throw naoEncontrado('Telefone não encontrado.');
    return t;
  }

  const msgTelefoneRepetido = { '23505': 'Este telefone já está na ficha.' };

  r.post('/leads/:id/telefones', exigir('leads.editar'), async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const { numero, rotulo } = validar(corpoTelefone, req.body);
    const id = ok(
      await deps.supabase.rpc('adicionar_telefone_lead', {
        p_conta_id: membro.contaId,
        p_lead_id: lead.id,
        p_usuario_id: membro.usuarioId,
        p_numero: numero!,
        p_rotulo: rotulo ?? '',
      }),
      msgTelefoneRepetido,
    );
    res.status(201).json(await telefoneDoLead(membro.contaId, lead.id, id));
  });

  r.patch('/leads/:id/telefones/:telefoneId', exigir('leads.editar'), async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const atual = await telefoneDoLead(membro.contaId, lead.id, idDe(req, 'telefoneId'));
    const corpo = validar(corpoTelefoneParcial, req.body);
    ok(
      await deps.supabase.rpc('alterar_telefone_lead', {
        p_conta_id: membro.contaId,
        p_telefone_id: atual.id,
        p_usuario_id: membro.usuarioId,
        p_numero: corpo.numero ?? atual.numero,
        p_rotulo: (corpo.rotulo === undefined ? atual.rotulo : corpo.rotulo) ?? '',
      }),
      msgTelefoneRepetido,
    );
    res.json(await telefoneDoLead(membro.contaId, lead.id, atual.id));
  });

  r.delete('/leads/:id/telefones/:telefoneId', exigir('leads.editar'), async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const atual = await telefoneDoLead(membro.contaId, lead.id, idDe(req, 'telefoneId'));
    ok(
      await deps.supabase.rpc('remover_telefone_lead', {
        p_conta_id: membro.contaId,
        p_telefone_id: atual.id,
        p_usuario_id: membro.usuarioId,
      }),
    );
    res.status(204).end();
  });

  async function anotacaoDoLead(contaId: string, leadId: string, anotacaoId: string) {
    const a = talvez(
      await deps.supabase
        .from('lead_anotacoes')
        .select('*')
        .eq('id', anotacaoId)
        .eq('lead_id', leadId)
        .eq('conta_id', contaId)
        .maybeSingle(),
    );
    if (!a) throw naoEncontrado('Anotação não encontrada.');
    return a;
  }

  r.post('/leads/:id/anotacoes', exigir('leads.editar'), async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const { texto } = validar(corpoAnotacao, req.body);
    const id = ok(
      await deps.supabase.rpc('adicionar_anotacao', {
        p_conta_id: membro.contaId,
        p_lead_id: lead.id,
        p_usuario_id: membro.usuarioId,
        p_texto: texto,
      }),
    );
    res.status(201).json(await anotacaoDoLead(membro.contaId, lead.id, id));
  });

  /** Só o autor edita (nem o acesso total edita a de outro). */
  r.patch('/leads/:id/anotacoes/:anotacaoId', exigir('leads.editar'), async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const atual = await anotacaoDoLead(membro.contaId, lead.id, idDe(req, 'anotacaoId'));
    const { texto } = validar(corpoAnotacao, req.body);
    ok(
      await deps.supabase.rpc('editar_anotacao', {
        p_conta_id: membro.contaId,
        p_anotacao_id: atual.id,
        p_usuario_id: membro.usuarioId,
        p_texto: texto,
      }),
      { '42501': 'Só quem escreveu a anotação pode editá-la.' },
    );
    res.json(await anotacaoDoLead(membro.contaId, lead.id, atual.id));
  });

  /** O autor ou quem tem acesso total apaga. */
  r.delete('/leads/:id/anotacoes/:anotacaoId', exigir('leads.editar'), async (req, res) => {
    const membro = membroDe(res);
    const lead = await leadVisivel(deps, membro, idDe(req));
    const atual = await anotacaoDoLead(membro.contaId, lead.id, idDe(req, 'anotacaoId'));
    ok(
      await deps.supabase.rpc('apagar_anotacao', {
        p_conta_id: membro.contaId,
        p_anotacao_id: atual.id,
        p_usuario_id: membro.usuarioId,
      }),
      { '42501': 'Só quem escreveu a anotação ou um administrador pode apagá-la.' },
    );
    res.status(204).end();
  });

  return r;
}
