export interface NamedRef {
  id: number
  nome: string
}

export type Role = 'admin' | 'user'

export interface UserSettings {
  theme?: 'light' | 'dark'
  perfil_id?: string | null
}

export interface PdvUser {
  uid: string
  email: string
  nome: string
  foto?: string | null
  role: Role
  active: boolean
  /** ids de perfis/lojas que o admin liberou; vazio/ausente = ainda não atribuído */
  perfil_ids?: string[]
  settings?: UserSettings
  createdAt?: unknown
  lastLoginAt?: unknown
}

export interface SaleAuthor {
  uid: string
  email: string
  nome: string
}

export interface AppConfig {
  loja_id?: number | null
  situacao_id?: number | null
  consumidor_cliente_id?: number | null
  termo_texto?: string
  /** exibe o termo de consentimento no checkout; ausente/nulo = herda do Padrão (Padrão: ativado) */
  termo_enabled?: boolean | null
  nome_canal_venda?: string
  catalog_item_ids?: string[]
  /** formas de pagamento aceitas; ausente = todas (ou herda do Padrão num perfil) */
  formas_pagamento_ids?: number[]
}

export interface ConfigProfile extends AppConfig {
  id: string
  nome: string
}

export interface ReferenceData {
  situacoes: NamedRef[]
  formas_pagamento: NamedRef[]
  lojas: NamedRef[]
}

export interface SaleItemIn {
  produto_id: number
  variacao_id?: number | null
  tipo?: 'produto' | 'servico'
  quantidade: number
  valor_venda: number
}

export interface SalePaymentIn {
  forma_pagamento_id: number
  valor: number
}

export interface SaleIn {
  client_uuid: string
  createdAt?: number
  itens: SaleItemIn[]
  pagamentos: SalePaymentIn[]
  desconto?: number
  total: number
}

export type SaleStatus = 'processing' | 'pending' | 'synced' | 'error' | 'canceled'

export interface SaleRecord extends SaleIn {
  status: SaleStatus
  gc_venda_id?: number | null
  gc_codigo?: string | null
  error?: string | null
  warnings?: string[]
  tries?: number
  receivedAt?: number
  syncedAt?: number
  created_by?: SaleAuthor
  config_snapshot?: AppConfig
  /** estorno solicitado mas ainda não confirmado no GestãoClick */
  cancel_requested?: boolean
  canceledAt?: number
  canceled_by?: SaleAuthor
  editedAt?: number
  edited_by?: SaleAuthor
  /** snapshot imutável usado para reenviar a venda */
  gc_perfil_id?: string | null
  perfil_nome?: string
}
