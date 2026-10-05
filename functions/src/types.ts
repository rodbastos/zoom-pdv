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
  nome_canal_venda?: string
  catalog_item_ids?: string[]
}

export interface ConfigProfile extends AppConfig {
  id: string
  nome: string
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

export type SaleStatus = 'processing' | 'pending' | 'synced' | 'error'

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
}
