export interface NamedRef {
  id: number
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
}
