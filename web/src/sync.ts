import { ApiError, apiFetch } from './api'
import { useAuth } from './auth'
import { db } from './db'
import type {
  AppConfig,
  CatalogResponse,
  ConfigProfile,
  LocalSale,
  Refs,
  ServerSale,
  StatusResponse,
} from './types'

let running = false

function toServerSale(sale: LocalSale) {
  return {
    client_uuid: sale.uuid,
    perfil_id: sale.perfil_id,
    loja_id: sale.loja_id,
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
      if (sale.operador_uid && sale.operador_uid !== useAuth.getState().profile?.uid) continue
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
          await db.sales.update(sale.uuid, { status: 'server_pending', error: res.error ?? null })
        } else if (res.status === 'canceled') {
          await db.sales.update(sale.uuid, { status: 'canceled', error: null })
        } else {
          await db.sales.update(sale.uuid, {
            status: 'error',
            error: res.error ?? 'Erro desconhecido',
          })
        }
      } catch (e) {
        if (e instanceof ApiError && [400, 403, 409].includes(e.status)) {
          await db.sales.update(sale.uuid, { status: 'error', error: e.message })
          continue
        }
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
  for (const s of serverPending) {
    const user = useAuth.getState().profile
    if (user?.role !== 'admin' && s.operador_uid !== user?.uid &&
        (!s.perfil_id || !user?.perfil_ids?.includes(s.perfil_id))) continue
    try {
      const res = await apiFetch<{ sale: ServerSale }>(`/api/sales/${s.uuid}`)
      const st = res.sale.status
      if (st === 'synced') {
        await db.sales.update(s.uuid, {
          status: 'synced',
          gc_venda_id: res.sale.gc_venda_id ?? null,
          error: null,
        })
      } else if (st === 'canceled') {
        await db.sales.update(s.uuid, { status: 'canceled', error: null })
      } else if (st === 'error') {
        await db.sales.update(s.uuid, {
          status: 'error',
          error: res.sale.error ?? 'Erro no servidor',
        })
      } else if (s.error !== res.sale.error) {
        await db.sales.update(s.uuid, { error: res.sale.error ?? null })
      }
    } catch {
      /* offline ou api fora — reconcilia depois */
      break
    }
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
  legacy?: boolean
  lojas: ConfigProfile[]
  config: AppConfig
  refs: Refs
  perfil: { id: string; nome: string } | null
  base?: AppConfig
}

export async function refreshConfig(): Promise<ConfigResponse> {
  const uid = useAuth.getState().profile?.uid
  let data: ConfigResponse
  try {
    data = await apiFetch<ConfigResponse>('/api/config', { signal: AbortSignal.timeout(30_000) })
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 409) throw e
    // Older Functions require a selected profile even to read /config.
    data = { config: {}, perfil: null, lojas: [], refs: { lojas: [], situacoes: [], formas_pagamento: [] }, legacy: true }
  }
  if (data.legacy || !Array.isArray(data.lojas)) {
    const { profiles } = await apiFetch<{ profiles: ConfigProfile[] }>('/api/profiles', {
      signal: AbortSignal.timeout(15_000),
    })
    data.legacy = true
    data.lojas = profiles.map((p) => p.id === data.perfil?.id ? { ...p, ...data.config } : p)
  }
  if (!uid || uid !== useAuth.getState().profile?.uid) throw new Error('Conta alterada')
  return saveStoreConfig(uid, data)
}

export async function selectStore(uid: string, id: string, data: ConfigResponse) {
  if (uid !== useAuth.getState().profile?.uid) throw new Error('Conta alterada')
  if (!data.legacy) return saveStoreConfig(uid, undefined, id)
  // The legacy sales endpoint uses the account setting, not the submitted profile.
  await apiFetch('/api/me/settings', { method: 'PUT', body: JSON.stringify({ perfil_id: id }) })
  const updated = await refreshConfig()
  if (updated.perfil?.id !== id) throw new Error('O servidor não confirmou a loja. Atualize as lojas.')
  return updated
}

export function saveStoreConfig(uid: string, data?: ConfigResponse, id?: string) {
  return db.transaction('rw', db.meta, async () => {
    const key = `lojas:${uid}`
    const cached = (await db.meta.get(key))?.value as ConfigResponse | undefined
    const source = data ?? cached
    if (!source?.lojas) throw new Error('Atualize as lojas online')
    const wanted = id ?? cached?.perfil?.id ?? source.perfil?.id
    const selected = source.legacy
      ? source.lojas.find((p) => p.id === source.perfil?.id)
      : source.lojas.length === 1 ? source.lojas[0] : source.lojas.find((p) => p.id === wanted)
    const perfil = selected ? { id: selected.id, nome: selected.nome } : null
    const result = { ...source, perfil, config: selected ?? {} }
    await db.meta.put({ key, value: result })
    return result
  })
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
