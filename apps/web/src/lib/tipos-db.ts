
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "conexao_segredos": {
                  Row: {
                    "conexao_id": string,"conta_id": string,"token_cifrado": string,"webhook_token_hash": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conexao_id": string,"conta_id": string,"token_cifrado": string,"webhook_token_hash": string
                  }
                  Update: {
                    "conexao_id"?: string,"conta_id"?: string,"token_cifrado"?: string,"webhook_token_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "conexao_segredos_conexao_id_conta_id_fkey"
      columns: ["conexao_id","conta_id"]
isOneToOne: false
      referencedRelation: "conexoes"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"conexoes": {
                  Row: {
                    "conta_id": string,"criado_em": string,"evolution_url": string,"funil_entrada_id": string,"id": string,"instancia": string,"nome": string,"numero": string | null,"status": Database["public"]['Enums']["conexao_status"],"status_atualizado_em": string | null,"token_final4": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"criado_em"?: string,"evolution_url": string,"funil_entrada_id": string,"id"?: string,"instancia": string,"nome": string,"numero"?: string | null,"status"?: Database["public"]['Enums']["conexao_status"],"status_atualizado_em"?: string | null,"token_final4"?: string
                  }
                  Update: {
                    "conta_id"?: string,"criado_em"?: string,"evolution_url"?: string,"funil_entrada_id"?: string,"id"?: string,"instancia"?: string,"nome"?: string,"numero"?: string | null,"status"?: Database["public"]['Enums']["conexao_status"],"status_atualizado_em"?: string | null,"token_final4"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "conexoes_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "conexoes_funil_entrada_id_conta_id_fkey"
      columns: ["funil_entrada_id","conta_id"]
isOneToOne: false
      referencedRelation: "funis"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"contas": {
                  Row: {
                    "assinatura_padrao": boolean,"criado_em": string,"id": string,"nome": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assinatura_padrao"?: boolean,"criado_em"?: string,"id"?: string,"nome": string
                  }
                  Update: {
                    "assinatura_padrao"?: boolean,"criado_em"?: string,"id"?: string,"nome"?: string
                  }
                  Relationships: [
                    
                  ]
                },"conversas": {
                  Row: {
                    "conexao_id": string,"conta_id": string,"criado_em": string,"id": string,"lead_id": string,"nao_lidas": number,"responsavel_id": string | null,"ultima_mensagem_em": string | null,"ultima_mensagem_previa": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "conexao_id": string,"conta_id": string,"criado_em"?: string,"id"?: string,"lead_id": string,"nao_lidas"?: number,"responsavel_id"?: string | null,"ultima_mensagem_em"?: string | null,"ultima_mensagem_previa"?: string | null
                  }
                  Update: {
                    "conexao_id"?: string,"conta_id"?: string,"criado_em"?: string,"id"?: string,"lead_id"?: string,"nao_lidas"?: number,"responsavel_id"?: string | null,"ultima_mensagem_em"?: string | null,"ultima_mensagem_previa"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversas_conexao_id_conta_id_fkey"
      columns: ["conexao_id","conta_id"]
isOneToOne: false
      referencedRelation: "conexoes"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "conversas_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "conversas_conta_id_responsavel_id_fkey"
      columns: ["conta_id","responsavel_id"]
isOneToOne: false
      referencedRelation: "membros"
      referencedColumns: ["conta_id","usuario_id"]
    },{
      foreignKeyName: "conversas_lead_id_conta_id_fkey"
      columns: ["lead_id","conta_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"etapas": {
                  Row: {
                    "conta_id": string,"criado_em": string,"funil_id": string,"id": string,"nome": string,"posicao": number,"tipo": Database["public"]['Enums']["etapa_tipo"]
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"criado_em"?: string,"funil_id": string,"id"?: string,"nome": string,"posicao": number,"tipo"?: Database["public"]['Enums']["etapa_tipo"]
                  }
                  Update: {
                    "conta_id"?: string,"criado_em"?: string,"funil_id"?: string,"id"?: string,"nome"?: string,"posicao"?: number,"tipo"?: Database["public"]['Enums']["etapa_tipo"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "etapas_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "etapas_funil_id_conta_id_fkey"
      columns: ["funil_id","conta_id"]
isOneToOne: false
      referencedRelation: "funis"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"funis": {
                  Row: {
                    "conta_id": string,"criado_em": string,"id": string,"nome": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"criado_em"?: string,"id"?: string,"nome": string
                  }
                  Update: {
                    "conta_id"?: string,"criado_em"?: string,"id"?: string,"nome"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "funis_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    }
                  ]
                },"lead_movimentos": {
                  Row: {
                    "conta_id": string,"criado_em": string,"de_etapa_id": string | null,"de_etapa_nome": string | null,"id": string,"lead_id": string,"motivo": Database["public"]['Enums']["movimento_motivo"],"para_etapa_id": string | null,"para_etapa_nome": string,"usuario_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"criado_em"?: string,"de_etapa_id"?: string | null,"de_etapa_nome"?: string | null,"id"?: string,"lead_id": string,"motivo": Database["public"]['Enums']["movimento_motivo"],"para_etapa_id"?: string | null,"para_etapa_nome": string,"usuario_id"?: string | null
                  }
                  Update: {
                    "conta_id"?: string,"criado_em"?: string,"de_etapa_id"?: string | null,"de_etapa_nome"?: string | null,"id"?: string,"lead_id"?: string,"motivo"?: Database["public"]['Enums']["movimento_motivo"],"para_etapa_id"?: string | null,"para_etapa_nome"?: string,"usuario_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "lead_movimentos_de_etapa_id_fkey"
      columns: ["de_etapa_id"]
isOneToOne: false
      referencedRelation: "etapas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "lead_movimentos_lead_id_conta_id_fkey"
      columns: ["lead_id","conta_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "lead_movimentos_para_etapa_id_fkey"
      columns: ["para_etapa_id"]
isOneToOne: false
      referencedRelation: "etapas"
      referencedColumns: ["id"]
    }
                  ]
                },"lead_tags": {
                  Row: {
                    "conta_id": string,"criado_em": string,"lead_id": string,"tag_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"criado_em"?: string,"lead_id": string,"tag_id": string
                  }
                  Update: {
                    "conta_id"?: string,"criado_em"?: string,"lead_id"?: string,"tag_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "lead_tags_lead_id_conta_id_fkey"
      columns: ["lead_id","conta_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "lead_tags_tag_id_conta_id_fkey"
      columns: ["tag_id","conta_id"]
isOneToOne: false
      referencedRelation: "tags"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"leads": {
                  Row: {
                    "conta_id": string,"criado_em": string,"etapa_id": string,"foto_atualizada_em": string | null,"foto_path": string | null,"funil_id": string,"id": string,"nome": string | null,"telefone": string,"ultima_mensagem_em": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"criado_em"?: string,"etapa_id": string,"foto_atualizada_em"?: string | null,"foto_path"?: string | null,"funil_id": string,"id"?: string,"nome"?: string | null,"telefone": string,"ultima_mensagem_em"?: string | null
                  }
                  Update: {
                    "conta_id"?: string,"criado_em"?: string,"etapa_id"?: string,"foto_atualizada_em"?: string | null,"foto_path"?: string | null,"funil_id"?: string,"id"?: string,"nome"?: string | null,"telefone"?: string,"ultima_mensagem_em"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "leads_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "leads_etapa_id_funil_id_fkey"
      columns: ["etapa_id","funil_id"]
isOneToOne: false
      referencedRelation: "etapas"
      referencedColumns: ["id","funil_id"]
    },{
      foreignKeyName: "leads_funil_id_conta_id_fkey"
      columns: ["funil_id","conta_id"]
isOneToOne: false
      referencedRelation: "funis"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"membros": {
                  Row: {
                    "conta_id": string,"criado_em": string,"email": string,"nome": string,"nome_assinatura": string | null,"papel": Database["public"]['Enums']["papel_membro"],"usuario_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"criado_em"?: string,"email": string,"nome": string,"nome_assinatura"?: string | null,"papel"?: Database["public"]['Enums']["papel_membro"],"usuario_id": string
                  }
                  Update: {
                    "conta_id"?: string,"criado_em"?: string,"email"?: string,"nome"?: string,"nome_assinatura"?: string | null,"papel"?: Database["public"]['Enums']["papel_membro"],"usuario_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "membros_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    }
                  ]
                },"mensagem_reacoes": {
                  Row: {
                    "atualizado_em": string,"autor": Database["public"]['Enums']["reacao_autor"],"conta_id": string,"conversa_id": string,"criado_em": string,"emoji": string,"id": string,"mensagem_id": string,"usuario_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "atualizado_em"?: string,"autor": Database["public"]['Enums']["reacao_autor"],"conta_id": string,"conversa_id": string,"criado_em"?: string,"emoji": string,"id"?: string,"mensagem_id": string,"usuario_id"?: string | null
                  }
                  Update: {
                    "atualizado_em"?: string,"autor"?: Database["public"]['Enums']["reacao_autor"],"conta_id"?: string,"conversa_id"?: string,"criado_em"?: string,"emoji"?: string,"id"?: string,"mensagem_id"?: string,"usuario_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "mensagem_reacoes_conversa_id_conta_id_fkey"
      columns: ["conversa_id","conta_id"]
isOneToOne: false
      referencedRelation: "conversas"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "mensagem_reacoes_mensagem_id_fkey"
      columns: ["mensagem_id"]
isOneToOne: false
      referencedRelation: "mensagens"
      referencedColumns: ["id"]
    }
                  ]
                },"mensagens": {
                  Row: {
                    "assinatura": string | null,"conta_id": string,"conversa_id": string,"criado_em": string,"direcao": Database["public"]['Enums']["mensagem_direcao"],"enviado_por": string | null,"erro": string | null,"externo_id": string | null,"id": string,"midia_mime": string | null,"midia_nome": string | null,"midia_path": string | null,"origem": Database["public"]['Enums']["mensagem_origem"],"status": Database["public"]['Enums']["mensagem_status"],"tentado_em": string,"texto": string | null,"tipo": Database["public"]['Enums']["mensagem_tipo"]
                  }
                  ComputedFields: never
                  Insert: {
                    "assinatura"?: string | null,"conta_id": string,"conversa_id": string,"criado_em"?: string,"direcao": Database["public"]['Enums']["mensagem_direcao"],"enviado_por"?: string | null,"erro"?: string | null,"externo_id"?: string | null,"id"?: string,"midia_mime"?: string | null,"midia_nome"?: string | null,"midia_path"?: string | null,"origem": Database["public"]['Enums']["mensagem_origem"],"status": Database["public"]['Enums']["mensagem_status"],"tentado_em"?: string,"texto"?: string | null,"tipo": Database["public"]['Enums']["mensagem_tipo"]
                  }
                  Update: {
                    "assinatura"?: string | null,"conta_id"?: string,"conversa_id"?: string,"criado_em"?: string,"direcao"?: Database["public"]['Enums']["mensagem_direcao"],"enviado_por"?: string | null,"erro"?: string | null,"externo_id"?: string | null,"id"?: string,"midia_mime"?: string | null,"midia_nome"?: string | null,"midia_path"?: string | null,"origem"?: Database["public"]['Enums']["mensagem_origem"],"status"?: Database["public"]['Enums']["mensagem_status"],"tentado_em"?: string,"texto"?: string | null,"tipo"?: Database["public"]['Enums']["mensagem_tipo"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "mensagens_conversa_id_conta_id_fkey"
      columns: ["conversa_id","conta_id"]
isOneToOne: false
      referencedRelation: "conversas"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"mensagens_agendadas": {
                  Row: {
                    "agendada_para": string,"assinar": boolean,"atualizado_em": string,"conta_id": string,"conversa_id": string,"criado_em": string,"erro": string | null,"id": string,"mensagem_id": string | null,"midia_mime": string | null,"midia_nome": string | null,"midia_path": string | null,"status": Database["public"]['Enums']["agendada_status"],"tentado_em": string | null,"texto": string | null,"tipo": Database["public"]['Enums']["mensagem_tipo"],"usuario_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "agendada_para": string,"assinar"?: boolean,"atualizado_em"?: string,"conta_id": string,"conversa_id": string,"criado_em"?: string,"erro"?: string | null,"id"?: string,"mensagem_id"?: string | null,"midia_mime"?: string | null,"midia_nome"?: string | null,"midia_path"?: string | null,"status"?: Database["public"]['Enums']["agendada_status"],"tentado_em"?: string | null,"texto"?: string | null,"tipo": Database["public"]['Enums']["mensagem_tipo"],"usuario_id": string
                  }
                  Update: {
                    "agendada_para"?: string,"assinar"?: boolean,"atualizado_em"?: string,"conta_id"?: string,"conversa_id"?: string,"criado_em"?: string,"erro"?: string | null,"id"?: string,"mensagem_id"?: string | null,"midia_mime"?: string | null,"midia_nome"?: string | null,"midia_path"?: string | null,"status"?: Database["public"]['Enums']["agendada_status"],"tentado_em"?: string | null,"texto"?: string | null,"tipo"?: Database["public"]['Enums']["mensagem_tipo"],"usuario_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mensagens_agendadas_conta_id_usuario_id_fkey"
      columns: ["conta_id","usuario_id"]
isOneToOne: false
      referencedRelation: "membros"
      referencedColumns: ["conta_id","usuario_id"]
    },{
      foreignKeyName: "mensagens_agendadas_conversa_id_conta_id_fkey"
      columns: ["conversa_id","conta_id"]
isOneToOne: false
      referencedRelation: "conversas"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "mensagens_agendadas_mensagem_id_fkey"
      columns: ["mensagem_id"]
isOneToOne: false
      referencedRelation: "mensagens"
      referencedColumns: ["id"]
    }
                  ]
                },"tags": {
                  Row: {
                    "conta_id": string,"cor": string,"criado_em": string,"id": string,"nome": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"cor": string,"criado_em"?: string,"id"?: string,"nome": string
                  }
                  Update: {
                    "conta_id"?: string,"cor"?: string,"criado_em"?: string,"id"?: string,"nome"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tags_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    }
                  ]
                },"usuario_conexoes": {
                  Row: {
                    "conexao_id": string,"conta_id": string,"iniciar_conversa": boolean,"transferir": boolean,"usuario_id": string,"ver_todas": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "conexao_id": string,"conta_id": string,"iniciar_conversa"?: boolean,"transferir"?: boolean,"usuario_id": string,"ver_todas"?: boolean
                  }
                  Update: {
                    "conexao_id"?: string,"conta_id"?: string,"iniciar_conversa"?: boolean,"transferir"?: boolean,"usuario_id"?: string,"ver_todas"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "usuario_conexoes_conexao_id_conta_id_fkey"
      columns: ["conexao_id","conta_id"]
isOneToOne: false
      referencedRelation: "conexoes"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "usuario_conexoes_conta_id_usuario_id_fkey"
      columns: ["conta_id","usuario_id"]
isOneToOne: false
      referencedRelation: "membros"
      referencedColumns: ["conta_id","usuario_id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "atualizar_status_mensagem":
{ Args: { "p_conexao_id": string,"p_externo_id": string,"p_status": Database["public"]['Enums']["mensagem_status"] }; Returns: number
                           },
"confirmar_envio":
{ Args: { "p_conta_id": string,"p_externo_id": string,"p_mensagem_id": string }; Returns: undefined
                           },
"criar_conta":
{ Args: { "p_email": string,"p_nome": string,"p_nome_conta": string,"p_usuario_id": string }; Returns: string
                           },
"criar_funil":
{ Args: { "p_conta_id": string,"p_nome": string }; Returns: string
                           },
"definir_midia":
{ Args: { "p_conta_id": string,"p_mensagem_id": string,"p_mime": string,"p_nome"?: string,"p_path": string }; Returns: undefined
                           },
"etapa_entrada":
{ Args: { "p_funil_id": string }; Returns: string
                           },
"excluir_etapa":
{ Args: { "p_conta_id": string,"p_etapa_id": string,"p_mover_para": string,"p_usuario_id": string }; Returns: undefined
                           },
"falhar_envio":
{ Args: { "p_conta_id": string,"p_erro": string,"p_mensagem_id": string }; Returns: undefined
                           },
"iniciar_conversa":
{ Args: { "p_conexao_id": string,"p_conta_id": string,"p_lead_id": string,"p_usuario_id": string }; Returns: string
                           },
"minha_conta":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"mover_lead":
{ Args: { "p_conta_id": string,"p_etapa_id": string,"p_lead_id": string,"p_motivo": Database["public"]['Enums']["movimento_motivo"],"p_usuario_id"?: string }; Returns: boolean
                           },
"pode_ver_conversa":
{ Args: { "p_conversa_id": string }; Returns: boolean
                           },
"pode_ver_lead":
{ Args: { "p_lead_id": string }; Returns: boolean
                           },
"previa_mensagem":
{ Args: { "p_texto": string,"p_tipo": Database["public"]['Enums']["mensagem_tipo"] }; Returns: string
                           },
"recuperar_agendadas_presas":
{ Args: { "p_agora"?: string,"p_conta_id"?: string,"p_minutos"?: number }; Returns: {
              "agendada_para": string,
"assinar": boolean,
"atualizado_em": string,
"conta_id": string,
"conversa_id": string,
"criado_em": string,
"erro": string | null,
"id": string,
"mensagem_id": string | null,
"midia_mime": string | null,
"midia_nome": string | null,
"midia_path": string | null,
"status": Database["public"]['Enums']["agendada_status"],
"tentado_em": string | null,
"texto": string | null,
"tipo": Database["public"]['Enums']["mensagem_tipo"],
"usuario_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "mensagens_agendadas"
        isOneToOne: false
        isSetofReturn: true
      } },
"registrar_mensagem_enviada":
{ Args: { "p_assinatura"?: string,"p_conta_id": string,"p_conversa_id": string,"p_midia_mime"?: string,"p_midia_nome"?: string,"p_midia_path"?: string,"p_texto": string,"p_tipo": Database["public"]['Enums']["mensagem_tipo"],"p_usuario_id": string }; Returns: string
                           },
"registrar_mensagem_recebida":
{ Args: { "p_conexao_id": string,"p_criado_em"?: string,"p_externo_id": string,"p_from_me": boolean,"p_midia_mime"?: string,"p_midia_nome"?: string,"p_midia_path"?: string,"p_nome": string,"p_telefone": string,"p_texto": string,"p_tipo": Database["public"]['Enums']["mensagem_tipo"] }; Returns: {
              "conversa_id": string,"duplicada": boolean,"lead_criado": boolean,"lead_id": string,"mensagem_id": string,"reentrou": boolean
            }[]
                           },
"registrar_reacao":
{ Args: { "p_alvo_externo_id": string,"p_conexao_id": string,"p_emoji": string,"p_from_me": boolean,"p_telefone": string }; Returns: string
                           },
"reordenar_etapas":
{ Args: { "p_conta_id": string,"p_funil_id": string,"p_ids": (string)[] }; Returns: undefined
                           },
"reservar_agendadas":
{ Args: { "p_agora"?: string,"p_conta_id"?: string,"p_limite": number }; Returns: {
              "agendada_para": string,
"assinar": boolean,
"atualizado_em": string,
"conta_id": string,
"conversa_id": string,
"criado_em": string,
"erro": string | null,
"id": string,
"mensagem_id": string | null,
"midia_mime": string | null,
"midia_nome": string | null,
"midia_path": string | null,
"status": Database["public"]['Enums']["agendada_status"],
"tentado_em": string | null,
"texto": string | null,
"tipo": Database["public"]['Enums']["mensagem_tipo"],
"usuario_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "mensagens_agendadas"
        isOneToOne: false
        isSetofReturn: true
      } },
"sou_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"texto_assinado":
{ Args: { "p_assinatura": string,"p_texto": string }; Returns: string
                           },
"travar_lead":
{ Args: { "p_conta_id": string,"p_telefone": string }; Returns: undefined
                           },
"validar_funil":
{ Args: { "p_funil_id": string }; Returns: undefined
                           }
          }
          Enums: {
            "agendada_status": "pendente"|"enviando"|"enviada"|"cancelada"|"falhou","conexao_status": "conectado"|"aguardando_qr"|"desconectado","etapa_tipo": "normal"|"ganho"|"perdido","mensagem_direcao": "entrada"|"saida","mensagem_origem": "lead"|"crm"|"celular","mensagem_status": "recebida"|"pendente"|"enviada"|"entregue"|"lida"|"falhou","mensagem_tipo": "texto"|"imagem"|"audio"|"video"|"documento"|"nao_suportada","movimento_motivo": "entrada"|"reentrada_automatica"|"manual","papel_membro": "admin"|"atendente","reacao_autor": "lead"|"usuario"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "agendada_status": ["pendente", "enviando", "enviada", "cancelada", "falhou"],"conexao_status": ["conectado", "aguardando_qr", "desconectado"],"etapa_tipo": ["normal", "ganho", "perdido"],"mensagem_direcao": ["entrada", "saida"],"mensagem_origem": ["lead", "crm", "celular"],"mensagem_status": ["recebida", "pendente", "enviada", "entregue", "lida", "falhou"],"mensagem_tipo": ["texto", "imagem", "audio", "video", "documento", "nao_suportada"],"movimento_motivo": ["entrada", "reentrada_automatica", "manual"],"papel_membro": ["admin", "atendente"],"reacao_autor": ["lead", "usuario"]
          }
        }
} as const
