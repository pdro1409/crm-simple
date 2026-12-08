import { perfilDasFlags, type FlagsAcesso, type Perfil } from '../permissoes/perfis'
import type { AcessoUsuario } from './hooks'

export type EstadoAcesso = { perfil: Perfil; flags: FlagsAcesso }

/** Estado inicial do dialog a partir das linhas salvas: o perfil vem das flags. */
export function estadoInicialAcessos(atuais: AcessoUsuario[]): Map<string, EstadoAcesso> {
  return new Map(
    atuais.map((a) => {
      const flags = { verTodas: a.verTodas, iniciarConversa: a.iniciarConversa, transferir: a.transferir }
      return [a.usuarioId, { perfil: perfilDasFlags(flags), flags }]
    }),
  )
}

