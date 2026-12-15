export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      auditoria: {
        Row: {
          acao: string
          created_at: string
          deposito_id: string | null
          descricao: string
          detalhes: Json | null
          entidade: string
          id: string
          registro_id: string | null
          user_id: string | null
          user_nome: string | null
          valor: number | null
        }
        ComputedFields: never
        Insert: {
          acao: string
          created_at?: string
          deposito_id?: string | null
          descricao?: string
          detalhes?: Json | null
          entidade: string
          id?: string
          registro_id?: string | null
          user_id?: string | null
          user_nome?: string | null
          valor?: number | null
        }
        Update: {
          acao?: string
          created_at?: string
          deposito_id?: string | null
          descricao?: string
          detalhes?: Json | null
          entidade?: string
          id?: string
          registro_id?: string | null
          user_id?: string | null
          user_nome?: string | null
          valor?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "auditoria_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
        ]
      }
      caixa_auditoria: {
        Row: {
          acao: string
          antes: NonNullable<Json>
          created_at: string
          depois: Json | null
          deposito_id: string
          id: string
          motivo: string
          operador_id: string
          registro_id: string
          responsavel_id: string
          tipo: string
        }
        ComputedFields: never
        Insert: {
          acao: string
          antes: NonNullable<Json>
          created_at?: string
          depois?: Json | null
          deposito_id: string
          id?: string
          motivo: string
          operador_id: string
          registro_id: string
          responsavel_id: string
          tipo: string
        }
        Update: {
          acao?: string
          antes?: NonNullable<Json>
          created_at?: string
          depois?: Json | null
          deposito_id?: string
          id?: string
          motivo?: string
          operador_id?: string
          registro_id?: string
          responsavel_id?: string
          tipo?: string
        }
        Relationships: [
          {
            foreignKeyName: "caixa_auditoria_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
        ]
      }
      caixa_autorizacoes: {
        Row: {
          acao: string
          created_at: string
          deposito_id: string
          expira_em: string
          id: string
          operador_id: string
          registro_id: string
          responsavel_id: string
          tipo: string
          token_hash: string
          usado_em: string | null
          versao: string
        }
        ComputedFields: never
        Insert: {
          acao: string
          created_at?: string
          deposito_id: string
          expira_em?: string
          id?: string
          operador_id: string
          registro_id: string
          responsavel_id: string
          tipo: string
          token_hash: string
          usado_em?: string | null
          versao: string
        }
        Update: {
          acao?: string
          created_at?: string
          deposito_id?: string
          expira_em?: string
          id?: string
          operador_id?: string
          registro_id?: string
          responsavel_id?: string
          tipo?: string
          token_hash?: string
          usado_em?: string | null
          versao?: string
        }
        Relationships: [
          {
            foreignKeyName: "caixa_autorizacoes_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
        ]
      }
      caixa_movimentos: {
        Row: {
          cliente_lancamento_id: string | null
          created_at: string
          created_by: string | null
          deposito_id: string
          descricao: string | null
          id: string
          sessao_id: string
          tipo: string
          valor: number
          venda_id: string | null
        }
        ComputedFields: never
        Insert: {
          cliente_lancamento_id?: string | null
          created_at?: string
          created_by?: string | null
          deposito_id?: string
          descricao?: string | null
          id?: string
          sessao_id: string
          tipo: string
          valor: number
          venda_id?: string | null
        }
        Update: {
          cliente_lancamento_id?: string | null
          created_at?: string
          created_by?: string | null
          deposito_id?: string
          descricao?: string | null
          id?: string
          sessao_id?: string
          tipo?: string
          valor?: number
          venda_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "caixa_movimentos_cliente_lancamento_id_fkey"
            columns: ["cliente_lancamento_id"]
            isOneToOne: false
            referencedRelation: "cliente_lancamentos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "caixa_movimentos_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "caixa_movimentos_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "caixa_movimentos_sessao_id_fkey"
            columns: ["sessao_id"]
            isOneToOne: false
            referencedRelation: "caixa_sessoes"
            referencedColumns: ["id"]
          },
        ]
      }
      caixa_sessoes: {
        Row: {
          aberto_em: string
          aberto_por: string
          created_at: string
          deposito_id: string
          fechado_em: string | null
          fechado_por: string | null
          id: string
          numero_dia: number | null
          observacoes: string | null
          status: string
          updated_at: string
          valor_abertura: number
          valor_esperado: number | null
          valor_fechamento: number | null
        }
        ComputedFields: never
        Insert: {
          aberto_em?: string
          aberto_por: string
          created_at?: string
          deposito_id?: string
          fechado_em?: string | null
          fechado_por?: string | null
          id?: string
          numero_dia?: number | null
          observacoes?: string | null
          status?: string
          updated_at?: string
          valor_abertura?: number
          valor_esperado?: number | null
          valor_fechamento?: number | null
        }
        Update: {
          aberto_em?: string
          aberto_por?: string
          created_at?: string
          deposito_id?: string
          fechado_em?: string | null
          fechado_por?: string | null
          id?: string
          numero_dia?: number | null
          observacoes?: string | null
          status?: string
          updated_at?: string
          valor_abertura?: number
          valor_esperado?: number | null
          valor_fechamento?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "caixa_sessoes_aberto_por_fkey"
            columns: ["aberto_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "caixa_sessoes_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "caixa_sessoes_fechado_por_fkey"
            columns: ["fechado_por"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      cargos: {
        Row: {
          created_at: string
          deposito_id: string
          id: string
          is_system: boolean
          nivel: Database["public"]["Enums"]["nivel_acesso"]
          nome: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deposito_id?: string
          id?: string
          is_system?: boolean
          nivel?: Database["public"]["Enums"]["nivel_acesso"]
          nome: string
        }
        Update: {
          created_at?: string
          deposito_id?: string
          id?: string
          is_system?: boolean
          nivel?: Database["public"]["Enums"]["nivel_acesso"]
          nome?: string
        }
        Relationships: [
          {
            foreignKeyName: "cargos_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
        ]
      }
      categorias: {
        Row: {
          created_at: string
          deposito_id: string
          id: string
          imagem_url: string | null
          mostrar_app: boolean
          mostrar_cardapio: boolean
          nome: string
          prefixo: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deposito_id?: string
          id?: string
          imagem_url?: string | null
          mostrar_app?: boolean
          mostrar_cardapio?: boolean
          nome: string
          prefixo: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          deposito_id?: string
          id?: string
          imagem_url?: string | null
          mostrar_app?: boolean
          mostrar_cardapio?: boolean
          nome?: string
          prefixo?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "categorias_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
        ]
      }
      cliente_enderecos: {
        Row: {
          bairro: string
          cep: string | null
          cidade: string
          cliente_id: string
          complemento: string | null
          created_at: string
          deposito_id: string
          id: string
          logradouro: string
          numero: string
          ponto_referencia: string | null
          rotulo: string | null
          uf: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bairro: string
          cep?: string | null
          cidade: string
          cliente_id: string
          complemento?: string | null
          created_at?: string
          deposito_id?: string
          id?: string
          logradouro: string
          numero: string
          ponto_referencia?: string | null
          rotulo?: string | null
          uf: string
          updated_at?: string
        }
        Update: {
          bairro?: string
          cep?: string | null
          cidade?: string
          cliente_id?: string
          complemento?: string | null
          created_at?: string
          deposito_id?: string
          id?: string
          logradouro?: string
          numero?: string
          ponto_referencia?: string | null
          rotulo?: string | null
          uf?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "cliente_enderecos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cliente_enderecos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "v_cliente_saldo"
            referencedColumns: ["cliente_id"]
          },
          {
            foreignKeyName: "cliente_enderecos_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
        ]
      }
      cliente_lancamentos: {
        Row: {
          cliente_id: string
          created_at: string
          created_by: string | null
          deposito_id: string
          descricao: string | null
          forma_pagamento: string | null
          id: string
          tipo: string
          valor: number
          venda_id: string | null
        }
        ComputedFields: never
        Insert: {
          cliente_id: string
          created_at?: string
          created_by?: string | null
          deposito_id?: string
          descricao?: string | null
          forma_pagamento?: string | null
          id?: string
          tipo: string
          valor: number
          venda_id?: string | null
        }
        Update: {
          cliente_id?: string
          created_at?: string
          created_by?: string | null
          deposito_id?: string
          descricao?: string | null
          forma_pagamento?: string | null
          id?: string
          tipo?: string
          valor?: number
          venda_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cliente_lancamentos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cliente_lancamentos_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "v_cliente_saldo"
            referencedColumns: ["cliente_id"]
          },
          {
            foreignKeyName: "cliente_lancamentos_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cliente_lancamentos_venda_id_fkey"
            columns: ["venda_id"]
            isOneToOne: false
            referencedRelation: "vendas"
            referencedColumns: ["id"]
          },
        ]
      }
      clientes: {
        Row: {
          ativo: boolean
          bairro: string | null
          cep: string | null
          cidade: string | null
          complemento: string | null
          cpf: string | null
          created_at: string
          deposito_id: string
          email: string | null
          id: string
          limite_fiado: number
          logradouro: string | null
          nome: string
          numero: string | null
          observacoes: string | null
          pode_comprar_fiado: boolean
          pode_pedir_app: boolean
          ponto_referencia: string | null
          portal_usuario_id: string | null
          telefone: string | null
          uf: string | null
          updated_at: string
          whatsapp: string | null
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          bairro?: string | null
          cep?: string | null
          cidade?: string | null
          complemento?: string | null
          cpf?: string | null
          created_at?: string
          deposito_id?: string
          email?: string | null
          id?: string
          limite_fiado?: number
          logradouro?: string | null
          nome: string
          numero?: string | null
          observacoes?: string | null
          pode_comprar_fiado?: boolean
          pode_pedir_app?: boolean
          ponto_referencia?: string | null
          portal_usuario_id?: string | null
          telefone?: string | null
          uf?: string | null
          updated_at?: string
          whatsapp?: string | null
        }
        Update: {
          ativo?: boolean
          bairro?: string | null
          cep?: string | null
          cidade?: string | null
          complemento?: string | null
          cpf?: string | null
          created_at?: string
          deposito_id?: string
          email?: string | null
          id?: string
          limite_fiado?: number
          logradouro?: string | null
          nome?: string
          numero?: string | null
          observacoes?: string | null
          pode_comprar_fiado?: boolean
          pode_pedir_app?: boolean
          ponto_referencia?: string | null
          portal_usuario_id?: string | null
          telefone?: string | null
          uf?: string | null
          updated_at?: string
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "clientes_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
        ]
      }
      cortesia_itens: {
        Row: {
          cortesia_id: string
          deposito_id: string
          id: string
          preco_custo: number
          produto_id: string
          quantidade: number
        }
        ComputedFields: never
        Insert: {
          cortesia_id: string
          deposito_id?: string
          id?: string
          preco_custo?: number
          produto_id: string
          quantidade: number
        }
        Update: {
          cortesia_id?: string
          deposito_id?: string
          id?: string
          preco_custo?: number
          produto_id?: string
          quantidade?: number
        }
        Relationships: [
          {
            foreignKeyName: "cortesia_itens_cortesia_id_fkey"
            columns: ["cortesia_id"]
            isOneToOne: false
            referencedRelation: "cortesias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cortesia_itens_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cortesia_itens_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id"]
          },
        ]
      }
      cortesias: {
        Row: {
          cliente_id: string | null
          created_at: string
          created_by: string | null
          deposito_id: string
          id: string
          justificativa: string
          sessao_caixa_id: string | null
          tipo: string
          total_custo: number
        }
        ComputedFields: never
        Insert: {
          cliente_id?: string | null
          created_at?: string
          created_by?: string | null
          deposito_id?: string
          id?: string
          justificativa: string
          sessao_caixa_id?: string | null
          tipo: string
          total_custo?: number
        }
        Update: {
          cliente_id?: string | null
          created_at?: string
          created_by?: string | null
          deposito_id?: string
          id?: string
          justificativa?: string
          sessao_caixa_id?: string | null
          tipo?: string
          total_custo?: number
        }
        Relationships: [
          {
            foreignKeyName: "cortesias_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cortesias_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "v_cliente_saldo"
            referencedColumns: ["cliente_id"]
          },
          {
            foreignKeyName: "cortesias_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cortesias_sessao_caixa_id_fkey"
            columns: ["sessao_caixa_id"]
            isOneToOne: false
            referencedRelation: "caixa_sessoes"
            referencedColumns: ["id"]
          },
        ]
      }
      depositos: {
        Row: {
          ativo: boolean
          created_at: string
          id: string
          nome: string
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          created_at?: string
          id?: string
          nome: string
          slug: string
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          created_at?: string
          id?: string
          nome?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      empresa_config: {
        Row: {
          bairro: string | null
          cardapio_precos: string
          cardapio_slug: string | null
          cep: string | null
          cidade: string | null
          cnpj: string | null
          complemento: string | null
          created_at: string
          data_limite_acesso: string | null
          deposito_id: string
          distancia_maxima_km: number
          email: string | null
          entregas_habilitadas: boolean
          faixa_1_km: number | null
          faixa_1_taxa: number | null
          faixa_2_km: number | null
          faixa_2_taxa: number | null
          faixa_3_km: number | null
          faixa_3_taxa: number | null
          inscricao_estadual: string | null
          logo_url: string | null
          logradouro: string | null
          mensagem_boas_vindas: string
          mensagem_fale_conosco: string | null
          nfce_ambiente: string
          nfce_habilitado: boolean
          nome_fantasia: string | null
          numero: string | null
          razao_social: string | null
          slogan: string | null
          taxa_entrega_padrao: number
          telefone: string | null
          uf: string | null
          updated_at: string
          whatsapp: string | null
        }
        ComputedFields: never
        Insert: {
          bairro?: string | null
          cardapio_precos?: string
          cardapio_slug?: string | null
          cep?: string | null
          cidade?: string | null
          cnpj?: string | null
          complemento?: string | null
          created_at?: string
          data_limite_acesso?: string | null
          deposito_id: string
          distancia_maxima_km?: number
          email?: string | null
          entregas_habilitadas?: boolean
          faixa_1_km?: number | null
          faixa_1_taxa?: number | null
          faixa_2_km?: number | null
          faixa_2_taxa?: number | null
          faixa_3_km?: number | null
          faixa_3_taxa?: number | null
          inscricao_estadual?: string | null
          logo_url?: string | null
          logradouro?: string | null
          mensagem_boas_vindas?: string
          mensagem_fale_conosco?: string | null
          nfce_ambiente?: string
          nfce_habilitado?: boolean
          nome_fantasia?: string | null
          numero?: string | null
          razao_social?: string | null
          slogan?: string | null
          taxa_entrega_padrao?: number
          telefone?: string | null
          uf?: string | null
          updated_at?: string
          whatsapp?: string | null
        }
        Update: {
          bairro?: string | null
          cardapio_precos?: string
          cardapio_slug?: string | null
          cep?: string | null
          cidade?: string | null
          cnpj?: string | null
          complemento?: string | null
          created_at?: string
          data_limite_acesso?: string | null
          deposito_id?: string
          distancia_maxima_km?: number
          email?: string | null
          entregas_habilitadas?: boolean
          faixa_1_km?: number | null
          faixa_1_taxa?: number | null
          faixa_2_km?: number | null
          faixa_2_taxa?: number | null
          faixa_3_km?: number | null
          faixa_3_taxa?: number | null
          inscricao_estadual?: string | null
          logo_url?: string | null
          logradouro?: string | null
          mensagem_boas_vindas?: string
          mensagem_fale_conosco?: string | null
          nfce_ambiente?: string
          nfce_habilitado?: boolean
          nome_fantasia?: string | null
          numero?: string | null
          razao_social?: string | null
          slogan?: string | null
          taxa_entrega_padrao?: number
          telefone?: string | null
          uf?: string | null
          updated_at?: string
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "empresa_config_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: true
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
        ]
      }
      entrega_avisos_config: {
        Row: {
          id: boolean
          url: string
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          url: string
        }
        Update: {
          id?: boolean
          url?: string
        }
        Relationships: []
      }
      entrega_avisos_pendentes: {
        Row: {
          entrega_id: string
          entregador_id: string
          geracao: string
          proximo_em: string
          requisicao_expira: string | null
          requisicao_hash: string | null
        }
        ComputedFields: never
        Insert: {
          entrega_id: string
          entregador_id: string
          geracao?: string
          proximo_em?: string
          requisicao_expira?: string | null
          requisicao_hash?: string | null
        }
        Update: {
          entrega_id?: string
          entregador_id?: string
          geracao?: string
          proximo_em?: string
          requisicao_expira?: string | null
          requisicao_hash?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "entrega_avisos_pendentes_entrega_id_fkey"
            columns: ["entrega_id"]
            isOneToOne: true
            referencedRelation: "entregas"
            referencedColumns: ["id"]
          },
        ]
      }
      entrega_rastreios: {
        Row: {
          ativo: boolean
          atualizado_em: string | null
          deposito_id: string
          destino_consultado: boolean
          destino_lat: number | null
          destino_lng: number | null
          entrega_id: string
          expira_em: string
          latitude: number | null
          longitude: number | null
          precisao: number | null
          token: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          atualizado_em?: string | null
          deposito_id: string
          destino_consultado?: boolean
          destino_lat?: number | null
          destino_lng?: number | null
          entrega_id: string
          expira_em?: string
          latitude?: number | null
          longitude?: number | null
          precisao?: number | null
          token?: string
        }
        Update: {
          ativo?: boolean
          atualizado_em?: string | null
          deposito_id?: string
          destino_consultado?: boolean
          destino_lat?: number | null
          destino_lng?: number | null
          entrega_id?: string
          expira_em?: string
          latitude?: number | null
          longitude?: number | null
          precisao?: number | null
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "entrega_rastreios_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entrega_rastreios_entrega_id_fkey"
            columns: ["entrega_id"]
            isOneToOne: true
            referencedRelation: "entregas"
            referencedColumns: ["id"]
          },
        ]
      }
      entregador_traccar: {
        Row: {
          command_status: string
          enabled: boolean
          guide_seen: boolean
          last_contact_at: string | null
          notification_token: string | null
          token_hash: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          command_status?: string
          enabled?: boolean
          guide_seen?: boolean
          last_contact_at?: string | null
          notification_token?: string | null
          token_hash?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          command_status?: string
          enabled?: boolean
          guide_seen?: boolean
          last_contact_at?: string | null
          notification_token?: string | null
          token_hash?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "entregador_traccar_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      entregas: {
        Row: {
          aceite: string | null
          aceite_entregador_nome: string | null
          aceite_respondido_em: string | null
          aceite_visto: boolean
          bairro: string | null
          cep: string | null
          cidade: string | null
          complemento: string | null
          created_at: string
          deposito_id: string
          destinatario: string | null
          entregador_id: string | null
          entregue_em: string | null
          id: string
          logradouro: string | null
          numero: string | null
          referencia: string | null
          saiu_em: string | null
          status: string
          telefone: string | null
          uf: string | null
          updated_at: string
          venda_id: string
        }
        ComputedFields: never
        Insert: {
          aceite?: string | null
          aceite_entregador_nome?: string | null
          aceite_respondido_em?: string | null
          aceite_visto?: boolean
          bairro?: string | null
          cep?: string | null
          cidade?: string | null
          complemento?: string | null
          created_at?: string
          deposito_id?: string
          destinatario?: string | null
          entregador_id?: string | null
          entregue_em?: string | null
          id?: string
          logradouro?: string | null
          numero?: string | null
          referencia?: string | null
          saiu_em?: string | null
          status?: string
          telefone?: string | null
          uf?: string | null
          updated_at?: string
          venda_id: string
        }
        Update: {
          aceite?: string | null
          aceite_entregador_nome?: string | null
          aceite_respondido_em?: string | null
          aceite_visto?: boolean
          bairro?: string | null
          cep?: string | null
          cidade?: string | null
          complemento?: string | null
          created_at?: string
          deposito_id?: string
          destinatario?: string | null
          entregador_id?: string | null
          entregue_em?: string | null
          id?: string
          logradouro?: string | null
          numero?: string | null
          referencia?: string | null
          saiu_em?: string | null
          status?: string
          telefone?: string | null
          uf?: string | null
          updated_at?: string
          venda_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "entregas_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entregas_entregador_id_fkey"
            columns: ["entregador_id"]
            isOneToOne: false
            referencedRelation: "funcionarios"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entregas_venda_id_fkey"
            columns: ["venda_id"]
            isOneToOne: true
            referencedRelation: "vendas"
            referencedColumns: ["id"]
          },
        ]
      }
      estoque_movimentos: {
        Row: {
          created_at: string
          created_by: string | null
          deposito_id: string
          descricao: string | null
          id: string
          produto_id: string
          quantidade: number
          tipo: string
          venda_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          deposito_id?: string
          descricao?: string | null
          id?: string
          produto_id: string
          quantidade: number
          tipo: string
          venda_id?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          deposito_id?: string
          descricao?: string | null
          id?: string
          produto_id?: string
          quantidade?: number
          tipo?: string
          venda_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "estoque_movimentos_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimentos_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimentos_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "estoque_movimentos_venda_id_fkey"
            columns: ["venda_id"]
            isOneToOne: false
            referencedRelation: "vendas"
            referencedColumns: ["id"]
          },
        ]
      }
      fornecedores: {
        Row: {
          ativo: boolean
          bairro: string | null
          cep: string | null
          cidade: string | null
          cnpj_cpf: string | null
          complemento: string | null
          contato_nome: string | null
          created_at: string
          deposito_id: string
          email: string | null
          id: string
          inscricao_estadual: string | null
          logradouro: string | null
          nome_fantasia: string | null
          numero: string | null
          observacoes: string | null
          razao_social: string
          telefone: string | null
          tipo: string
          uf: string | null
          updated_at: string
          whatsapp: string | null
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          bairro?: string | null
          cep?: string | null
          cidade?: string | null
          cnpj_cpf?: string | null
          complemento?: string | null
          contato_nome?: string | null
          created_at?: string
          deposito_id?: string
          email?: string | null
          id?: string
          inscricao_estadual?: string | null
          logradouro?: string | null
          nome_fantasia?: string | null
          numero?: string | null
          observacoes?: string | null
          razao_social: string
          telefone?: string | null
          tipo?: string
          uf?: string | null
          updated_at?: string
          whatsapp?: string | null
        }
        Update: {
          ativo?: boolean
          bairro?: string | null
          cep?: string | null
          cidade?: string | null
          cnpj_cpf?: string | null
          complemento?: string | null
          contato_nome?: string | null
          created_at?: string
          deposito_id?: string
          email?: string | null
          id?: string
          inscricao_estadual?: string | null
          logradouro?: string | null
          nome_fantasia?: string | null
          numero?: string | null
          observacoes?: string | null
          razao_social?: string
          telefone?: string | null
          tipo?: string
          uf?: string | null
          updated_at?: string
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fornecedores_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
        ]
      }
      funcionarios: {
        Row: {
          ativo: boolean
          bairro: string | null
          cargo_id: string | null
          cep: string | null
          cidade: string | null
          complemento: string | null
          cpf: string
          created_at: string
          deposito_id: string
          email: string | null
          id: string
          logradouro: string | null
          nome: string
          numero: string | null
          telefone: string | null
          uf: string | null
          updated_at: string
          user_id: string | null
          whatsapp: string | null
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          bairro?: string | null
          cargo_id?: string | null
          cep?: string | null
          cidade?: string | null
          complemento?: string | null
          cpf: string
          created_at?: string
          deposito_id?: string
          email?: string | null
          id?: string
          logradouro?: string | null
          nome: string
          numero?: string | null
          telefone?: string | null
          uf?: string | null
          updated_at?: string
          user_id?: string | null
          whatsapp?: string | null
        }
        Update: {
          ativo?: boolean
          bairro?: string | null
          cargo_id?: string | null
          cep?: string | null
          cidade?: string | null
          complemento?: string | null
          cpf?: string
          created_at?: string
          deposito_id?: string
          email?: string | null
          id?: string
          logradouro?: string | null
          nome?: string
          numero?: string | null
          telefone?: string | null
          uf?: string | null
          updated_at?: string
          user_id?: string | null
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "funcionarios_cargo_id_fkey"
            columns: ["cargo_id"]
            isOneToOne: false
            referencedRelation: "cargos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "funcionarios_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
        ]
      }
      limites_consulta: {
        Row: {
          chave: string
          contagem: number
          janela: string
        }
        ComputedFields: never
        Insert: {
          chave: string
          contagem?: number
          janela: string
        }
        Update: {
          chave?: string
          contagem?: number
          janela?: string
        }
        Relationships: []
      }
      nfce_notas: {
        Row: {
          ambiente: string
          chave: string | null
          created_at: string
          deposito_id: string
          id: string
          mensagem: string | null
          numero: string | null
          qrcode_url: string | null
          ref: string
          serie: string | null
          status: string
          updated_at: string
          url_danfe: string | null
          venda_id: string
        }
        ComputedFields: never
        Insert: {
          ambiente?: string
          chave?: string | null
          created_at?: string
          deposito_id: string
          id?: string
          mensagem?: string | null
          numero?: string | null
          qrcode_url?: string | null
          ref: string
          serie?: string | null
          status?: string
          updated_at?: string
          url_danfe?: string | null
          venda_id: string
        }
        Update: {
          ambiente?: string
          chave?: string | null
          created_at?: string
          deposito_id?: string
          id?: string
          mensagem?: string | null
          numero?: string | null
          qrcode_url?: string | null
          ref?: string
          serie?: string | null
          status?: string
          updated_at?: string
          url_danfe?: string | null
          venda_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nfce_notas_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nfce_notas_venda_id_fkey"
            columns: ["venda_id"]
            isOneToOne: false
            referencedRelation: "vendas"
            referencedColumns: ["id"]
          },
        ]
      }
      notificacoes: {
        Row: {
          created_at: string
          deposito_id: string
          id: string
          lida: boolean
          mensagem: string
          tipo: string
          titulo: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deposito_id?: string
          id?: string
          lida?: boolean
          mensagem: string
          tipo: string
          titulo: string
        }
        Update: {
          created_at?: string
          deposito_id?: string
          id?: string
          lida?: boolean
          mensagem?: string
          tipo?: string
          titulo?: string
        }
        Relationships: [
          {
            foreignKeyName: "notificacoes_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
        ]
      }
      pagamentos: {
        Row: {
          boleto_path: string | null
          created_at: string
          created_by: string | null
          deposito_id: string
          descricao: string
          id: string
          observacoes: string | null
          pago: boolean
          pago_em: string | null
          recibo_path: string | null
          recorrente_id: string | null
          updated_at: string
          valor: number
          vencimento: string
        }
        ComputedFields: never
        Insert: {
          boleto_path?: string | null
          created_at?: string
          created_by?: string | null
          deposito_id?: string
          descricao: string
          id?: string
          observacoes?: string | null
          pago?: boolean
          pago_em?: string | null
          recibo_path?: string | null
          recorrente_id?: string | null
          updated_at?: string
          valor: number
          vencimento: string
        }
        Update: {
          boleto_path?: string | null
          created_at?: string
          created_by?: string | null
          deposito_id?: string
          descricao?: string
          id?: string
          observacoes?: string | null
          pago?: boolean
          pago_em?: string | null
          recibo_path?: string | null
          recorrente_id?: string | null
          updated_at?: string
          valor?: number
          vencimento?: string
        }
        Relationships: [
          {
            foreignKeyName: "pagamentos_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pagamentos_recorrente_id_fkey"
            columns: ["recorrente_id"]
            isOneToOne: false
            referencedRelation: "pagamentos_recorrentes"
            referencedColumns: ["id"]
          },
        ]
      }
      pagamentos_recorrentes: {
        Row: {
          boleto_path: string | null
          created_at: string
          deposito_id: string
          id: string
          nome: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          boleto_path?: string | null
          created_at?: string
          deposito_id?: string
          id?: string
          nome: string
          updated_at?: string
        }
        Update: {
          boleto_path?: string | null
          created_at?: string
          deposito_id?: string
          id?: string
          nome?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pagamentos_recorrentes_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
        ]
      }
      pedidos_app: {
        Row: {
          cliente_bairro: string | null
          cliente_cep: string | null
          cliente_cidade: string | null
          cliente_complemento: string | null
          cliente_id: string | null
          cliente_logradouro: string | null
          cliente_nome: string
          cliente_numero: string | null
          cliente_ponto_referencia: string | null
          cliente_telefone: string | null
          cliente_uf: string | null
          created_at: string
          deposito_id: string
          forma_pagamento: string | null
          id: string
          itens: NonNullable<Json>
          status: string
          taxa_entrega: number
          total: number
          troco_para: number
          updated_at: string
          venda_id: string | null
        }
        ComputedFields: never
        Insert: {
          cliente_bairro?: string | null
          cliente_cep?: string | null
          cliente_cidade?: string | null
          cliente_complemento?: string | null
          cliente_id?: string | null
          cliente_logradouro?: string | null
          cliente_nome: string
          cliente_numero?: string | null
          cliente_ponto_referencia?: string | null
          cliente_telefone?: string | null
          cliente_uf?: string | null
          created_at?: string
          deposito_id?: string
          forma_pagamento?: string | null
          id?: string
          itens?: NonNullable<Json>
          status?: string
          taxa_entrega?: number
          total?: number
          troco_para?: number
          updated_at?: string
          venda_id?: string | null
        }
        Update: {
          cliente_bairro?: string | null
          cliente_cep?: string | null
          cliente_cidade?: string | null
          cliente_complemento?: string | null
          cliente_id?: string | null
          cliente_logradouro?: string | null
          cliente_nome?: string
          cliente_numero?: string | null
          cliente_ponto_referencia?: string | null
          cliente_telefone?: string | null
          cliente_uf?: string | null
          created_at?: string
          deposito_id?: string
          forma_pagamento?: string | null
          id?: string
          itens?: NonNullable<Json>
          status?: string
          taxa_entrega?: number
          total?: number
          troco_para?: number
          updated_at?: string
          venda_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pedidos_app_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pedidos_app_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "v_cliente_saldo"
            referencedColumns: ["cliente_id"]
          },
          {
            foreignKeyName: "pedidos_app_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pedidos_app_venda_id_fkey"
            columns: ["venda_id"]
            isOneToOne: false
            referencedRelation: "vendas"
            referencedColumns: ["id"]
          },
        ]
      }
      produto_tags: {
        Row: {
          created_at: string
          deposito_id: string
          produto_id: string
          tag_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deposito_id: string
          produto_id: string
          tag_id: string
        }
        Update: {
          created_at?: string
          deposito_id?: string
          produto_id?: string
          tag_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "produto_tags_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_tags_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produto_tags_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "tags"
            referencedColumns: ["id"]
          },
        ]
      }
      produtos: {
        Row: {
          ativo: boolean
          categoria: string | null
          categoria_id: string | null
          cfop: string | null
          codigo: string | null
          created_at: string
          deposito_id: string
          descricao: string
          detalhes: string | null
          estoque_atual: number
          estoque_minimo: number
          fornecedor_id: string | null
          id: string
          imagem_url: string | null
          mostrar_app: boolean
          mostrar_cardapio: boolean
          mostrar_detalhes: boolean
          ncm: string | null
          pausar_sem_estoque: boolean
          preco_custo: number
          preco_loja: number
          preco_venda: number
          subcategoria_id: string | null
          tag_id: string | null
          unidade: string
          updated_at: string
          vendas_pausada: boolean
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          categoria?: string | null
          categoria_id?: string | null
          cfop?: string | null
          codigo?: string | null
          created_at?: string
          deposito_id?: string
          descricao: string
          detalhes?: string | null
          estoque_atual?: number
          estoque_minimo?: number
          fornecedor_id?: string | null
          id?: string
          imagem_url?: string | null
          mostrar_app?: boolean
          mostrar_cardapio?: boolean
          mostrar_detalhes?: boolean
          ncm?: string | null
          pausar_sem_estoque?: boolean
          preco_custo?: number
          preco_loja?: number
          preco_venda?: number
          subcategoria_id?: string | null
          tag_id?: string | null
          unidade?: string
          updated_at?: string
          vendas_pausada?: boolean
        }
        Update: {
          ativo?: boolean
          categoria?: string | null
          categoria_id?: string | null
          cfop?: string | null
          codigo?: string | null
          created_at?: string
          deposito_id?: string
          descricao?: string
          detalhes?: string | null
          estoque_atual?: number
          estoque_minimo?: number
          fornecedor_id?: string | null
          id?: string
          imagem_url?: string | null
          mostrar_app?: boolean
          mostrar_cardapio?: boolean
          mostrar_detalhes?: boolean
          ncm?: string | null
          pausar_sem_estoque?: boolean
          preco_custo?: number
          preco_loja?: number
          preco_venda?: number
          subcategoria_id?: string | null
          tag_id?: string | null
          unidade?: string
          updated_at?: string
          vendas_pausada?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "produtos_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_fornecedor_id_fkey"
            columns: ["fornecedor_id"]
            isOneToOne: false
            referencedRelation: "fornecedores"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_subcategoria_id_fkey"
            columns: ["subcategoria_id"]
            isOneToOne: false
            referencedRelation: "subcategorias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "produtos_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "tags"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          cargo_id: string | null
          cpf: string | null
          created_at: string
          deposito_ativo_id: string | null
          deposito_id: string | null
          email: string
          id: string
          must_change_password: boolean
          nome: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cargo_id?: string | null
          cpf?: string | null
          created_at?: string
          deposito_ativo_id?: string | null
          deposito_id?: string | null
          email: string
          id: string
          must_change_password?: boolean
          nome: string
          updated_at?: string
        }
        Update: {
          cargo_id?: string | null
          cpf?: string | null
          created_at?: string
          deposito_ativo_id?: string | null
          deposito_id?: string | null
          email?: string
          id?: string
          must_change_password?: boolean
          nome?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_cargo_fk"
            columns: ["cargo_id"]
            isOneToOne: false
            referencedRelation: "cargos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_deposito_ativo_id_fkey"
            columns: ["deposito_ativo_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          user_id?: string
        }
        Relationships: []
      }
      subcategorias: {
        Row: {
          categoria_id: string
          created_at: string
          deposito_id: string
          id: string
          nome: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          categoria_id: string
          created_at?: string
          deposito_id?: string
          id?: string
          nome: string
          updated_at?: string
        }
        Update: {
          categoria_id?: string
          created_at?: string
          deposito_id?: string
          id?: string
          nome?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "subcategorias_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categorias"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subcategorias_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
        ]
      }
      super_admins: {
        Row: {
          criado_em: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          criado_em?: string
          user_id: string
        }
        Update: {
          criado_em?: string
          user_id?: string
        }
        Relationships: []
      }
      tags: {
        Row: {
          created_at: string
          deposito_id: string
          habilitada: boolean
          id: string
          modo_preco: string
          nome: string
          ordem: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deposito_id?: string
          habilitada?: boolean
          id?: string
          modo_preco?: string
          nome: string
          ordem?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          deposito_id?: string
          habilitada?: boolean
          id?: string
          modo_preco?: string
          nome?: string
          ordem?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tags_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      usuario_depositos: {
        Row: {
          created_at: string
          deposito_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deposito_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          deposito_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "usuario_depositos_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
        ]
      }
      venda_itens: {
        Row: {
          created_at: string
          deposito_id: string
          id: string
          observacoes: string | null
          preco_unitario: number
          produto_id: string
          quantidade: number
          subtotal: number | null
          venda_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deposito_id?: string
          id?: string
          observacoes?: string | null
          preco_unitario: number
          produto_id: string
          quantidade: number
          subtotal?: never
          venda_id: string
        }
        Update: {
          created_at?: string
          deposito_id?: string
          id?: string
          observacoes?: string | null
          preco_unitario?: number
          produto_id?: string
          quantidade?: number
          subtotal?: never
          venda_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venda_itens_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venda_itens_produto_id_fkey"
            columns: ["produto_id"]
            isOneToOne: false
            referencedRelation: "produtos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venda_itens_venda_id_fkey"
            columns: ["venda_id"]
            isOneToOne: false
            referencedRelation: "vendas"
            referencedColumns: ["id"]
          },
        ]
      }
      vendas: {
        Row: {
          cliente_id: string | null
          created_at: string
          deposito_id: string
          desconto: number
          finalizada_em: string | null
          forma_pagamento: string | null
          id: string
          comanda_nome: string | null
          mesa_numero: number | null
          numero: number
          observacoes: string | null
          sessao_caixa_id: string | null
          status: string
          subtotal: number
          taxa_entrega: number
          taxa_servico: number
          tipo: string
          total: number
          updated_at: string
          valor_recebido: number | null
          vendedor_id: string | null
        }
        ComputedFields: never
        Insert: {
          cliente_id?: string | null
          created_at?: string
          deposito_id?: string
          desconto?: number
          finalizada_em?: string | null
          forma_pagamento?: string | null
          id?: string
          comanda_nome?: string | null
          mesa_numero?: number | null
          numero?: number
          observacoes?: string | null
          sessao_caixa_id?: string | null
          status?: string
          subtotal?: number
          taxa_entrega?: number
          taxa_servico?: number
          tipo: string
          total?: number
          updated_at?: string
          valor_recebido?: number | null
          vendedor_id?: string | null
        }
        Update: {
          cliente_id?: string | null
          created_at?: string
          deposito_id?: string
          desconto?: number
          finalizada_em?: string | null
          forma_pagamento?: string | null
          id?: string
          comanda_nome?: string | null
          mesa_numero?: number | null
          numero?: number
          observacoes?: string | null
          sessao_caixa_id?: string | null
          status?: string
          subtotal?: number
          taxa_entrega?: number
          taxa_servico?: number
          tipo?: string
          total?: number
          updated_at?: string
          valor_recebido?: number | null
          vendedor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "vendas_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "clientes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "v_cliente_saldo"
            referencedColumns: ["cliente_id"]
          },
          {
            foreignKeyName: "vendas_deposito_id_fkey"
            columns: ["deposito_id"]
            isOneToOne: false
            referencedRelation: "depositos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_sessao_caixa_id_fkey"
            columns: ["sessao_caixa_id"]
            isOneToOne: false
            referencedRelation: "caixa_sessoes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendas_vendedor_id_fkey"
            columns: ["vendedor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      acessos_pendentes: {
        Row: {
          deposito_id: string | null
          motivo: string | null
          user_id: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      v_cliente_saldo: {
        Row: {
          cliente_id: string | null
          saldo: number | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      abrir_caixa: {
        Args: {
          _deposito_id?: string
          _observacoes?: string
          _valor_abertura: number
        }
        Returns: string
      }
      atualizar_meu_cadastro: { Args: { _dados: Json }; Returns: boolean }
      cadastros_por_identificador: {
        Args: {
          _celulares: string[]
          _cpfs: string[]
          _depositos: string[]
          _tabela: string
        }
        Returns: string[]
      }
      caixa_corrigir_autorizado: {
        Args: {
          _dados: Json
          _deposito_id: string
          _motivo: string
          _operador_id: string
          _token_hash: string
        }
        Returns: string
      }
      caixa_registro_versao: {
        Args: { _deposito_id: string; _id: string; _tipo: string }
        Returns: string
      }
      caixa_responsaveis: {
        Args: { _deposito_id: string }
        Returns: {
          cargo: string
          id: string
          nome: string
        }[]
      }
      cancelar_venda: { Args: { _venda_id: string }; Returns: string }
      cardapio_publico: { Args: { _slug: string }; Returns: Json }
      cardapio_salvar: {
        Args: { _deposito: string; _precos: string; _slug: string }
        Returns: undefined
      }
      cliente_historico: { Args: Record<PropertyKey, never>; Returns: Json }
      cliente_telefone_cadastrado: {
        Args: { _deposito: string; _ignorar?: string; _telefone: string }
        Returns: boolean
      }
      consumir_limite: {
        Args: { _chave: string; _janela_seg: number; _max: number }
        Returns: boolean
      }
      criar_deposito: {
        Args: { _nome: string; _slug: string }
        Returns: string
      }
      definir_entregas_habilitadas: {
        Args: { _deposito_id: string; _habilitadas: boolean }
        Returns: undefined
      }
      deposito_ativo: { Args: { _user_id: string }; Returns: string }
      deposito_atual_usuario: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      deposito_padrao_do_usuario: {
        Args: { _user_id: string }
        Returns: string
      }
      empresa_config_email: { Args: { p_deposito: string }; Returns: string }
      empresa_config_publica: { Args: { _deposito_id: string }; Returns: Json }
      entrega_aviso_consumir: {
        Args: { _entrega: string; _geracao: string; _hash: string }
        Returns: boolean
      }
      entrega_avisos_tick: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      entregador_alterar_status: {
        Args: { _entrega: string; _status: string }
        Returns: undefined
      }
      entregador_atualizar_gps: {
        Args: {
          _entrega: string
          _lat: number
          _lng: number
          _precisao: number
        }
        Returns: undefined
      }
      entregador_da_entrega: { Args: { _entrega: string }; Returns: boolean }
      entregador_minhas_entregas: {
        Args: { _historico: boolean }
        Returns: Json
      }
      entregador_responder_entrega: {
        Args: { _aceita: boolean; _entrega: string }
        Returns: undefined
      }
      entregas_disponiveis: { Args: { _deposito_id: string }; Returns: boolean }
      equipe_resumo: {
        Args: Record<PropertyKey, never>
        Returns: {
          ativo: boolean
          cargo_id: string
          cargo_nome: string
          id: string
          nivel: Database["public"]["Enums"]["nivel_acesso"]
          nome: string
          user_id: string
        }[]
      }
      exigir_deposito_ativo: {
        Args: { _deposito_id: string }
        Returns: undefined
      }
      fechar_caixa: {
        Args: {
          _observacoes?: string
          _sessao_id: string
          _valor_fechamento: number
        }
        Returns: string
      }
      finalizar_venda: {
        Args: {
          _desconto?: number
          _forma_pagamento: string
          _taxa_entrega?: number
          _venda_id: string
        }
        Returns: string
      }
      gerar_codigo_produto: { Args: { _categoria_id: string }; Returns: string }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_admin_or_manager: { Args: { _user_id: string }; Returns: boolean }
      is_caixa: { Args: { _user_id: string }; Returns: boolean }
      is_super_admin: { Args: { _user_id: string }; Returns: boolean }
      ligado_a_minha_loja: { Args: { _user_id: string }; Returns: boolean }
      meu_nivel: {
        Args: Record<PropertyKey, never>
        Returns: Database["public"]["Enums"]["nivel_acesso"]
      }
      nivel_na_loja_ativa: {
        Args: { _user_id: string }
        Returns: Database["public"]["Enums"]["nivel_acesso"]
      }
      nivel_usuario: {
        Args: { _deposito_id: string; _user_id: string }
        Returns: Database["public"]["Enums"]["nivel_acesso"]
      }
      pertence_deposito: {
        Args: { _deposito_id: string; _user_id: string }
        Returns: boolean
      }
      pode_mexer_em_admin: { Args: { _deposito_id: string }; Returns: boolean }
      produtos_importar: {
        Args: { _deposito_id: string; _itens: Json }
        Returns: Json
      }
      rastreio_publico: { Args: { _token: string }; Returns: Json }
      rastreio_topico_ativo: { Args: { _topico: string }; Returns: boolean }
      registrar_auditoria: {
        Args: {
          _acao: string
          _deposito_id: string
          _descricao: string
          _detalhes?: Json
          _entidade: string
          _registro_id?: string
          _user_id: string
          _valor?: number
        }
        Returns: string
      }
      registrar_pagamento_fiado: {
        Args: {
          _cliente_id: string
          _descricao?: string
          _forma_pagamento: string
          _valor: number
        }
        Returns: string
      }
      sou_entregador: { Args: Record<PropertyKey, never>; Returns: boolean }
      sou_equipe: { Args: Record<PropertyKey, never>; Returns: boolean }
      sou_gerente: { Args: Record<PropertyKey, never>; Returns: boolean }
      sou_master: { Args: Record<PropertyKey, never>; Returns: boolean }
      traccar_configurar: { Args: { _acao: string }; Returns: Json }
      traccar_receber: {
        Args: {
          _coleta?: string
          _hash: string
          _lat?: number
          _lng?: number
          _notification?: string
          _precisao?: number
        }
        Returns: boolean
      }
      venda_reabrir_direto: { Args: { _venda: string }; Returns: string }
      vincular_pedido_app: {
        Args: { _endereco: Json; _pedido: string; _venda: string }
        Returns: string
      }
    }
    Enums: {
      app_role: "admin" | "manager" | "staff" | "cliente"
      nivel_acesso: "admin" | "gerente" | "equipe" | "entregador" | "cliente"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "manager", "staff", "cliente"],
      nivel_acesso: ["admin", "gerente", "equipe", "entregador", "cliente"],
    },
  },
} as const
