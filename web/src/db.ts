import Dexie, { type Table } from 'dexie'
import type { LocalSale, Product } from './types'

export interface MetaEntry {
  key: string
  value: unknown
}

class PdvDB extends Dexie {
  products!: Table<Product, number>
  sales!: Table<LocalSale, string>
  meta!: Table<MetaEntry, string>

  constructor() {
    super('zoom-pdv')
    this.version(1).stores({
      products: 'id, grupo_id, nome',
      sales: 'uuid, status, createdAt',
      meta: 'key',
    })
  }
}

export const db = new PdvDB()
