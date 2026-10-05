import { apiFetch } from './api'
import { db } from './db'
import type { AppConfig, CatalogResponse, LocalSale, Refs, StatusResponse } from './types'

let running = false

function toServerSale(sale: LocalSale) {
  return {
    client_uuid: sale.uuid,
    createdAt: sale.createdAt,
    itens: sale.itens.map((i) => ({
      produto_id: i.produto_id,
      variacao_id: i.variacao_id ?? null,
      tipo: i.tipo ?? 'produto',
      quantidade: i.quantidade,
      valor_venda: i.valor_venda,
    })),
    pagamentos: sale.pagamentos.map((p) => ({
      forma_pagamento_id: p.forma_pagamento_id,
      valor: p.valor,
    })),
    desconto: sale.desconto,
    total: sale.total,
  }
}

export async function processOutbox(): Promise<void> {
  if (running || !navigator.onLine) return
  running = true
  try {
    const pendings = await db.sales.where('status').equals('pending').sortBy('createdAt')
    for (const sale of pendings) {
      try {
        const res = await apiFetch<{
          status: string
          gc_venda_id?: number | null
          error?: string
        }>('/api/sales', { method: 'POST', body: JSON.stringify(toServerSale(sale)) })
        if (res.status === 'synced') {
          await db.sales.update(sale.uuid, {
            status: 'synced',
            gc_venda_id: res.gc_venda_id ?? null,
            error: null,
          })
        } else if (res.status === 'queued') {
          await db.sales.update(sale.uuid, { status: 'server_pending', error: null })
        } else {
          await db.sales.update(sale.uuid, {
            status: 'error',
            error: res.error ?? 'Erro desconhecido',
          })
        }
      } catch {
        await db.sales.update(sale.uuid, { tries: sale.tries + 1 })
        break
      }
    }

    await reconcileServerPending()
  } finally {
    running = false
  }
}

async function reconcileServerPending(): Promise<void> {
  const serverPending = await db.sales
    .where('status')
    .equals('server_pending')
    .toArray()
  if (serverPending.length === 0) return
  try {
    const res = await apiFetch<{
      sales: { client_uuid: string; status: string; error?: string | null }[]
    }>('/api/sales/pending')
    const pendentes = new Map(res.sales.map((s) => [s.client_uuid, s]))
    for (const s of serverPending) {
      const srv = pendentes.get(s.uuid)
      if (!srv) {
        await db.sales.update(s.uuid, { status: 'synced' })
      } else if (srv.status === 'error') {
        await db.sales.update(s.uuid, { status: 'error', error: srv.error ?? 'Erro no servidor' })
      }
    }
  } catch {
    /* offline ou api fora — reconcilia depois */
  }
}

export async function refreshCatalog(): Promise<CatalogResponse> {
  const data = await apiFetch<CatalogResponse>('/api/catalog')
  await db.transaction('rw', db.products, db.meta, async () => {
    await db.products.clear()
    await db.products.bulkPut(data.products)
    await db.meta.put({
      key: 'catalog',
      value: { updatedAt: data.updatedAt, source: data.source },
    })
  })
  return data
}

export interface ConfigResponse {
  config: AppConfig
  refs: Refs
  perfil: { id: string; nome: string } | null
  base?: AppConfig
}

export async function refreshConfig(): Promise<ConfigResponse> {
  const data = await apiFetch<ConfigResponse>('/api/config')
  await db.meta.bulkPut([
    { key: 'config', value: data.config },
    { key: 'refs', value: data.refs },
    { key: 'perfil', value: data.perfil },
  ])
  return data
}

export function getStatus(): Promise<StatusResponse> {
  return apiFetch<StatusResponse>('/api/status')
}

export function startSyncEngine(): () => void {
  const tick = () => void processOutbox()
  window.addEventListener('online', tick)
  const iv = window.setInterval(tick, 30_000)
  tick()
  return () => {
    window.removeEventListener('online', tick)
    window.clearInterval(iv)
  }
}
