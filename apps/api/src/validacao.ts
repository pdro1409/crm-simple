import type { Request } from 'express';
import { z } from 'zod';
import { ErroApi, naoEncontrado } from './erros.js';

export function validar<T extends z.ZodType>(esquema: T, dados: unknown): z.infer<T> {
  const r = esquema.safeParse(dados ?? {});
  if (!r.success) {
    const detalhe = r.error.issues.map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message));
    throw new ErroApi(422, 'corpo_invalido', `Dados inválidos. ${detalhe.join('; ')}`);
  }
  return r.data;
}

const uuid = z.uuid();

/** Lê um parâmetro de rota que precisa ser UUID; caso contrário, 404. */
export function idDe(req: Request, nome = 'id'): string {
  const v = req.params[nome];
  if (!uuid.safeParse(v).success) throw naoEncontrado();
  return v as string;
}

export const texto = (max: number) => z.string().trim().min(1).max(max);
export const esquemaUuid = uuid;

/** Booleano que aceita JSON (true/false) e campo de formulário multipart ('true'/'false'/'1'/'0'). */
export const booleanoForm = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .transform((v) => v === true || v === 'true' || v === '1');
