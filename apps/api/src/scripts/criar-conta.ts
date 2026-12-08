/**
 * Comando interno: cria uma empresa nova (conta + primeiro admin + funil padrão).
 *
 *   pnpm --filter api criar-conta --empresa "Loja X" --nome "Maria" --email maria@loja.com
 *   pnpm --filter api criar-conta --empresa "Teste" --nome "Admin" --email admin@example.test --senha "senha-longa"
 *
 * Sem `--senha`, o admin recebe um convite por e-mail (definir senha em WEB_ORIGIN/definir-senha).
 * Com `--senha`, o usuário é criado já confirmado (contas de teste, sem e-mail).
 */
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { criarConta, ErroCriarConta } from '../criar-conta.js';
import { criarSupabaseAdmin } from '../db/cliente.js';

const USO =
  'Uso: criar-conta --empresa "Nome da empresa" --nome "Nome do admin" --email admin@empresa.com [--senha "senha"]';

const ambiente = z.object({
  SUPABASE_URL: z.url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  WEB_ORIGIN: z.url(),
});

async function main() {
  let valores;
  try {
    ({ values: valores } = parseArgs({
      options: {
        empresa: { type: 'string' },
        nome: { type: 'string' },
        email: { type: 'string' },
        senha: { type: 'string' },
      },
      strict: true,
    }));
  } catch (e) {
    throw new ErroCriarConta(`${(e as Error).message}\n${USO}`);
  }
  const { empresa, nome, email, senha } = valores;
  if (!empresa || !nome || !email) throw new ErroCriarConta(USO);

  const env = ambiente.safeParse(process.env);
  if (!env.success) {
    const campos = env.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new ErroCriarConta(`Variáveis de ambiente ausentes ou inválidas: ${campos}`);
  }
  const supabase = criarSupabaseAdmin(env.data.SUPABASE_URL, env.data.SUPABASE_SERVICE_ROLE_KEY);
  const r = await criarConta(supabase, { empresa, nome, email, senha }, {
    webOrigin: env.data.WEB_ORIGIN.replace(/\/+$/, ''),
  });

  const acesso = {
    convite_enviado: 'convite enviado por e-mail',
    senha_definida: 'usuário criado com a senha informada',
    usuario_existente: 'usuário já existia no Auth (senha e convite não foram alterados)',
  }[r.acesso];
  console.log(
    [
      'Conta criada.',
      `  empresa:  ${r.empresa}`,
      `  contaId:  ${r.contaId}`,
      `  admin:    ${r.nome} <${r.email}>`,
      `  usuario:  ${r.usuarioId}`,
      `  acesso:   ${acesso}`,
    ].join('\n'),
  );
}

main().catch((e: unknown) => {
  console.error(e instanceof ErroCriarConta ? e.message : `Erro inesperado: ${(e as Error)?.message ?? String(e)}`);
  process.exitCode = 1;
});
