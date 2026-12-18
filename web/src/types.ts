export interface Product {
  id: number
  produto_id: number
  variacao_id?: number | null
  tipo?: 'produto' | 'servico'
  catalog_key?: string
  nome: string
  codigo?: string | null
  valor_venda: number
  grupo_id?: number | null
  grupo_nome?: string | null
  imagem?: string | null
  estoque?: number | null
}

export interface CartItem {
  id: number
  produto_id: number
  variacao_id?: number | null
  tipo?: 'produto' | 'servico'
  nome: string
  valor_venda: number
  quantidade: number
}

export interface NamedRef {
  id: number
  nome: string
}

export interface Refs {
  formas_pagamento: NamedRef[]
  situacoes: NamedRef[]
  lojas: NamedRef[]
}

export interface AppConfig {
  loja_id?: number | null
  situacao_id?: number | null
  consumidor_cliente_id?: number | null
  termo_texto?: string
  termo_enabled?: boolean | null
  nome_canal_venda?: string
  catalog_item_ids?: string[]
  formas_pagamento_ids?: number[] | null
}

export interface ConfigProfile extends AppConfig {
  id: string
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
  /** lojas/perfis atribuídos pelo admin; vazio/ausente = ainda não atribuído */
  perfil_ids?: string[]
  settings?: UserSettings
}

export interface SalePayment {
  forma_pagamento_id: number
  forma_pagamento_nome: string
  valor: number
}

export type SaleStatus = 'pending' | 'server_pending' | 'synced' | 'error' | 'canceled'

export interface LocalSale {
  perfil_id?: string
  loja_id?: number
  operador_uid?: string
  uuid: string
  createdAt: number
  itens: CartItem[]
  pagamentos: SalePayment[]
  desconto: number
  subtotal: number
  total: number
  status: SaleStatus
  gc_venda_id?: number | null
  error?: string | null
  tries: number
  vendedor?: string | null
  /** nome da loja/perfil que registrou a venda (para o termo impresso) */
  loja_nome?: string | null
}

export interface ServerSaleItem {
  produto_id: number
  variacao_id?: number | null
  tipo?: 'produto' | 'servico'
  quantidade: number
  valor_venda: number
}

export interface ServerSalePayment {
  forma_pagamento_id: number
  valor: number
}

export type ServerSaleStatus = 'processing' | 'pending' | 'synced' | 'error' | 'canceled'

export interface ServerSale {
  perfil_nome?: string
  config_snapshot?: AppConfig
  client_uuid: string
  createdAt: number
  itens: ServerSaleItem[]
  pagamentos: ServerSalePayment[]
  desconto?: number
  total: number
  status: ServerSaleStatus
  gc_venda_id?: number | null
  gc_codigo?: string | null
  error?: string | null
  receivedAt?: number
  syncedAt?: number
  canceledAt?: number
  created_by?: { uid: string; email: string; nome: string }
  edited_by?: { uid: string; email: string; nome: string }
  canceled_by?: { uid: string; email: string; nome: string }
}

export interface CatalogResponse {
  products: Product[]
  grupos: NamedRef[]
  source: 'live' | 'cache'
  updatedAt: string
}

export interface StatusResponse {
  ok: boolean
  gestaoClick: boolean
  gestaoClickError?: string
  pending: number
  time: string
}
