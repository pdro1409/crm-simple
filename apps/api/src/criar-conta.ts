import type { User } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Supabase } from './db/cliente.js';
import { escaparLike } from './rotas/contas.js';
import { texto } from './validacao.js';

/** Erro esperado do comando interno: a mensagem pode ser mostrada como está (sem segredos). */
export class ErroCriarConta extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ErroCriarConta';
  }
}

const entrada = z.object({
  empresa: texto(120),
  nome: texto(120),
  email: z.email().transform((e) => e.trim().toLowerCase()),
  senha: z.string().min(8).max(72).optional(),
});

export type EntradaCriarConta = z.input<typeof entrada>;

export interface ResultadoCriarConta {
  contaId: string;
  usuarioId: string;
  email: string;
  empresa: string;
  nome: string;
  /** `convite_enviado`: e-mail de convite enviado; `senha_definida`: usuário criado com senha; `usuario_existente`: já existia no Auth. */
  acesso: 'convite_enviado' | 'senha_definida' | 'usuario_existente';
}

const POR_PAGINA = 1000;

/** Procura um usuário do Auth pelo e-mail (a API admin não filtra por e-mail: percorre as páginas). */
export async function buscarUsuarioPorEmail(supabase: Supabase, email: string): Promise<User | null> {
  for (let pagina = 1; ; pagina++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page: pagina, perPage: POR_PAGINA });
    if (error) throw new ErroCriarConta(`Falha ao listar usuários do Auth: ${error.message}`);
    const achado = data.users.find((u) => u.email?.toLowerCase() === email);
    if (achado) return achado;
    if (data.users.length < POR_PAGINA) return null;
  }
}

const jaExiste = (e: { status?: number; code?: string } | null) => e?.code === 'email_exists' || e?.status === 422;

/**
 * Cria uma empresa nova: usuário no Auth (convite por e-mail ou senha), conta, admin e funil padrão.
 * Recusa se o e-mail já é membro de alguma conta. Se o e-mail já existe no Auth sem conta, usa esse usuário.
 */
export async function criarConta(
  supabase: Supabase,
  dados: EntradaCriarConta,
  opcoes: { webOrigin: string },
): Promise<ResultadoCriarConta> {
  const r = entrada.safeParse(dados);
  if (!r.success) {
    const detalhe = r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new ErroCriarConta(`Dados inválidos. ${detalhe}`);
  }
  const { empresa, nome, email, senha } = r.data;

  const naoMembro = async (filtro: { email: string } | { usuarioId: string }) => {
    const q = supabase.from('membros').select('conta_id').limit(1);
    const { data, error } =
      'email' in filtro ? await q.ilike('email', escaparLike(filtro.email)) : await q.eq('usuario_id', filtro.usuarioId);
    if (error) throw new ErroCriarConta(`Falha ao consultar membros: ${error.message}`);
    if (data.length > 0) throw new ErroCriarConta('Este e-mail já é membro de uma conta.');
  };
  await naoMembro({ email });

  let usuario: User | null;
  let acesso: ResultadoCriarConta['acesso'];
  if (senha) {
    const c = await supabase.auth.admin.createUser({ email, password: senha, email_confirm: true });
    usuario = c.data.user;
    acesso = 'senha_definida';
    if (c.error && !jaExiste(c.error)) throw new ErroCriarConta(`Falha ao criar o usuário: ${c.error.message}`);
  } else {
    const c = await supabase.auth.admin.inviteUserByEmail(email, { redirectTo: `${opcoes.webOrigin}/definir-senha` });
    usuario = c.data.user;
    acesso = 'convite_enviado';
    if (c.error && !jaExiste(c.error)) throw new ErroCriarConta(`Falha ao enviar o convite: ${c.error.message}`);
  }
  const criadoAgora = !!usuario;
  if (!usuario) {
    usuario = await buscarUsuarioPorEmail(supabase, email);
    if (!usuario) throw new ErroCriarConta('O Auth diz que o e-mail já existe, mas o usuário não foi encontrado.');
    acesso = 'usuario_existente';
    await naoMembro({ usuarioId: usuario.id });
  }

  const { data: contaId, error } = await supabase.rpc('criar_conta', {
    p_usuario_id: usuario.id,
    p_email: email,
    p_nome_conta: empresa,
    p_nome: nome,
  });
  if (error || !contaId) {
    if (criadoAgora) await supabase.auth.admin.deleteUser(usuario.id);
    if (error?.code === '23505') throw new ErroCriarConta('Este e-mail já é membro de uma conta.');
    throw new ErroCriarConta(`Falha ao criar a conta: ${error?.message ?? 'sem retorno'}`);
  }

  return { contaId, usuarioId: usuario.id, email, empresa, nome, acesso };
}
