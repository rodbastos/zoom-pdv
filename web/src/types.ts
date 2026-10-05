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
  nome_canal_venda?: string
  catalog_item_ids?: string[]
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
  settings?: UserSettings
}

export interface SalePayment {
  forma_pagamento_id: number
  forma_pagamento_nome: string
  valor: number
}

export type SaleStatus = 'pending' | 'server_pending' | 'synced' | 'error'

export interface LocalSale {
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
  pending: number
  time: string
}
