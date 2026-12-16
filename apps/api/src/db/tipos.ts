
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
            "alcance_sinais": {
                  Row: {
                    "atualizado_em": string,"conta_id": string,"usuario_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "atualizado_em"?: string,"conta_id": string,"usuario_id": string
                  }
                  Update: {
                    "atualizado_em"?: string,"conta_id"?: string,"usuario_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "alcance_sinais_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    }
                  ]
                },"atendimento_contadores": {
                  Row: {
                    "conta_id": string,"ultimo": number
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"ultimo"?: number
                  }
                  Update: {
                    "conta_id"?: string,"ultimo"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "atendimento_contadores_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: true
      referencedRelation: "contas"
      referencedColumns: ["id"]
    }
                  ]
                },"atendimentos": {
                  Row: {
                    "aberto_em": string,"aberto_por": string | null,"conta_id": string,"conversa_id": string,"finalizado_em": string | null,"finalizado_por": string | null,"id": string,"numero": number
                  }
                  ComputedFields: never
                  Insert: {
                    "aberto_em"?: string,"aberto_por"?: string | null,"conta_id": string,"conversa_id": string,"finalizado_em"?: string | null,"finalizado_por"?: string | null,"id"?: string,"numero": number
                  }
                  Update: {
                    "aberto_em"?: string,"aberto_por"?: string | null,"conta_id"?: string,"conversa_id"?: string,"finalizado_em"?: string | null,"finalizado_por"?: string | null,"id"?: string,"numero"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "atendimentos_conta_id_aberto_por_fkey"
      columns: ["conta_id","aberto_por"]
isOneToOne: false
      referencedRelation: "membros"
      referencedColumns: ["conta_id","usuario_id"]
    },{
      foreignKeyName: "atendimentos_conta_id_finalizado_por_fkey"
      columns: ["conta_id","finalizado_por"]
isOneToOne: false
      referencedRelation: "membros"
      referencedColumns: ["conta_id","usuario_id"]
    },{
      foreignKeyName: "atendimentos_conversa_id_conta_id_fkey"
      columns: ["conversa_id","conta_id"]
isOneToOne: false
      referencedRelation: "conversas"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"automacao_eventos": {
                  Row: {
                    "conta_id": string,"criado_em": string,"dados": NonNullable<Json>,"erro": string | null,"id": number,"lead_id": string,"negocio_id": string | null,"processado_em": string | null,"tentativas": number,"tipo": Database["public"]['Enums']["automacao_gatilho_tipo"]
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"criado_em"?: string,"dados"?: NonNullable<Json>,"erro"?: string | null,"id"?: number,"lead_id": string,"negocio_id"?: string | null,"processado_em"?: string | null,"tentativas"?: number,"tipo": Database["public"]['Enums']["automacao_gatilho_tipo"]
                  }
                  Update: {
                    "conta_id"?: string,"criado_em"?: string,"dados"?: NonNullable<Json>,"erro"?: string | null,"id"?: number,"lead_id"?: string,"negocio_id"?: string | null,"processado_em"?: string | null,"tentativas"?: number,"tipo"?: Database["public"]['Enums']["automacao_gatilho_tipo"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "automacao_eventos_lead_id_conta_id_fkey"
      columns: ["lead_id","conta_id"]
isOneToOne: false
      referencedRelation: "lead_totais"
      referencedColumns: ["lead_id","conta_id"]
    },{
      foreignKeyName: "automacao_eventos_lead_id_conta_id_fkey"
      columns: ["lead_id","conta_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "automacao_eventos_negocio_id_fkey"
      columns: ["negocio_id"]
isOneToOne: false
      referencedRelation: "negocios"
      referencedColumns: ["id"]
    }
                  ]
                },"automacao_execucoes": {
                  Row: {
                    "atualizado_em": string,"automacao_id": string,"conexao_id": string | null,"conta_id": string,"conversa_id": string | null,"disparado_por": string | null,"esperando": Json | null,"etapa_referencia": string | null,"evento_id": number | null,"finalizado_em": string | null,"id": string,"iniciado_em": string,"lead_id": string,"motivo_fim": string | null,"negocio_id": string | null,"no_atual": string | null,"pausada": boolean,"proximo_em": string | null,"status": Database["public"]['Enums']["automacao_execucao_status"],"tentativas": number,"trava_ate": string | null,"trava_token": string | null,"ultimo_erro": string | null,"versao_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "atualizado_em"?: string,"automacao_id": string,"conexao_id"?: string | null,"conta_id": string,"conversa_id"?: string | null,"disparado_por"?: string | null,"esperando"?: Json | null,"etapa_referencia"?: string | null,"evento_id"?: number | null,"finalizado_em"?: string | null,"id"?: string,"iniciado_em"?: string,"lead_id": string,"motivo_fim"?: string | null,"negocio_id"?: string | null,"no_atual"?: string | null,"pausada"?: boolean,"proximo_em"?: string | null,"status"?: Database["public"]['Enums']["automacao_execucao_status"],"tentativas"?: number,"trava_ate"?: string | null,"trava_token"?: string | null,"ultimo_erro"?: string | null,"versao_id": string
                  }
                  Update: {
                    "atualizado_em"?: string,"automacao_id"?: string,"conexao_id"?: string | null,"conta_id"?: string,"conversa_id"?: string | null,"disparado_por"?: string | null,"esperando"?: Json | null,"etapa_referencia"?: string | null,"evento_id"?: number | null,"finalizado_em"?: string | null,"id"?: string,"iniciado_em"?: string,"lead_id"?: string,"motivo_fim"?: string | null,"negocio_id"?: string | null,"no_atual"?: string | null,"pausada"?: boolean,"proximo_em"?: string | null,"status"?: Database["public"]['Enums']["automacao_execucao_status"],"tentativas"?: number,"trava_ate"?: string | null,"trava_token"?: string | null,"ultimo_erro"?: string | null,"versao_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "automacao_execucoes_automacao_id_conta_id_fkey"
      columns: ["automacao_id","conta_id"]
isOneToOne: false
      referencedRelation: "automacoes"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "automacao_execucoes_conexao_id_conta_id_fkey"
      columns: ["conexao_id","conta_id"]
isOneToOne: false
      referencedRelation: "conexoes"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "automacao_execucoes_conversa_id_conta_id_fkey"
      columns: ["conversa_id","conta_id"]
isOneToOne: false
      referencedRelation: "conversas"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "automacao_execucoes_etapa_referencia_fkey"
      columns: ["etapa_referencia"]
isOneToOne: false
      referencedRelation: "etapas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "automacao_execucoes_lead_id_conta_id_fkey"
      columns: ["lead_id","conta_id"]
isOneToOne: false
      referencedRelation: "lead_totais"
      referencedColumns: ["lead_id","conta_id"]
    },{
      foreignKeyName: "automacao_execucoes_lead_id_conta_id_fkey"
      columns: ["lead_id","conta_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "automacao_execucoes_negocio_id_fkey"
      columns: ["negocio_id"]
isOneToOne: false
      referencedRelation: "negocios"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "automacao_execucoes_versao_id_automacao_id_fkey"
      columns: ["versao_id","automacao_id"]
isOneToOne: false
      referencedRelation: "automacao_versoes"
      referencedColumns: ["id","automacao_id"]
    }
                  ]
                },"automacao_gatilhos_ignorados": {
                  Row: {
                    "automacao_id": string,"conta_id": string,"criado_em": string,"evento_id": number | null,"gatilho_tipo": Database["public"]['Enums']["automacao_gatilho_tipo"],"id": number,"lead_id": string,"motivo": string
                  }
                  ComputedFields: never
                  Insert: {
                    "automacao_id": string,"conta_id": string,"criado_em"?: string,"evento_id"?: number | null,"gatilho_tipo": Database["public"]['Enums']["automacao_gatilho_tipo"],"id"?: number,"lead_id": string,"motivo": string
                  }
                  Update: {
                    "automacao_id"?: string,"conta_id"?: string,"criado_em"?: string,"evento_id"?: number | null,"gatilho_tipo"?: Database["public"]['Enums']["automacao_gatilho_tipo"],"id"?: number,"lead_id"?: string,"motivo"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "automacao_gatilhos_ignorados_automacao_id_conta_id_fkey"
      columns: ["automacao_id","conta_id"]
isOneToOne: false
      referencedRelation: "automacoes"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "automacao_gatilhos_ignorados_lead_id_conta_id_fkey"
      columns: ["lead_id","conta_id"]
isOneToOne: false
      referencedRelation: "lead_totais"
      referencedColumns: ["lead_id","conta_id"]
    },{
      foreignKeyName: "automacao_gatilhos_ignorados_lead_id_conta_id_fkey"
      columns: ["lead_id","conta_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"automacao_grupos": {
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
      foreignKeyName: "automacao_grupos_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    }
                  ]
                },"automacao_passos": {
                  Row: {
                    "automacao_id": string,"conta_id": string,"detalhe": string | null,"execucao_id": string,"finalizado_em": string | null,"id": string,"iniciado_em": string,"lead_id": string,"mensagem_id": string | null,"no_id": string,"no_tipo": string,"provedor_em": string | null,"saida": string | null,"status": Database["public"]['Enums']["automacao_passo_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "automacao_id": string,"conta_id": string,"detalhe"?: string | null,"execucao_id": string,"finalizado_em"?: string | null,"id"?: string,"iniciado_em"?: string,"lead_id": string,"mensagem_id"?: string | null,"no_id": string,"no_tipo": string,"provedor_em"?: string | null,"saida"?: string | null,"status": Database["public"]['Enums']["automacao_passo_status"]
                  }
                  Update: {
                    "automacao_id"?: string,"conta_id"?: string,"detalhe"?: string | null,"execucao_id"?: string,"finalizado_em"?: string | null,"id"?: string,"iniciado_em"?: string,"lead_id"?: string,"mensagem_id"?: string | null,"no_id"?: string,"no_tipo"?: string,"provedor_em"?: string | null,"saida"?: string | null,"status"?: Database["public"]['Enums']["automacao_passo_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "automacao_passos_execucao_id_conta_id_fkey"
      columns: ["execucao_id","conta_id"]
isOneToOne: false
      referencedRelation: "automacao_execucoes"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "automacao_passos_mensagem_id_fkey"
      columns: ["mensagem_id"]
isOneToOne: false
      referencedRelation: "mensagens"
      referencedColumns: ["id"]
    }
                  ]
                },"automacao_rascunhos": {
                  Row: {
                    "atualizado_em": string,"atualizado_por": string | null,"automacao_id": string,"conta_id": string,"gatilho_tipo": Database["public"]['Enums']["automacao_gatilho_tipo"],"grafo": NonNullable<Json>,"reentrada": Database["public"]['Enums']["automacao_reentrada"],"saida": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "atualizado_em"?: string,"atualizado_por"?: string | null,"automacao_id": string,"conta_id": string,"gatilho_tipo": Database["public"]['Enums']["automacao_gatilho_tipo"],"grafo"?: NonNullable<Json>,"reentrada"?: Database["public"]['Enums']["automacao_reentrada"],"saida"?: NonNullable<Json>
                  }
                  Update: {
                    "atualizado_em"?: string,"atualizado_por"?: string | null,"automacao_id"?: string,"conta_id"?: string,"gatilho_tipo"?: Database["public"]['Enums']["automacao_gatilho_tipo"],"grafo"?: NonNullable<Json>,"reentrada"?: Database["public"]['Enums']["automacao_reentrada"],"saida"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "automacao_rascunhos_automacao_id_conta_id_fkey"
      columns: ["automacao_id","conta_id"]
isOneToOne: false
      referencedRelation: "automacoes"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"automacao_rodizio_ponteiros": {
                  Row: {
                    "atualizado_em": string,"automacao_id": string,"conta_id": string,"no_id": string,"ultimo_usuario_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "atualizado_em"?: string,"automacao_id": string,"conta_id": string,"no_id": string,"ultimo_usuario_id"?: string | null
                  }
                  Update: {
                    "atualizado_em"?: string,"automacao_id"?: string,"conta_id"?: string,"no_id"?: string,"ultimo_usuario_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "automacao_rodizio_ponteiros_automacao_id_conta_id_fkey"
      columns: ["automacao_id","conta_id"]
isOneToOne: false
      referencedRelation: "automacoes"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"automacao_versoes": {
                  Row: {
                    "automacao_id": string,"conta_id": string,"gatilho_config": NonNullable<Json>,"gatilho_tipo": Database["public"]['Enums']["automacao_gatilho_tipo"],"grafo": NonNullable<Json>,"id": string,"numero": number,"publicado_em": string,"publicado_por": string | null,"reentrada": Database["public"]['Enums']["automacao_reentrada"],"saida": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "automacao_id": string,"conta_id": string,"gatilho_config"?: NonNullable<Json>,"gatilho_tipo": Database["public"]['Enums']["automacao_gatilho_tipo"],"grafo": NonNullable<Json>,"id"?: string,"numero": number,"publicado_em"?: string,"publicado_por"?: string | null,"reentrada": Database["public"]['Enums']["automacao_reentrada"],"saida": NonNullable<Json>
                  }
                  Update: {
                    "automacao_id"?: string,"conta_id"?: string,"gatilho_config"?: NonNullable<Json>,"gatilho_tipo"?: Database["public"]['Enums']["automacao_gatilho_tipo"],"grafo"?: NonNullable<Json>,"id"?: string,"numero"?: number,"publicado_em"?: string,"publicado_por"?: string | null,"reentrada"?: Database["public"]['Enums']["automacao_reentrada"],"saida"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "automacao_versoes_automacao_id_conta_id_fkey"
      columns: ["automacao_id","conta_id"]
isOneToOne: false
      referencedRelation: "automacoes"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"automacoes": {
                  Row: {
                    "atualizado_em": string,"conta_id": string,"criado_em": string,"excluido_em": string | null,"grupo_id": string | null,"id": string,"nome": string,"precisa_revisao": boolean,"status": Database["public"]['Enums']["automacao_status"],"versao_publicada_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "atualizado_em"?: string,"conta_id": string,"criado_em"?: string,"excluido_em"?: string | null,"grupo_id"?: string | null,"id"?: string,"nome": string,"precisa_revisao"?: boolean,"status"?: Database["public"]['Enums']["automacao_status"],"versao_publicada_id"?: string | null
                  }
                  Update: {
                    "atualizado_em"?: string,"conta_id"?: string,"criado_em"?: string,"excluido_em"?: string | null,"grupo_id"?: string | null,"id"?: string,"nome"?: string,"precisa_revisao"?: boolean,"status"?: Database["public"]['Enums']["automacao_status"],"versao_publicada_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "automacoes_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "automacoes_grupo_fk"
      columns: ["grupo_id","conta_id"]
isOneToOne: false
      referencedRelation: "automacao_grupos"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "automacoes_versao_publicada_fk"
      columns: ["versao_publicada_id","id"]
isOneToOne: false
      referencedRelation: "automacao_versoes"
      referencedColumns: ["id","automacao_id"]
    }
                  ]
                },"cargo_permissoes": {
                  Row: {
                    "cargo_id": string,"chave": string,"conta_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cargo_id": string,"chave": string,"conta_id": string
                  }
                  Update: {
                    "cargo_id"?: string,"chave"?: string,"conta_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cargo_permissoes_cargo_id_conta_id_fkey"
      columns: ["cargo_id","conta_id"]
isOneToOne: false
      referencedRelation: "cargos"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"cargos": {
                  Row: {
                    "acesso_total": boolean,"alcance_funis": string,"alcance_leads": string,"atualizado_em": string,"conta_id": string,"criado_em": string,"id": string,"nome": string,"sistema": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "acesso_total"?: boolean,"alcance_funis"?: string,"alcance_leads"?: string,"atualizado_em"?: string,"conta_id": string,"criado_em"?: string,"id"?: string,"nome": string,"sistema"?: boolean
                  }
                  Update: {
                    "acesso_total"?: boolean,"alcance_funis"?: string,"alcance_leads"?: string,"atualizado_em"?: string,"conta_id"?: string,"criado_em"?: string,"id"?: string,"nome"?: string,"sistema"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "cargos_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    }
                  ]
                },"conexao_ritmo_envio": {
                  Row: {
                    "conexao_id": string,"conta_id": string,"proximo_envio_em": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conexao_id": string,"conta_id": string,"proximo_envio_em"?: string
                  }
                  Update: {
                    "conexao_id"?: string,"conta_id"?: string,"proximo_envio_em"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "conexao_ritmo_envio_conexao_id_conta_id_fkey"
      columns: ["conexao_id","conta_id"]
isOneToOne: false
      referencedRelation: "conexoes"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"conexao_segredos": {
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
                },"conta_contadores": {
                  Row: {
                    "conta_id": string,"ultimo_negocio": number
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"ultimo_negocio"?: number
                  }
                  Update: {
                    "conta_id"?: string,"ultimo_negocio"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "conta_contadores_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: true
      referencedRelation: "contas"
      referencedColumns: ["id"]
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
                },"conversa_eventos": {
                  Row: {
                    "atendimento_id": string | null,"conta_id": string,"conversa_id": string,"criado_em": string,"dados": NonNullable<Json>,"id": string,"lead_id": string,"tipo": Database["public"]['Enums']["conversa_evento_tipo"],"usuario_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "atendimento_id"?: string | null,"conta_id": string,"conversa_id": string,"criado_em"?: string,"dados"?: NonNullable<Json>,"id"?: string,"lead_id": string,"tipo": Database["public"]['Enums']["conversa_evento_tipo"],"usuario_id"?: string | null
                  }
                  Update: {
                    "atendimento_id"?: string | null,"conta_id"?: string,"conversa_id"?: string,"criado_em"?: string,"dados"?: NonNullable<Json>,"id"?: string,"lead_id"?: string,"tipo"?: Database["public"]['Enums']["conversa_evento_tipo"],"usuario_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversa_eventos_atendimento_id_conta_id_fkey"
      columns: ["atendimento_id","conta_id"]
isOneToOne: false
      referencedRelation: "atendimentos"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "conversa_eventos_conta_id_usuario_id_fkey"
      columns: ["conta_id","usuario_id"]
isOneToOne: false
      referencedRelation: "membros"
      referencedColumns: ["conta_id","usuario_id"]
    },{
      foreignKeyName: "conversa_eventos_conversa_id_conta_id_fkey"
      columns: ["conversa_id","conta_id"]
isOneToOne: false
      referencedRelation: "conversas"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "conversa_eventos_lead_id_conta_id_fkey"
      columns: ["lead_id","conta_id"]
isOneToOne: false
      referencedRelation: "lead_totais"
      referencedColumns: ["lead_id","conta_id"]
    },{
      foreignKeyName: "conversa_eventos_lead_id_conta_id_fkey"
      columns: ["lead_id","conta_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"conversa_previas": {
                  Row: {
                    "aguardando_resposta": boolean | null,"atualizado_em": string,"conta_id": string,"conversa_id": string,"previa": string | null,"tipo": Database["public"]['Enums']["mensagem_tipo"] | null
                  }
                  ComputedFields: never
                  Insert: {
                    "aguardando_resposta"?: boolean | null,"atualizado_em"?: string,"conta_id": string,"conversa_id": string,"previa"?: string | null,"tipo"?: Database["public"]['Enums']["mensagem_tipo"] | null
                  }
                  Update: {
                    "aguardando_resposta"?: boolean | null,"atualizado_em"?: string,"conta_id"?: string,"conversa_id"?: string,"previa"?: string | null,"tipo"?: Database["public"]['Enums']["mensagem_tipo"] | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversa_previas_conversa_id_conta_id_fkey"
      columns: ["conversa_id","conta_id"]
isOneToOne: false
      referencedRelation: "conversas"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"conversas": {
                  Row: {
                    "aguardando_desde": string | null,"atendimento_id": string | null,"com_falha": boolean,"conexao_id": string,"conta_id": string,"criado_em": string,"em_automacao": boolean,"espera_ate": string | null,"id": string,"lead_id": string,"nao_lidas": number,"responsavel_id": string | null,"situacao": Database["public"]['Enums']["conversa_situacao"],"ultima_mensagem_em": string | null,"ultimo_responsavel_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "aguardando_desde"?: string | null,"atendimento_id"?: string | null,"com_falha"?: boolean,"conexao_id": string,"conta_id": string,"criado_em"?: string,"em_automacao"?: boolean,"espera_ate"?: string | null,"id"?: string,"lead_id": string,"nao_lidas"?: number,"responsavel_id"?: string | null,"situacao"?: Database["public"]['Enums']["conversa_situacao"],"ultima_mensagem_em"?: string | null,"ultimo_responsavel_id"?: string | null
                  }
                  Update: {
                    "aguardando_desde"?: string | null,"atendimento_id"?: string | null,"com_falha"?: boolean,"conexao_id"?: string,"conta_id"?: string,"criado_em"?: string,"em_automacao"?: boolean,"espera_ate"?: string | null,"id"?: string,"lead_id"?: string,"nao_lidas"?: number,"responsavel_id"?: string | null,"situacao"?: Database["public"]['Enums']["conversa_situacao"],"ultima_mensagem_em"?: string | null,"ultimo_responsavel_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "conversas_atendimento_fk"
      columns: ["atendimento_id","id"]
isOneToOne: false
      referencedRelation: "atendimentos"
      referencedColumns: ["id","conversa_id"]
    },{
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
      referencedRelation: "lead_totais"
      referencedColumns: ["lead_id","conta_id"]
    },{
      foreignKeyName: "conversas_lead_id_conta_id_fkey"
      columns: ["lead_id","conta_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "conversas_ultimo_responsavel_fk"
      columns: ["conta_id","ultimo_responsavel_id"]
isOneToOne: false
      referencedRelation: "membros"
      referencedColumns: ["conta_id","usuario_id"]
    }
                  ]
                },"etapas": {
                  Row: {
                    "conta_id": string,"cor": string,"criado_em": string,"funil_id": string,"id": string,"nome": string,"posicao": number,"tipo": Database["public"]['Enums']["etapa_tipo"]
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"cor": string,"criado_em"?: string,"funil_id": string,"id"?: string,"nome": string,"posicao": number,"tipo"?: Database["public"]['Enums']["etapa_tipo"]
                  }
                  Update: {
                    "conta_id"?: string,"cor"?: string,"criado_em"?: string,"funil_id"?: string,"id"?: string,"nome"?: string,"posicao"?: number,"tipo"?: Database["public"]['Enums']["etapa_tipo"]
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
                },"figurinhas_favoritas": {
                  Row: {
                    "conta_id": string,"criada_em": string,"criada_por": string | null,"id": string,"midia_path": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"criada_em"?: string,"criada_por"?: string | null,"id"?: string,"midia_path": string
                  }
                  Update: {
                    "conta_id"?: string,"criada_em"?: string,"criada_por"?: string | null,"id"?: string,"midia_path"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "figurinhas_favoritas_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    }
                  ]
                },"funil_campos": {
                  Row: {
                    "conta_id": string,"criado_em": string,"funil_id": string,"id": string,"nome": string,"opcoes": (string)[] | null,"posicao": number,"tipo": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"criado_em"?: string,"funil_id": string,"id"?: string,"nome": string,"opcoes"?: (string)[] | null,"posicao"?: number,"tipo": string
                  }
                  Update: {
                    "conta_id"?: string,"criado_em"?: string,"funil_id"?: string,"id"?: string,"nome"?: string,"opcoes"?: (string)[] | null,"posicao"?: number,"tipo"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "funil_campos_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "funil_campos_funil_id_conta_id_fkey"
      columns: ["funil_id","conta_id"]
isOneToOne: false
      referencedRelation: "funis"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"funil_grupos": {
                  Row: {
                    "conta_id": string,"criado_em": string,"id": string,"nome": string,"posicao": number
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"criado_em"?: string,"id"?: string,"nome": string,"posicao": number
                  }
                  Update: {
                    "conta_id"?: string,"criado_em"?: string,"id"?: string,"nome"?: string,"posicao"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "funil_grupos_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    }
                  ]
                },"funil_membros": {
                  Row: {
                    "conta_id": string,"criado_em": string,"funil_id": string,"usuario_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"criado_em"?: string,"funil_id": string,"usuario_id": string
                  }
                  Update: {
                    "conta_id"?: string,"criado_em"?: string,"funil_id"?: string,"usuario_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "funil_membros_conta_id_usuario_id_fkey"
      columns: ["conta_id","usuario_id"]
isOneToOne: false
      referencedRelation: "membros"
      referencedColumns: ["conta_id","usuario_id"]
    },{
      foreignKeyName: "funil_membros_funil_id_conta_id_fkey"
      columns: ["funil_id","conta_id"]
isOneToOne: false
      referencedRelation: "funis"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"funis": {
                  Row: {
                    "conta_id": string,"criado_em": string,"descricao": string | null,"grupo_id": string | null,"id": string,"nome": string,"posicao": number
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"criado_em"?: string,"descricao"?: string | null,"grupo_id"?: string | null,"id"?: string,"nome": string,"posicao": number
                  }
                  Update: {
                    "conta_id"?: string,"criado_em"?: string,"descricao"?: string | null,"grupo_id"?: string | null,"id"?: string,"nome"?: string,"posicao"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "funis_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "funis_grupo_fk"
      columns: ["grupo_id","conta_id"]
isOneToOne: false
      referencedRelation: "funil_grupos"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"horarios_comerciais": {
                  Row: {
                    "conta_id": string,"dia_semana": number,"fim": string,"id": string,"inicio": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"dia_semana": number,"fim": string,"id"?: string,"inicio": string
                  }
                  Update: {
                    "conta_id"?: string,"dia_semana"?: number,"fim"?: string,"id"?: string,"inicio"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "horarios_comerciais_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    }
                  ]
                },"ia_usos": {
                  Row: {
                    "conta_id": string,"conversa_id": string | null,"criado_em": string,"id": number,"tipo": Database["public"]['Enums']["ia_uso_tipo"],"usuario_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"conversa_id"?: string | null,"criado_em"?: string,"id"?: never,"tipo": Database["public"]['Enums']["ia_uso_tipo"],"usuario_id"?: string | null
                  }
                  Update: {
                    "conta_id"?: string,"conversa_id"?: string | null,"criado_em"?: string,"id"?: never,"tipo"?: Database["public"]['Enums']["ia_uso_tipo"],"usuario_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ia_usos_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ia_usos_conversa_id_conta_id_fkey"
      columns: ["conversa_id","conta_id"]
isOneToOne: false
      referencedRelation: "conversas"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"lead_anotacoes": {
                  Row: {
                    "autor_id": string | null,"conta_id": string,"criado_em": string,"editado_em": string | null,"id": string,"lead_id": string,"texto": string
                  }
                  ComputedFields: never
                  Insert: {
                    "autor_id"?: string | null,"conta_id": string,"criado_em"?: string,"editado_em"?: string | null,"id"?: string,"lead_id": string,"texto": string
                  }
                  Update: {
                    "autor_id"?: string | null,"conta_id"?: string,"criado_em"?: string,"editado_em"?: string | null,"id"?: string,"lead_id"?: string,"texto"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "lead_anotacoes_conta_id_autor_id_fkey"
      columns: ["conta_id","autor_id"]
isOneToOne: false
      referencedRelation: "membros"
      referencedColumns: ["conta_id","usuario_id"]
    },{
      foreignKeyName: "lead_anotacoes_lead_id_conta_id_fkey"
      columns: ["lead_id","conta_id"]
isOneToOne: false
      referencedRelation: "lead_totais"
      referencedColumns: ["lead_id","conta_id"]
    },{
      foreignKeyName: "lead_anotacoes_lead_id_conta_id_fkey"
      columns: ["lead_id","conta_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"lead_documentos": {
                  Row: {
                    "atualizado_em": string,"conta_id": string,"criado_em": string,"documento": string,"lead_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "atualizado_em"?: string,"conta_id": string,"criado_em"?: string,"documento": string,"lead_id": string
                  }
                  Update: {
                    "atualizado_em"?: string,"conta_id"?: string,"criado_em"?: string,"documento"?: string,"lead_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "lead_documentos_lead_id_conta_id_fkey"
      columns: ["lead_id","conta_id"]
isOneToOne: false
      referencedRelation: "lead_totais"
      referencedColumns: ["lead_id","conta_id"]
    },{
      foreignKeyName: "lead_documentos_lead_id_conta_id_fkey"
      columns: ["lead_id","conta_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"lead_movimentos": {
                  Row: {
                    "campo": string | null,"conta_id": string,"criado_em": string,"de_etapa_id": string | null,"de_etapa_nome": string | null,"id": string,"lead_id": string,"motivo": Database["public"]['Enums']["movimento_motivo"] | null,"negocio_id": string | null,"para_etapa_id": string | null,"para_etapa_nome": string | null,"tipo": Database["public"]['Enums']["lead_evento_tipo"],"usuario_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "campo"?: string | null,"conta_id": string,"criado_em"?: string,"de_etapa_id"?: string | null,"de_etapa_nome"?: string | null,"id"?: string,"lead_id": string,"motivo"?: Database["public"]['Enums']["movimento_motivo"] | null,"negocio_id"?: string | null,"para_etapa_id"?: string | null,"para_etapa_nome"?: string | null,"tipo"?: Database["public"]['Enums']["lead_evento_tipo"],"usuario_id"?: string | null
                  }
                  Update: {
                    "campo"?: string | null,"conta_id"?: string,"criado_em"?: string,"de_etapa_id"?: string | null,"de_etapa_nome"?: string | null,"id"?: string,"lead_id"?: string,"motivo"?: Database["public"]['Enums']["movimento_motivo"] | null,"negocio_id"?: string | null,"para_etapa_id"?: string | null,"para_etapa_nome"?: string | null,"tipo"?: Database["public"]['Enums']["lead_evento_tipo"],"usuario_id"?: string | null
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
      referencedRelation: "lead_totais"
      referencedColumns: ["lead_id","conta_id"]
    },{
      foreignKeyName: "lead_movimentos_lead_id_conta_id_fkey"
      columns: ["lead_id","conta_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "lead_movimentos_negocio_id_fkey"
      columns: ["negocio_id"]
isOneToOne: false
      referencedRelation: "negocios"
      referencedColumns: ["id"]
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
      referencedRelation: "lead_totais"
      referencedColumns: ["lead_id","conta_id"]
    },{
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
                },"lead_telefones": {
                  Row: {
                    "atualizado_em": string,"conta_id": string,"criado_em": string,"id": string,"lead_id": string,"numero": string,"rotulo": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "atualizado_em"?: string,"conta_id": string,"criado_em"?: string,"id"?: string,"lead_id": string,"numero": string,"rotulo"?: string | null
                  }
                  Update: {
                    "atualizado_em"?: string,"conta_id"?: string,"criado_em"?: string,"id"?: string,"lead_id"?: string,"numero"?: string,"rotulo"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "lead_telefones_lead_id_conta_id_fkey"
      columns: ["lead_id","conta_id"]
isOneToOne: false
      referencedRelation: "lead_totais"
      referencedColumns: ["lead_id","conta_id"]
    },{
      foreignKeyName: "lead_telefones_lead_id_conta_id_fkey"
      columns: ["lead_id","conta_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"leads": {
                  Row: {
                    "aniversario_ano": number | null,"aniversario_dia": number | null,"aniversario_mes": number | null,"bairro": string | null,"cep": string | null,"cidade": string | null,"complemento": string | null,"conta_id": string,"criado_em": string,"documento_mascarado": string | null,"email": string | null,"empresa": string | null,"etapa_id": string | null,"foto_atualizada_em": string | null,"foto_path": string | null,"funil_id": string | null,"id": string,"logradouro": string | null,"nome": string | null,"numero": string | null,"responsavel_id": string | null,"telefone": string,"uf": string | null,"ultima_mensagem_em": string | null,"aniversario_md": number | null,"lead_totais": {
              "conta_id": string,
"em_aberto": number | null,
"ganho": number | null,
"lead_id": string,
"perdido": number | null
            } | null
                  }
                  ComputedFields: "aniversario_md" | "lead_totais"
                  Insert: {
                    "aniversario_ano"?: number | null,"aniversario_dia"?: number | null,"aniversario_mes"?: number | null,"bairro"?: string | null,"cep"?: string | null,"cidade"?: string | null,"complemento"?: string | null,"conta_id": string,"criado_em"?: string,"documento_mascarado"?: string | null,"email"?: string | null,"empresa"?: string | null,"etapa_id"?: string | null,"foto_atualizada_em"?: string | null,"foto_path"?: string | null,"funil_id"?: string | null,"id"?: string,"logradouro"?: string | null,"nome"?: string | null,"numero"?: string | null,"responsavel_id"?: string | null,"telefone": string,"uf"?: string | null,"ultima_mensagem_em"?: string | null
                  }
                  Update: {
                    "aniversario_ano"?: number | null,"aniversario_dia"?: number | null,"aniversario_mes"?: number | null,"bairro"?: string | null,"cep"?: string | null,"cidade"?: string | null,"complemento"?: string | null,"conta_id"?: string,"criado_em"?: string,"documento_mascarado"?: string | null,"email"?: string | null,"empresa"?: string | null,"etapa_id"?: string | null,"foto_atualizada_em"?: string | null,"foto_path"?: string | null,"funil_id"?: string | null,"id"?: string,"logradouro"?: string | null,"nome"?: string | null,"numero"?: string | null,"responsavel_id"?: string | null,"telefone"?: string,"uf"?: string | null,"ultima_mensagem_em"?: string | null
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
    },{
      foreignKeyName: "leads_responsavel_fk"
      columns: ["conta_id","responsavel_id"]
isOneToOne: false
      referencedRelation: "membros"
      referencedColumns: ["conta_id","usuario_id"]
    }
                  ]
                },"membros": {
                  Row: {
                    "cargo_id": string,"conta_id": string,"criado_em": string,"email": string,"foto_path": string | null,"nome": string,"nome_assinatura": string | null,"usuario_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cargo_id": string,"conta_id": string,"criado_em"?: string,"email": string,"foto_path"?: string | null,"nome": string,"nome_assinatura"?: string | null,"usuario_id": string
                  }
                  Update: {
                    "cargo_id"?: string,"conta_id"?: string,"criado_em"?: string,"email"?: string,"foto_path"?: string | null,"nome"?: string,"nome_assinatura"?: string | null,"usuario_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "membros_cargo_fk"
      columns: ["cargo_id","conta_id"]
isOneToOne: false
      referencedRelation: "cargos"
      referencedColumns: ["id","conta_id"]
    },{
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
      foreignKeyName: "mensagem_reacoes_mensagem_id_conta_id_fkey"
      columns: ["mensagem_id","conta_id"]
isOneToOne: false
      referencedRelation: "mensagens"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"mensagens": {
                  Row: {
                    "apagada_em": string | null,"assinatura": string | null,"citacao_externo_id": string | null,"citacao_previa": string | null,"conta_id": string,"conversa_id": string,"criado_em": string,"dados": Json | null,"direcao": Database["public"]['Enums']["mensagem_direcao"],"editada_em": string | null,"enviado_por": string | null,"erro": string | null,"externo_id": string | null,"id": string,"midia_mime": string | null,"midia_nome": string | null,"midia_path": string | null,"origem": Database["public"]['Enums']["mensagem_origem"],"responde_a_id": string | null,"status": Database["public"]['Enums']["mensagem_status"],"tentado_em": string,"texto": string | null,"texto_anterior": string | null,"tipo": Database["public"]['Enums']["mensagem_tipo"],"transcricao": string | null,"transcricao_status": Database["public"]['Enums']["transcricao_status"] | null
                  }
                  ComputedFields: never
                  Insert: {
                    "apagada_em"?: string | null,"assinatura"?: string | null,"citacao_externo_id"?: string | null,"citacao_previa"?: string | null,"conta_id": string,"conversa_id": string,"criado_em"?: string,"dados"?: Json | null,"direcao": Database["public"]['Enums']["mensagem_direcao"],"editada_em"?: string | null,"enviado_por"?: string | null,"erro"?: string | null,"externo_id"?: string | null,"id"?: string,"midia_mime"?: string | null,"midia_nome"?: string | null,"midia_path"?: string | null,"origem": Database["public"]['Enums']["mensagem_origem"],"responde_a_id"?: string | null,"status": Database["public"]['Enums']["mensagem_status"],"tentado_em"?: string,"texto"?: string | null,"texto_anterior"?: string | null,"tipo": Database["public"]['Enums']["mensagem_tipo"],"transcricao"?: string | null,"transcricao_status"?: Database["public"]['Enums']["transcricao_status"] | null
                  }
                  Update: {
                    "apagada_em"?: string | null,"assinatura"?: string | null,"citacao_externo_id"?: string | null,"citacao_previa"?: string | null,"conta_id"?: string,"conversa_id"?: string,"criado_em"?: string,"dados"?: Json | null,"direcao"?: Database["public"]['Enums']["mensagem_direcao"],"editada_em"?: string | null,"enviado_por"?: string | null,"erro"?: string | null,"externo_id"?: string | null,"id"?: string,"midia_mime"?: string | null,"midia_nome"?: string | null,"midia_path"?: string | null,"origem"?: Database["public"]['Enums']["mensagem_origem"],"responde_a_id"?: string | null,"status"?: Database["public"]['Enums']["mensagem_status"],"tentado_em"?: string,"texto"?: string | null,"texto_anterior"?: string | null,"tipo"?: Database["public"]['Enums']["mensagem_tipo"],"transcricao"?: string | null,"transcricao_status"?: Database["public"]['Enums']["transcricao_status"] | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "mensagens_conversa_id_conta_id_fkey"
      columns: ["conversa_id","conta_id"]
isOneToOne: false
      referencedRelation: "conversas"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "mensagens_responde_a_fk"
      columns: ["responde_a_id","conta_id"]
isOneToOne: false
      referencedRelation: "mensagens"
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
      foreignKeyName: "mensagens_agendadas_mensagem_id_conta_id_fkey"
      columns: ["mensagem_id","conta_id"]
isOneToOne: false
      referencedRelation: "mensagens"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"negocio_arquivos": {
                  Row: {
                    "conta_id": string,"criado_em": string,"enviado_por": string | null,"id": string,"mime": string,"negocio_id": string,"nome": string,"path": string,"tamanho": number
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"criado_em"?: string,"enviado_por"?: string | null,"id"?: string,"mime": string,"negocio_id": string,"nome": string,"path": string,"tamanho": number
                  }
                  Update: {
                    "conta_id"?: string,"criado_em"?: string,"enviado_por"?: string | null,"id"?: string,"mime"?: string,"negocio_id"?: string,"nome"?: string,"path"?: string,"tamanho"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "negocio_arquivos_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "negocio_arquivos_negocio_id_conta_id_fkey"
      columns: ["negocio_id","conta_id"]
isOneToOne: false
      referencedRelation: "negocios"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"negocio_atividades": {
                  Row: {
                    "atualizado_em": string,"conta_id": string,"criado_em": string,"criado_por": string | null,"feita_em": string | null,"feita_por": string | null,"id": string,"negocio_id": string,"responsavel_id": string | null,"titulo": string,"vence_em": string
                  }
                  ComputedFields: never
                  Insert: {
                    "atualizado_em"?: string,"conta_id": string,"criado_em"?: string,"criado_por"?: string | null,"feita_em"?: string | null,"feita_por"?: string | null,"id"?: string,"negocio_id": string,"responsavel_id"?: string | null,"titulo": string,"vence_em": string
                  }
                  Update: {
                    "atualizado_em"?: string,"conta_id"?: string,"criado_em"?: string,"criado_por"?: string | null,"feita_em"?: string | null,"feita_por"?: string | null,"id"?: string,"negocio_id"?: string,"responsavel_id"?: string | null,"titulo"?: string,"vence_em"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "negocio_atividades_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "negocio_atividades_conta_id_responsavel_id_fkey"
      columns: ["conta_id","responsavel_id"]
isOneToOne: false
      referencedRelation: "membros"
      referencedColumns: ["conta_id","usuario_id"]
    },{
      foreignKeyName: "negocio_atividades_negocio_id_conta_id_fkey"
      columns: ["negocio_id","conta_id"]
isOneToOne: false
      referencedRelation: "negocios"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"negocio_campo_valores": {
                  Row: {
                    "atualizado_em": string,"atualizado_por": string | null,"campo_id": string,"conta_id": string,"negocio_id": string,"valor": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "atualizado_em"?: string,"atualizado_por"?: string | null,"campo_id": string,"conta_id": string,"negocio_id": string,"valor": NonNullable<Json>
                  }
                  Update: {
                    "atualizado_em"?: string,"atualizado_por"?: string | null,"campo_id"?: string,"conta_id"?: string,"negocio_id"?: string,"valor"?: NonNullable<Json>
                  }
                  Relationships: [
                    {
      foreignKeyName: "negocio_campo_valores_campo_id_conta_id_fkey"
      columns: ["campo_id","conta_id"]
isOneToOne: false
      referencedRelation: "funil_campos"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "negocio_campo_valores_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "negocio_campo_valores_negocio_id_conta_id_fkey"
      columns: ["negocio_id","conta_id"]
isOneToOne: false
      referencedRelation: "negocios"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"negocio_itens": {
                  Row: {
                    "atualizado_em": string,"conta_id": string,"criado_em": string,"id": string,"negocio_id": string,"preco": number,"produto_id": string,"quantidade": number
                  }
                  ComputedFields: never
                  Insert: {
                    "atualizado_em"?: string,"conta_id": string,"criado_em"?: string,"id"?: string,"negocio_id": string,"preco": number,"produto_id": string,"quantidade": number
                  }
                  Update: {
                    "atualizado_em"?: string,"conta_id"?: string,"criado_em"?: string,"id"?: string,"negocio_id"?: string,"preco"?: number,"produto_id"?: string,"quantidade"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "negocio_itens_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "negocio_itens_negocio_id_conta_id_fkey"
      columns: ["negocio_id","conta_id"]
isOneToOne: false
      referencedRelation: "negocios"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "negocio_itens_produto_id_conta_id_fkey"
      columns: ["produto_id","conta_id"]
isOneToOne: false
      referencedRelation: "produtos"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"negocios": {
                  Row: {
                    "atualizado_em": string,"conta_id": string,"criado_em": string,"criado_por": string | null,"etapa_id": string,"fechado_em": string | null,"funil_id": string,"ganho_por": string | null,"id": string,"lead_id": string,"numero": number,"titulo": string | null,"ultima_mensagem_em": string | null,"valor": number | null,"valor_manual": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "atualizado_em"?: string,"conta_id": string,"criado_em"?: string,"criado_por"?: string | null,"etapa_id": string,"fechado_em"?: string | null,"funil_id": string,"ganho_por"?: string | null,"id"?: string,"lead_id": string,"numero"?: number,"titulo"?: string | null,"ultima_mensagem_em"?: string | null,"valor"?: number | null,"valor_manual"?: boolean
                  }
                  Update: {
                    "atualizado_em"?: string,"conta_id"?: string,"criado_em"?: string,"criado_por"?: string | null,"etapa_id"?: string,"fechado_em"?: string | null,"funil_id"?: string,"ganho_por"?: string | null,"id"?: string,"lead_id"?: string,"numero"?: number,"titulo"?: string | null,"ultima_mensagem_em"?: string | null,"valor"?: number | null,"valor_manual"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "negocios_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "negocios_etapa_id_funil_id_fkey"
      columns: ["etapa_id","funil_id"]
isOneToOne: false
      referencedRelation: "etapas"
      referencedColumns: ["id","funil_id"]
    },{
      foreignKeyName: "negocios_funil_id_conta_id_fkey"
      columns: ["funil_id","conta_id"]
isOneToOne: false
      referencedRelation: "funis"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "negocios_lead_id_conta_id_fkey"
      columns: ["lead_id","conta_id"]
isOneToOne: false
      referencedRelation: "lead_totais"
      referencedColumns: ["lead_id","conta_id"]
    },{
      foreignKeyName: "negocios_lead_id_conta_id_fkey"
      columns: ["lead_id","conta_id"]
isOneToOne: false
      referencedRelation: "leads"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"nota_mencoes": {
                  Row: {
                    "conta_id": string,"conversa_id": string,"criado_em": string,"id": string,"lida_em": string | null,"nota_id": string,"usuario_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"conversa_id": string,"criado_em"?: string,"id"?: string,"lida_em"?: string | null,"nota_id": string,"usuario_id": string
                  }
                  Update: {
                    "conta_id"?: string,"conversa_id"?: string,"criado_em"?: string,"id"?: string,"lida_em"?: string | null,"nota_id"?: string,"usuario_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "nota_mencoes_conta_id_usuario_id_fkey"
      columns: ["conta_id","usuario_id"]
isOneToOne: false
      referencedRelation: "membros"
      referencedColumns: ["conta_id","usuario_id"]
    },{
      foreignKeyName: "nota_mencoes_conversa_id_conta_id_fkey"
      columns: ["conversa_id","conta_id"]
isOneToOne: false
      referencedRelation: "conversas"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "nota_mencoes_nota_id_conta_id_fkey"
      columns: ["nota_id","conta_id"]
isOneToOne: false
      referencedRelation: "notas_internas"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"notas_internas": {
                  Row: {
                    "autor_id": string | null,"conta_id": string,"conversa_id": string,"criado_em": string,"id": string,"mencoes": (string)[],"texto": string
                  }
                  ComputedFields: never
                  Insert: {
                    "autor_id"?: string | null,"conta_id": string,"conversa_id": string,"criado_em"?: string,"id"?: string,"mencoes"?: (string)[],"texto": string
                  }
                  Update: {
                    "autor_id"?: string | null,"conta_id"?: string,"conversa_id"?: string,"criado_em"?: string,"id"?: string,"mencoes"?: (string)[],"texto"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notas_internas_conta_id_autor_id_fkey"
      columns: ["conta_id","autor_id"]
isOneToOne: false
      referencedRelation: "membros"
      referencedColumns: ["conta_id","usuario_id"]
    },{
      foreignKeyName: "notas_internas_conversa_id_conta_id_fkey"
      columns: ["conversa_id","conta_id"]
isOneToOne: false
      referencedRelation: "conversas"
      referencedColumns: ["id","conta_id"]
    }
                  ]
                },"produtos": {
                  Row: {
                    "arquivado_em": string | null,"atualizado_em": string,"conta_id": string,"criado_em": string,"id": string,"nome": string,"preco": number
                  }
                  ComputedFields: never
                  Insert: {
                    "arquivado_em"?: string | null,"atualizado_em"?: string,"conta_id": string,"criado_em"?: string,"id"?: string,"nome": string,"preco": number
                  }
                  Update: {
                    "arquivado_em"?: string | null,"atualizado_em"?: string,"conta_id"?: string,"criado_em"?: string,"id"?: string,"nome"?: string,"preco"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "produtos_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    }
                  ]
                },"respostas_fora_horario": {
                  Row: {
                    "ativo": boolean,"atualizado_em": string,"atualizado_por": string | null,"conta_id": string,"mensagem": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ativo"?: boolean,"atualizado_em"?: string,"atualizado_por"?: string | null,"conta_id": string,"mensagem"?: string
                  }
                  Update: {
                    "ativo"?: boolean,"atualizado_em"?: string,"atualizado_por"?: string | null,"conta_id"?: string,"mensagem"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "respostas_fora_horario_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: true
      referencedRelation: "contas"
      referencedColumns: ["id"]
    }
                  ]
                },"respostas_fora_horario_envios": {
                  Row: {
                    "conta_id": string,"conversa_id": string,"criado_em": string,"mensagem_id": string | null,"mensagem_recebida_id": string | null,"periodo_inicio": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conta_id": string,"conversa_id": string,"criado_em"?: string,"mensagem_id"?: string | null,"mensagem_recebida_id"?: string | null,"periodo_inicio": string
                  }
                  Update: {
                    "conta_id"?: string,"conversa_id"?: string,"criado_em"?: string,"mensagem_id"?: string | null,"mensagem_recebida_id"?: string | null,"periodo_inicio"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "respostas_fora_horario_envios_conversa_id_conta_id_fkey"
      columns: ["conversa_id","conta_id"]
isOneToOne: false
      referencedRelation: "conversas"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "respostas_fora_horario_envios_mensagem_id_conta_id_fkey"
      columns: ["mensagem_id","conta_id"]
isOneToOne: false
      referencedRelation: "mensagens"
      referencedColumns: ["id","conta_id"]
    },{
      foreignKeyName: "respostas_fora_horario_envios_mensagem_recebida_id_conta_i_fkey"
      columns: ["mensagem_recebida_id","conta_id"]
isOneToOne: false
      referencedRelation: "mensagens"
      referencedColumns: ["id","conta_id"]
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
                    "conexao_id": string,"conta_id": string,"usuario_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "conexao_id": string,"conta_id": string,"usuario_id": string
                  }
                  Update: {
                    "conexao_id"?: string,"conta_id"?: string,"usuario_id"?: string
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
            "lead_totais": {
                  Row: {
                    "conta_id": string,"em_aberto": number | null,"ganho": number | null,"lead_id": string,"perdido": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "leads_conta_id_fkey"
      columns: ["conta_id"]
isOneToOne: false
      referencedRelation: "contas"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "abrir_atendimento":
{ Args: { "p_conta_id": string,"p_conversa_id": string,"p_motivo"?: string,"p_usuario_id": string }; Returns: {
              "aberto_em": string,
"aberto_por": string | null,
"conta_id": string,
"conversa_id": string,
"finalizado_em": string | null,
"finalizado_por": string | null,
"id": string,
"numero": number
            }
                          SetofOptions: {
        from: "*"
        to: "atendimentos"
        isOneToOne: true
        isSetofReturn: false
      } },
"adicionar_anotacao":
{ Args: { "p_conta_id": string,"p_lead_id": string,"p_texto": string,"p_usuario_id": string }; Returns: string
                           },
"adicionar_telefone_lead":
{ Args: { "p_conta_id": string,"p_lead_id": string,"p_numero": string,"p_rotulo": string,"p_usuario_id": string }; Returns: string
                           },
"alcance_do_membro":
{ Args: { "p_usuario_id": string }; Returns: {
              "funil_ids": (string)[],"leads": string,"todos_funis": boolean
            }[]
                           },
"alterar_telefone_lead":
{ Args: { "p_conta_id": string,"p_numero": string,"p_rotulo": string,"p_telefone_id": string,"p_usuario_id": string }; Returns: undefined
                           },
"aniversario_md":
{ Args: { "": Database["public"]['Tables']["leads"]['Row'] }; Returns: { error: true } & "the function public.aniversario_md with parameter or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache"
                           },
"apagar_anotacao":
{ Args: { "p_anotacao_id": string,"p_conta_id": string,"p_usuario_id": string }; Returns: undefined
                           },
"apagar_mensagem_recebida":
{ Args: { "p_apagada_em"?: string,"p_conexao_id": string,"p_externo_id": string,"p_from_me"?: boolean,"p_telefone"?: string }; Returns: string
                           },
"arquivar_conversa":
{ Args: { "p_conta_id": string,"p_conversa_id": string,"p_usuario_id": string }; Returns: {
              "agendadas_canceladas": (string)[],"atendimento_id": string,"numero": number
            }[]
                           },
"ativar_automacao":
{ Args: { "p_automacao_id": string,"p_conta_id": string }; Returns: {
              "atualizado_em": string,
"conta_id": string,
"criado_em": string,
"excluido_em": string | null,
"grupo_id": string | null,
"id": string,
"nome": string,
"precisa_revisao": boolean,
"status": Database["public"]['Enums']["automacao_status"],
"versao_publicada_id": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "automacoes"
        isOneToOne: true
        isSetofReturn: false
      } },
"atribuir_responsavel_conversa":
{ Args: { "p_autor_id"?: string,"p_conta_id": string,"p_conversa_id": string,"p_so_sem_responsavel"?: boolean,"p_usuario_id": string }; Returns: {
              "aguardando_desde": string | null,
"atendimento_id": string | null,
"com_falha": boolean,
"conexao_id": string,
"conta_id": string,
"criado_em": string,
"em_automacao": boolean,
"espera_ate": string | null,
"id": string,
"lead_id": string,
"nao_lidas": number,
"responsavel_id": string | null,
"situacao": Database["public"]['Enums']["conversa_situacao"],
"ultima_mensagem_em": string | null,
"ultimo_responsavel_id": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "conversas"
        isOneToOne: false
        isSetofReturn: true
      } },
"atualizar_dados_lead":
{ Args: { "p_conta_id": string,"p_dados": Json,"p_lead_id": string,"p_usuario_id": string }; Returns: (string)[]
                           },
"atualizar_previa_se_ultima":
{ Args: { "p_mensagem_id": string,"p_previa": string }; Returns: undefined
                           },
"atualizar_status_mensagem":
{ Args: { "p_conexao_id": string,"p_externo_id": string,"p_status": Database["public"]['Enums']["mensagem_status"] }; Returns: number
                           },
"automacao_aplicar_tag":
{ Args: { "p_conta_id": string,"p_execucao_id": string,"p_lease_segundos"?: number,"p_no_id": string,"p_proximo_no"?: string,"p_tag_id": string,"p_trava_token": string }; Returns: boolean
                           },
"automacao_avancar":
{ Args: { "p_esperando"?: Json,"p_etapa_referencia"?: string,"p_execucao_id": string,"p_lease_segundos"?: number,"p_motivo_fim"?: string,"p_passo_detalhe"?: string,"p_passo_id"?: string,"p_passo_mensagem_id"?: string,"p_passo_no_id"?: string,"p_passo_no_tipo"?: string,"p_passo_saida"?: string,"p_passo_status"?: Database["public"]['Enums']["automacao_passo_status"],"p_proximo_em"?: string,"p_proximo_no": string,"p_soltar_lease"?: boolean,"p_status"?: Database["public"]['Enums']["automacao_execucao_status"],"p_trava_token": string }; Returns: undefined
                           },
"automacao_checar_saida":
{ Args: { "p_execucao_id": string }; Returns: string
                           },
"automacao_conferir_lease":
{ Args: { "p_execucao_id": string,"p_trava_token": string }; Returns: {
              "atualizado_em": string,
"automacao_id": string,
"conexao_id": string | null,
"conta_id": string,
"conversa_id": string | null,
"disparado_por": string | null,
"esperando": Json | null,
"etapa_referencia": string | null,
"evento_id": number | null,
"finalizado_em": string | null,
"id": string,
"iniciado_em": string,
"lead_id": string,
"motivo_fim": string | null,
"negocio_id": string | null,
"no_atual": string | null,
"pausada": boolean,
"proximo_em": string | null,
"status": Database["public"]['Enums']["automacao_execucao_status"],
"tentativas": number,
"trava_ate": string | null,
"trava_token": string | null,
"ultimo_erro": string | null,
"versao_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "automacao_execucoes"
        isOneToOne: true
        isSetofReturn: false
      } },
"automacao_definir_responsavel":
{ Args: { "p_conta_id": string,"p_execucao_id": string,"p_lease_segundos"?: number,"p_no_id": string,"p_proximo_no"?: string,"p_so_sem_responsavel"?: boolean,"p_trava_token": string,"p_usuario_id": string }; Returns: {
              "detalhe": string,"status": Database["public"]['Enums']["automacao_passo_status"],"usuario_id": string
            }[]
                           },
"automacao_devolver_lease":
{ Args: { "p_execucao_id": string,"p_trava_token": string }; Returns: undefined
                           },
"automacao_envios_24h":
{ Args: { "p_lead_id": string }; Returns: number
                           },
"automacao_finalizar_atendimento":
{ Args: { "p_conta_id": string,"p_execucao_id": string,"p_lease_segundos"?: number,"p_no_id": string,"p_proximo_no"?: string,"p_trava_token": string }; Returns: {
              "detalhe": string,"numero": number,"status": Database["public"]['Enums']["automacao_passo_status"]
            }[]
                           },
"automacao_gatilho_casa":
{ Args: { "p_automacao_id": string,"p_config": Json,"p_dados": Json,"p_texto": string,"p_tipo": Database["public"]['Enums']["automacao_gatilho_tipo"] }; Returns: boolean
                           },
"automacao_iniciar_envio":
{ Args: { "p_conta_id": string,"p_execucao_id": string,"p_midia_mime"?: string,"p_midia_nome"?: string,"p_midia_path"?: string,"p_no_id": string,"p_teto_24h"?: number,"p_texto": string,"p_tipo": Database["public"]['Enums']["mensagem_tipo"],"p_trava_token": string }; Returns: {
              "mensagem_id": string,"passo_id": string,"status": string
            }[]
                           },
"automacao_marcar_envio":
{ Args: { "p_execucao_id": string,"p_passo_id": string,"p_trava_token": string }; Returns: undefined
                           },
"automacao_mover_etapa":
{ Args: { "p_conta_id": string,"p_etapa_id": string,"p_execucao_id": string,"p_lease_segundos"?: number,"p_no_id": string,"p_proximo_no"?: string,"p_trava_token": string }; Returns: boolean
                           },
"automacao_no_inicial":
{ Args: { "p_grafo": Json }; Returns: string
                           },
"automacao_registrar_passo":
{ Args: { "p_detalhe"?: string,"p_execucao_id": string,"p_mensagem_id"?: string,"p_no_id": string,"p_no_tipo": string,"p_passo_id"?: string,"p_saida"?: string,"p_status": Database["public"]['Enums']["automacao_passo_status"],"p_trava_token": string }; Returns: string
                           },
"automacao_remover_tag":
{ Args: { "p_conta_id": string,"p_execucao_id": string,"p_lease_segundos"?: number,"p_no_id": string,"p_proximo_no"?: string,"p_tag_id": string,"p_trava_token": string }; Returns: boolean
                           },
"automacao_reservar_envio":
{ Args: { "p_conexao_id": string,"p_intervalo_ms"?: number }; Returns: string
                           },
"automacao_rodizio":
{ Args: { "p_conta_id": string,"p_execucao_id": string,"p_lease_segundos"?: number,"p_no_id": string,"p_proximo_no"?: string,"p_so_sem_responsavel"?: boolean,"p_trava_token": string,"p_usuario_ids": (string)[] }; Returns: {
              "detalhe": string,"status": Database["public"]['Enums']["automacao_passo_status"],"usuario_id": string
            }[]
                           },
"automacao_soltar_lease":
{ Args: { "p_erro"?: string,"p_execucao_id": string,"p_trava_token": string }; Returns: Database["public"]['Enums']["automacao_execucao_status"]
                           },
"automacao_travar_contexto":
{ Args: { "p_conta_id": string,"p_execucao_id": string }; Returns: {
              "atualizado_em": string,
"automacao_id": string,
"conexao_id": string | null,
"conta_id": string,
"conversa_id": string | null,
"disparado_por": string | null,
"esperando": Json | null,
"etapa_referencia": string | null,
"evento_id": number | null,
"finalizado_em": string | null,
"id": string,
"iniciado_em": string,
"lead_id": string,
"motivo_fim": string | null,
"negocio_id": string | null,
"no_atual": string | null,
"pausada": boolean,
"proximo_em": string | null,
"status": Database["public"]['Enums']["automacao_execucao_status"],
"tentativas": number,
"trava_ate": string | null,
"trava_token": string | null,
"ultimo_erro": string | null,
"versao_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "automacao_execucoes"
        isOneToOne: true
        isSetofReturn: false
      } },
"automacao_travar_lead_da_execucao":
{ Args: { "p_conta_id": string,"p_execucao_id": string }; Returns: {
              "atualizado_em": string,
"automacao_id": string,
"conexao_id": string | null,
"conta_id": string,
"conversa_id": string | null,
"disparado_por": string | null,
"esperando": Json | null,
"etapa_referencia": string | null,
"evento_id": number | null,
"finalizado_em": string | null,
"id": string,
"iniciado_em": string,
"lead_id": string,
"motivo_fim": string | null,
"negocio_id": string | null,
"no_atual": string | null,
"pausada": boolean,
"proximo_em": string | null,
"status": Database["public"]['Enums']["automacao_execucao_status"],
"tentativas": number,
"trava_ate": string | null,
"trava_token": string | null,
"ultimo_erro": string | null,
"versao_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "automacao_execucoes"
        isOneToOne: true
        isSetofReturn: false
      } },
"automacoes_consumir_eventos":
{ Args: { "p_limite"?: number }; Returns: number
                           },
"automacoes_limpar_eventos":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"automacoes_reivindicar":
{ Args: { "p_lease_segundos"?: number,"p_limite"?: number,"p_por_conta"?: number }; Returns: {
              "agora_banco": string,"automacao_id": string,"conexao_id": string,"conta_id": string,"conversa_id": string,"esperando": Json,"etapa_referencia": string,"gatilho_tipo": Database["public"]['Enums']["automacao_gatilho_tipo"],"grafo": Json,"id": string,"iniciado_em": string,"lead_id": string,"no_atual": string,"passo_final_saida": string,"passo_final_status": Database["public"]['Enums']["automacao_passo_status"],"passo_iniciado_id": string,"passo_iniciado_mensagem_id": string,"passo_iniciado_provedor_em": string,"saida": Json,"status": Database["public"]['Enums']["automacao_execucao_status"],"tentativas": number,"trava_ate": string,"trava_token": string,"versao_id": string
            }[]
                           },
"cancelar_troca_email":
{ Args: { "p_usuario_id": string }; Returns: boolean
                           },
"cargo_do_membro":
{ Args: { "p_conta_id": string,"p_usuario_id": string }; Returns: {
              "acesso_total": boolean,"edita_lead": boolean
            }[]
                           },
"colocar_em_espera":
{ Args: { "p_ate"?: string,"p_conta_id": string,"p_conversa_id": string,"p_usuario_id": string }; Returns: undefined
                           },
"confirmar_envio":
{ Args: { "p_conta_id": string,"p_externo_id": string,"p_mensagem_id": string }; Returns: undefined
                           },
"consumir_uso_ia":
{ Args: { "p_conta_id": string,"p_limite_dia": number,"p_limite_minuto": number,"p_tipo": Database["public"]['Enums']["ia_uso_tipo"],"p_usuario_id": string }; Returns: string
                           },
"consumir_uso_transcricao":
{ Args: { "p_conta_id": string,"p_conversa_id": string,"p_limite_conversa": number,"p_limite_dia": number }; Returns: string
                           },
"contexto_resposta_fora_horario":
{ Args: { "p_agora"?: string,"p_conta_id": string,"p_conversa_id": string,"p_mensagem_id": string }; Returns: {
              "lead_nome": string,"mensagem": string,"periodo_inicio": string,"proxima_abertura": string
            }[]
                           },
"conversa_aguardando_desde":
{ Args: { "p_conversa_id": string }; Returns: string
                           },
"conversa_aguardando_resposta":
{ Args: { "p_conversa_id": string }; Returns: boolean
                           },
"conversa_finalizar":
{ Args: { "p_conversa_id": string,"p_usuario_id": string }; Returns: {
              "atendimento_id": string,"numero": number,"responsavel_anterior": string
            }[]
                           },
"conversa_recalcular_com_falha":
{ Args: { "p_conversa_id": string }; Returns: undefined
                           },
"conversa_recalcular_em_automacao":
{ Args: { "p_conversa_id": string }; Returns: undefined
                           },
"conversa_registrar_evento":
{ Args: { "p_conversa_id": string,"p_dados"?: Json,"p_tipo": Database["public"]['Enums']["conversa_evento_tipo"],"p_usuario_id"?: string }; Returns: undefined
                           },
"conversa_travar":
{ Args: { "p_conta_id": string,"p_conversa_id": string }; Returns: {
              "aguardando_desde": string | null,
"atendimento_id": string | null,
"com_falha": boolean,
"conexao_id": string,
"conta_id": string,
"criado_em": string,
"em_automacao": boolean,
"espera_ate": string | null,
"id": string,
"lead_id": string,
"nao_lidas": number,
"responsavel_id": string | null,
"situacao": Database["public"]['Enums']["conversa_situacao"],
"ultima_mensagem_em": string | null,
"ultimo_responsavel_id": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "conversas"
        isOneToOne: true
        isSetofReturn: false
      } },
"cor_padrao_etapa":
{ Args: { "p_indice": number,"p_tipo": Database["public"]['Enums']["etapa_tipo"] }; Returns: string
                           },
"criar_cargos_padrao":
{ Args: { "p_conta_id": string }; Returns: string
                           },
"criar_conta":
{ Args: { "p_email": string,"p_nome": string,"p_nome_conta": string,"p_usuario_id": string }; Returns: string
                           },
"criar_funil":
{ Args: { "p_conta_id": string,"p_nome": string }; Returns: string
                           },
"criar_negocio":
{ Args: { "p_conta_id": string,"p_etapa_id": string,"p_lead_id": string,"p_motivo": Database["public"]['Enums']["movimento_motivo"],"p_titulo": string,"p_usuario_id": string,"p_valor": number }; Returns: string
                           },
"dashboard":
{ Args: { "p_conta_id": string,"p_fim": string,"p_funil_id": string,"p_funil_ids"?: (string)[],"p_inicio": string }; Returns: Json
                           },
"definir_midia":
{ Args: { "p_conta_id": string,"p_mensagem_id": string,"p_mime": string,"p_nome"?: string,"p_path": string }; Returns: undefined
                           },
"desarquivar_conversa":
{ Args: { "p_conta_id": string,"p_conversa_id": string,"p_usuario_id": string }; Returns: undefined
                           },
"desfazer_finalizacao":
{ Args: { "p_atendimento_id": string,"p_conta_id": string,"p_conversa_id": string,"p_usuario_id": string }; Returns: {
              "atendimento_id": string,"numero": number
            }[]
                           },
"disparar_automacao":
{ Args: { "p_automacao_id": string,"p_conta_id": string,"p_conversa_id"?: string,"p_lead_id": string,"p_usuario_id"?: string }; Returns: number
                           },
"duplicar_funil":
{ Args: { "p_conta_id": string,"p_funil_id": string,"p_nome": string }; Returns: string
                           },
"editar_anotacao":
{ Args: { "p_anotacao_id": string,"p_conta_id": string,"p_texto": string,"p_usuario_id": string }; Returns: undefined
                           },
"editar_mensagem_recebida":
{ Args: { "p_conexao_id": string,"p_editada_em"?: string,"p_externo_id": string,"p_from_me"?: boolean,"p_telefone"?: string,"p_texto": string }; Returns: string
                           },
"encerrar_esperas_vencidas":
{ Args: { "p_agora"?: string,"p_limite"?: number }; Returns: {
              "conta_id": string,"conversa_id": string,"responsavel_id": string
            }[]
                           },
"etapa_entrada":
{ Args: { "p_funil_id": string }; Returns: string
                           },
"excluir_automacao":
{ Args: { "p_automacao_id": string,"p_conta_id": string }; Returns: undefined
                           },
"excluir_cargo":
{ Args: { "p_cargo_id": string,"p_conta_id": string,"p_substituto_id": string }; Returns: number
                           },
"excluir_etapa":
{ Args: { "p_conta_id": string,"p_etapa_id": string,"p_mover_para": string,"p_usuario_id": string }; Returns: undefined
                           },
"excluir_lead":
{ Args: { "p_conta_id": string,"p_conversa_ids": (string)[],"p_lead_id": string }; Returns: {
              "arquivo_paths": (string)[],"conversa_ids": (string)[],"foto_path": string
            }[]
                           },
"excluir_negocio":
{ Args: { "p_conta_id": string,"p_negocio_id": string }; Returns: (string)[]
                           },
"falhar_envio":
{ Args: { "p_conta_id": string,"p_erro": string,"p_mensagem_id": string }; Returns: undefined
                           },
"finalizar_atendimento":
{ Args: { "p_conta_id": string,"p_conversa_id": string,"p_usuario_id": string }; Returns: {
              "atendimento_id": string,"numero": number,"responsavel_anterior": string
            }[]
                           },
"finalizar_atendimentos_em_massa":
{ Args: { "p_conta_id": string,"p_conversa_ids": (string)[],"p_usuario_id": string }; Returns: number
                           },
"funil_campo_opcoes_validas":
{ Args: { "p_opcoes": (string)[] }; Returns: boolean
                           },
"horario_comercial_aberto":
{ Args: { "p_conta_id": string,"p_instante"?: string }; Returns: boolean
                           },
"importar_automacoes":
{ Args: { "p_automacoes": Json,"p_conta_id": string,"p_etapas": Json,"p_funis": Json,"p_grupos": Json,"p_prefixo": string,"p_tags": Json,"p_usuario_id": string }; Returns: (string)[]
                           },
"iniciar_conversa":
{ Args: { "p_conexao_id": string,"p_conta_id": string,"p_lead_id": string,"p_usuario_id": string }; Returns: string
                           },
"inserir_negocio":
{ Args: { "p_conta_id": string,"p_criado_por": string,"p_etapa_id": string,"p_lead_id": string,"p_motivo": Database["public"]['Enums']["movimento_motivo"],"p_titulo": string,"p_usuario_id": string,"p_valor": number }; Returns: string
                           },
"lead_totais":
{ Args: { "": Database["public"]['Tables']["leads"]['Row'] }; Returns: { error: true } & "the function public.lead_totais with parameter or with a single unnamed json/jsonb parameter, but no matches were found in the schema cache"
                          SetofOptions: {
        from: "leads"
        to: "lead_totais"
        isOneToOne: true
        isSetofReturn: true
      } },
"marcar_precisa_revisao":
{ Args: { "p_automacao_id": string,"p_conta_id": string }; Returns: undefined
                           },
"mascarar_documento":
{ Args: { "p_documento": string }; Returns: string
                           },
"membro_ve_conversa":
{ Args: { "p_conversa_id": string,"p_usuario_id": string }; Returns: boolean
                           },
"mencionaveis_da_conversa":
{ Args: { "p_conta_id": string,"p_conversa_id": string }; Returns: string[]
                           },
"mensagem_do_whatsapp":
{ Args: { "p_conexao_id": string,"p_externo_id": string,"p_from_me"?: boolean,"p_telefone"?: string }; Returns: string
                           },
"meu_alcance":
{ Args: Record<PropertyKey, never>; Returns: {
              "funil_ids": (string)[],"leads": string,"todos_funis": boolean
            }[]
                           },
"meus_funis":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"minha_conta":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"mover_lead":
{ Args: { "p_conta_id": string,"p_etapa_id": string,"p_lead_id": string,"p_motivo": Database["public"]['Enums']["movimento_motivo"],"p_usuario_id"?: string }; Returns: boolean
                           },
"mover_negocio":
{ Args: { "p_conta_id": string,"p_etapa_id": string,"p_motivo": Database["public"]['Enums']["movimento_motivo"],"p_negocio_id": string,"p_usuario_id": string }; Returns: boolean
                           },
"parar_execucao":
{ Args: { "p_conta_id": string,"p_execucao_id": string,"p_motivo": string }; Returns: boolean
                           },
"pausar_automacao":
{ Args: { "p_automacao_id": string,"p_conta_id": string }; Returns: {
              "atualizado_em": string,
"conta_id": string,
"criado_em": string,
"excluido_em": string | null,
"grupo_id": string | null,
"id": string,
"nome": string,
"precisa_revisao": boolean,
"status": Database["public"]['Enums']["automacao_status"],
"versao_publicada_id": string | null
            }
                          SetofOptions: {
        from: "*"
        to: "automacoes"
        isOneToOne: true
        isSetofReturn: false
      } },
"periodo_resposta_fora_horario":
{ Args: { "p_agora"?: string,"p_conta_id": string,"p_conversa_id": string,"p_mensagem_id": string }; Returns: string
                           },
"pode_ver_conversa":
{ Args: { "p_conversa_id": string }; Returns: boolean
                           },
"pode_ver_lead":
{ Args: { "p_lead_id": string }; Returns: boolean
                           },
"preencher_responsavel_dos_leads":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"previa_citacao":
{ Args: { "p_midia_nome": string,"p_texto": string,"p_tipo": Database["public"]['Enums']["mensagem_tipo"] }; Returns: string
                           },
"previa_mensagem":
{ Args: { "p_texto": string,"p_tipo": Database["public"]['Enums']["mensagem_tipo"] }; Returns: string
                           },
"proxima_abertura":
{ Args: { "p_conta_id": string,"p_instante"?: string }; Returns: string
                           },
"publicar_automacao":
{ Args: { "p_automacao_id": string,"p_base_atualizado_em"?: string,"p_conta_id": string,"p_gatilho_config": Json,"p_gatilho_tipo": Database["public"]['Enums']["automacao_gatilho_tipo"],"p_grafo": Json,"p_reentrada": Database["public"]['Enums']["automacao_reentrada"],"p_saida": Json,"p_usuario_id": string }; Returns: string
                           },
"reabrir_atendimento":
{ Args: { "p_conta_id": string,"p_conversa_id": string,"p_usuario_id": string }; Returns: {
              "atendimento_id": string,"numero": number
            }[]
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
"registrar_chamada_perdida":
{ Args: { "p_conexao_id": string,"p_criado_em"?: string,"p_externo_id": string,"p_origem"?: string,"p_telefone": string,"p_video"?: boolean }; Returns: {
              "conversa_id": string,"duplicada": boolean,"lead_id": string,"mensagem_id": string
            }[]
                           },
"registrar_evento_lead":
{ Args: { "p_campo"?: string,"p_conta_id": string,"p_lead_id": string,"p_tipo": Database["public"]['Enums']["lead_evento_tipo"],"p_usuario_id": string }; Returns: undefined
                           },
"registrar_mensagem_enviada":
{ Args: { "p_agendada"?: boolean,"p_assinatura"?: string,"p_conta_id": string,"p_conversa_id": string,"p_midia_mime"?: string,"p_midia_nome"?: string,"p_midia_path"?: string,"p_origem"?: Database["public"]['Enums']["mensagem_origem"],"p_responde_a_id"?: string,"p_texto": string,"p_tipo": Database["public"]['Enums']["mensagem_tipo"],"p_usuario_id": string }; Returns: string
                           },
"registrar_mensagem_recebida":
{ Args: { "p_citacao_externo_id"?: string,"p_citacao_previa"?: string,"p_conexao_id": string,"p_criado_em"?: string,"p_dados"?: Json,"p_externo_id": string,"p_from_me": boolean,"p_midia_mime"?: string,"p_midia_nome"?: string,"p_midia_path"?: string,"p_nome": string,"p_telefone": string,"p_texto": string,"p_tipo": Database["public"]['Enums']["mensagem_tipo"] }; Returns: {
              "conversa_id": string,"duplicada": boolean,"lead_criado": boolean,"lead_id": string,"mensagem_id": string,"reentrou": boolean
            }[]
                           },
"registrar_nota_interna":
{ Args: { "p_autor_id": string,"p_conta_id": string,"p_conversa_id": string,"p_mencoes"?: (string)[],"p_texto": string }; Returns: {
              "ignoradas": (string)[],"mencionados": (string)[],"nota_id": string
            }[]
                           },
"registrar_reacao":
{ Args: { "p_alvo_externo_id": string,"p_conexao_id": string,"p_emoji": string,"p_from_me": boolean,"p_telefone": string }; Returns: string
                           },
"registrar_resposta_fora_horario":
{ Args: { "p_agora"?: string,"p_conta_id": string,"p_conversa_id": string,"p_mensagem_id": string,"p_periodo_inicio": string,"p_texto": string }; Returns: string
                           },
"remover_telefone_lead":
{ Args: { "p_conta_id": string,"p_telefone_id": string,"p_usuario_id": string }; Returns: undefined
                           },
"reordenar_etapas":
{ Args: { "p_conta_id": string,"p_funil_id": string,"p_ids": (string)[] }; Returns: undefined
                           },
"reordenar_funil_grupos":
{ Args: { "p_conta_id": string,"p_ids": (string)[] }; Returns: undefined
                           },
"reordenar_funis":
{ Args: { "p_conta_id": string,"p_ids": (string)[] }; Returns: undefined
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
"responsavel_atual_do_lead":
{ Args: { "p_lead_id": string }; Returns: string
                           },
"retomar_atendimento":
{ Args: { "p_conta_id": string,"p_conversa_id": string,"p_usuario_id": string }; Returns: undefined
                           },
"revelar_documento":
{ Args: { "p_conta_id": string,"p_lead_id": string,"p_usuario_id": string }; Returns: string
                           },
"salvar_cargo":
{ Args: { "p_alcance_funis"?: string,"p_alcance_leads"?: string,"p_cargo_id": string,"p_chaves": (string)[],"p_conta_id": string,"p_nome": string }; Returns: string
                           },
"salvar_horario_comercial":
{ Args: { "p_conta_id": string,"p_faixas": Json }; Returns: undefined
                           },
"salvar_rascunho_automacao":
{ Args: { "p_automacao_id": string,"p_base_atualizado_em"?: string,"p_conta_id": string,"p_forcar"?: boolean,"p_gatilho_tipo"?: Database["public"]['Enums']["automacao_gatilho_tipo"],"p_grafo"?: Json,"p_reentrada"?: Database["public"]['Enums']["automacao_reentrada"],"p_saida"?: Json,"p_usuario_id": string }; Returns: Json
                           },
"sou_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"tenho_permissao":
{ Args: { "p_chave": string }; Returns: boolean
                           },
"texto_assinado":
{ Args: { "p_assinatura": string,"p_texto": string }; Returns: string
                           },
"travar_lead":
{ Args: { "p_conta_id": string,"p_telefone": string }; Returns: undefined
                           },
"travar_mensagem_do_whatsapp":
{ Args: { "p_conexao_id": string,"p_externo_id": string,"p_from_me": boolean,"p_telefone": string }; Returns: string
                           },
"ultimo_fechamento":
{ Args: { "p_conta_id": string,"p_instante"?: string }; Returns: string
                           },
"usar_soma_negocio":
{ Args: { "p_conta_id": string,"p_negocio_id": string }; Returns: number
                           },
"validar_funil":
{ Args: { "p_funil_id": string }; Returns: undefined
                           },
"vejo_estrutura_dos_funis":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           }
          }
          Enums: {
            "agendada_status": "pendente"|"enviando"|"enviada"|"cancelada"|"falhou","automacao_execucao_status": "ativa"|"esperando"|"concluida"|"erro"|"cancelada","automacao_gatilho_tipo": "lead_entrou_etapa"|"lead_novo"|"mensagem_recebida"|"tag_aplicada"|"manual","automacao_passo_status": "iniciado"|"ok"|"erro"|"pulado"|"adiado","automacao_reentrada": "apos_terminar"|"uma_vez"|"reiniciar","automacao_status": "rascunho"|"ativa"|"pausada","conexao_status": "conectado"|"aguardando_qr"|"desconectado","conversa_evento_tipo": "atendimento_iniciado"|"atendimento_finalizado"|"espera_iniciada"|"espera_encerrada"|"retomada"|"arquivada"|"desarquivada"|"atendente_alterado"|"reaberto","conversa_situacao": "aberta"|"em_espera"|"finalizada"|"arquivada","etapa_tipo": "normal"|"ganho"|"perdido","ia_uso_tipo": "melhorar"|"copiloto"|"transcricao","lead_evento_tipo": "movimento"|"dado_alterado"|"documento_revelado"|"documento_buscado"|"telefone_adicionado"|"telefone_alterado"|"telefone_removido"|"anotacao_adicionada"|"anotacao_editada"|"anotacao_apagada","mensagem_direcao": "entrada"|"saida","mensagem_origem": "lead"|"crm"|"celular"|"automacao"|"fora_horario","mensagem_status": "recebida"|"pendente"|"enviada"|"entregue"|"lida"|"falhou","mensagem_tipo": "texto"|"imagem"|"audio"|"video"|"documento"|"nao_suportada"|"figurinha"|"localizacao"|"contato"|"enquete"|"visualizacao_unica"|"chamada","movimento_motivo": "entrada"|"reentrada_automatica"|"manual"|"automacao","reacao_autor": "lead"|"usuario","transcricao_status": "pendente"|"pronta"|"erro"|"limite"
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
            "agendada_status": ["pendente", "enviando", "enviada", "cancelada", "falhou"],"automacao_execucao_status": ["ativa", "esperando", "concluida", "erro", "cancelada"],"automacao_gatilho_tipo": ["lead_entrou_etapa", "lead_novo", "mensagem_recebida", "tag_aplicada", "manual"],"automacao_passo_status": ["iniciado", "ok", "erro", "pulado", "adiado"],"automacao_reentrada": ["apos_terminar", "uma_vez", "reiniciar"],"automacao_status": ["rascunho", "ativa", "pausada"],"conexao_status": ["conectado", "aguardando_qr", "desconectado"],"conversa_evento_tipo": ["atendimento_iniciado", "atendimento_finalizado", "espera_iniciada", "espera_encerrada", "retomada", "arquivada", "desarquivada", "atendente_alterado", "reaberto"],"conversa_situacao": ["aberta", "em_espera", "finalizada", "arquivada"],"etapa_tipo": ["normal", "ganho", "perdido"],"ia_uso_tipo": ["melhorar", "copiloto", "transcricao"],"lead_evento_tipo": ["movimento", "dado_alterado", "documento_revelado", "documento_buscado", "telefone_adicionado", "telefone_alterado", "telefone_removido", "anotacao_adicionada", "anotacao_editada", "anotacao_apagada"],"mensagem_direcao": ["entrada", "saida"],"mensagem_origem": ["lead", "crm", "celular", "automacao", "fora_horario"],"mensagem_status": ["recebida", "pendente", "enviada", "entregue", "lida", "falhou"],"mensagem_tipo": ["texto", "imagem", "audio", "video", "documento", "nao_suportada", "figurinha", "localizacao", "contato", "enquete", "visualizacao_unica", "chamada"],"movimento_motivo": ["entrada", "reentrada_automatica", "manual", "automacao"],"reacao_autor": ["lead", "usuario"],"transcricao_status": ["pendente", "pronta", "erro", "limite"]
          }
        }
} as const
