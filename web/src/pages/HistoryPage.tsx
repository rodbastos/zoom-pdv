import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CloudUpload, Pencil, RefreshCw, Receipt, Undo2 } from 'lucide-react'
import { apiFetch } from '../api'
import { useAuth } from '../auth'
import SaleEditModal, { type EditableItem } from '../components/SaleEditModal'
import { db } from '../db'
import { brl, fmtDateTime, round2 } from '../format'
import { useOnline } from '../hooks'
import { processOutbox } from '../sync'
import type {
  AppConfig,
  LocalSale,
  Refs,
  SalePayment,
  SaleStatus,
  ServerSale,
} from '../types'

const STATUS_LABEL: Record<SaleStatus, { label: string; cls: string }> = {
  pending: { label: 'Pendente', cls: 'bg-amber-500/15 text-amber-400' },
  server_pending: { label: 'Na fila do servidor', cls: 'bg-sky-500/15 text-sky-400' },
  synced: { label: 'Sincronizada', cls: 'bg-brand-500/15 text-brand-400' },
  error: { label: 'Erro', cls: 'bg-red-500/15 text-red-400' },
  canceled: { label: 'Estornada', cls: 'bg-slate-700/40 text-slate-400' },
}

const serverStatus = (s: ServerSale['status']): SaleStatus =>
  s === 'processing' || s === 'pending'
    ? 'server_pending'
    : s === 'canceled'
      ? 'canceled'
      : s === 'error'
        ? 'error'
        : 'synced'

interface HistoryRow {
  uuid: string
  createdAt: number
  itens: EditableItem[]
  pagamentos: SalePayment[]
  desconto: number
  total: number
  status: SaleStatus
  gc_venda_id?: number | null
  error?: string | null
  vendedor?: string | null
  local?: LocalSale
  server?: ServerSale
}

export default function HistoryPage() {
  const online = useOnline()
  const profile = useAuth((s) => s.profile)
  const isAdmin = profile?.role === 'admin'
  const [syncing, setSyncing] = useState(false)
  const [serverSales, setServerSales] = useState<ServerSale[]>([])
  const [editRow, setEditRow] = useState<HistoryRow | null>(null)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const localSales =
    useLiveQuery(() => db.sales.orderBy('createdAt').reverse().toArray(), []) ?? []
  const products = useLiveQuery(() => db.products.toArray(), []) ?? []
  const refs = useLiveQuery(() => db.meta.get('refs'), [])?.value as Refs | undefined
  const config = useLiveQuery(() => db.meta.get('config'), [])?.value as AppConfig | undefined

  const formas = (refs?.formas_pagamento ?? []).filter(
    (f) => !config?.formas_pagamento_ids || config.formas_pagamento_ids.includes(f.id),
  )

  const loadServer = useCallback(async () => {
    if (!isAdmin) return
    try {
      const res = await apiFetch<{ sales: ServerSale[] }>('/api/sales?limit=200')
      setServerSales(res.sales)
    } catch {
      /* sem servidor — histórico local já cobre */
    }
  }, [isAdmin])

  useEffect(() => {
    if (online) void loadServer()
  }, [online, loadServer])

  const productByKey = useMemo(() => {
    const m = new Map<string, { nome: string; valor: number }>()
    for (const p of products) {
      if (p.catalog_key) m.set(p.catalog_key, { nome: p.nome, valor: p.valor_venda })
    }
    return m
  }, [products])

  const rows = useMemo<HistoryRow[]>(() => {
    const itemNome = (produtoId: number, variacaoId: number | null | undefined, tipo: string) =>
      productByKey.get(
        tipo === 'servico' ? `servico:${produtoId}` : `produto:${produtoId}:${variacaoId ?? 0}`,
      )?.nome ?? `Item #${produtoId}`
    const formaNome = (id: number) =>
      refs?.formas_pagamento.find((f) => f.id === id)?.nome ?? `Forma #${id}`
    const byUuid = new Map(serverSales.map((s) => [s.client_uuid, s]))
    const localUuids = new Set(localSales.map((l) => l.uuid))
    const out: HistoryRow[] = localSales.map((s) => ({
      uuid: s.uuid,
      createdAt: s.createdAt,
      itens: s.itens.map((i) => ({ ...i })),
      pagamentos: s.pagamentos,
      desconto: s.desconto,
      total: s.total,
      status: s.status,
      gc_venda_id: s.gc_venda_id,
      error: s.error,
      vendedor: s.vendedor,
      local: s,
      server: byUuid.get(s.uuid),
    }))
    for (const s of serverSales) {
      if (localUuids.has(s.client_uuid)) continue
      out.push({
        uuid: s.client_uuid,
        createdAt: s.createdAt ?? s.receivedAt ?? 0,
        itens: s.itens.map((i, idx) => ({
          id: -(idx + 1),
          produto_id: i.produto_id,
          variacao_id: i.variacao_id ?? null,
          tipo: i.tipo ?? 'produto',
          nome: itemNome(i.produto_id, i.variacao_id, i.tipo ?? 'produto'),
          valor_venda: i.valor_venda,
          quantidade: i.quantidade,
        })),
        pagamentos: s.pagamentos.map((p) => ({
          forma_pagamento_id: p.forma_pagamento_id,
          forma_pagamento_nome: formaNome(p.forma_pagamento_id),
          valor: p.valor,
        })),
        desconto: s.desconto ?? 0,
        total: s.total,
        status: serverStatus(s.status),
        gc_venda_id: s.gc_venda_id,
        error: s.error,
        vendedor: s.created_by?.nome ?? null,
        server: s,
      })
    }
    return out.sort((a, b) => b.createdAt - a.createdAt)
  }, [localSales, serverSales, productByKey, refs])

  const syncNow = async () => {
    setSyncing(true)
    try {
      await processOutbox()
      await apiFetch('/api/sales/retry', { method: 'POST' }).catch(() => {})
      await loadServer()
    } finally {
      setSyncing(false)
    }
  }

  const saveEdit = async (row: HistoryRow, itens: EditableItem[], pagamentos: SalePayment[], desconto: number) => {
    setSaving(true)
    setMsg(null)
    try {
      const subtotal = round2(itens.reduce((a, i) => a + i.valor_venda * i.quantidade, 0))
      const total = Math.max(0, round2(subtotal - desconto))
      const localPatch = {
        itens: itens.map((i) => ({ ...i })),
        pagamentos,
        desconto,
        subtotal,
        total,
      }
      if (row.server) {
        const res = await apiFetch<{ sale: ServerSale }>(`/api/sales/${row.uuid}`, {
          method: 'PUT',
          body: JSON.stringify({
            itens: itens.map((i) => ({
              produto_id: i.produto_id,
              variacao_id: i.variacao_id ?? null,
              tipo: i.tipo ?? 'produto',
              quantidade: i.quantidade,
              valor_venda: i.valor_venda,
            })),
            pagamentos: pagamentos.map((p) => ({
              forma_pagamento_id: p.forma_pagamento_id,
              valor: p.valor,
            })),
            desconto,
            total,
          }),
        })
        if (row.local) {
          await db.sales.update(row.uuid, {
            ...localPatch,
            status: serverStatus(res.sale.status),
            error: res.sale.error ?? null,
          })
        }
        await loadServer()
      } else {
        await db.sales.update(row.uuid, {
          ...localPatch,
          status: 'pending',
          error: null,
        })
        void processOutbox()
      }
      setEditRow(null)
    } catch (e) {
      setMsg(`Falha ao salvar: ${e instanceof Error ? e.message : 'erro desconhecido'}`)
    } finally {
      setSaving(false)
    }
  }

  const estornar = async (row: HistoryRow) => {
    if (!window.confirm(`Estornar a venda #${row.uuid.slice(0, 8).toUpperCase()} de ${brl(row.total)}?`))
      return
    setMsg(null)
    try {
      if (row.server) {
        const res = await apiFetch<{ sale: ServerSale; cancel_pending?: boolean }>(
          `/api/sales/${row.uuid}/estorno`,
          { method: 'POST' },
        )
        if (row.local) {
          await db.sales.update(row.uuid, {
            status: res.sale.status === 'canceled' ? 'canceled' : 'server_pending',
            error: res.sale.error ?? null,
          })
        }
        await loadServer()
      } else {
        await db.sales.update(row.uuid, { status: 'canceled', error: null })
      }
    } catch (e) {
      setMsg(`Falha ao estornar: ${e instanceof Error ? e.message : 'erro desconhecido'}`)
    }
  }

  const canEdit = (row: HistoryRow) =>
    row.status !== 'canceled' &&
    (row.server ? isAdmin && online : row.status === 'pending' || row.status === 'error')
  const canRefund = (row: HistoryRow) =>
    row.status !== 'canceled' &&
    (row.server ? isAdmin && online : row.status === 'pending' || row.status === 'error')

  return (
    <div className="h-full overflow-y-auto p-4">
      <div className="mx-auto max-w-3xl">
        <div className="mb-4 flex items-center justify-between">
          <h1 className="text-lg font-bold">Vendas</h1>
          <button
            onClick={syncNow}
            disabled={syncing}
            className="flex items-center gap-2 rounded-xl bg-slate-800 px-4 py-2 text-sm font-semibold hover:bg-slate-700 disabled:opacity-50"
          >
            <RefreshCw size={15} className={syncing ? 'animate-spin' : ''} />
            Sincronizar agora
          </button>
        </div>

        {msg && <p className="mb-3 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-400">{msg}</p>}

        {rows.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-20 text-center text-slate-500">
            <Receipt size={44} className="text-slate-700" />
            <p>Nenhuma venda registrada neste dispositivo ainda.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {rows.map((s) => {
              const st = STATUS_LABEL[s.status]
              return (
                <div key={s.uuid} className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold">#{s.uuid.slice(0, 8).toUpperCase()}</span>
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${st.cls}`}>
                          {st.label}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-slate-500">
                        {fmtDateTime(s.createdAt)}
                        {s.vendedor ? ` · ${s.vendedor}` : ''}
                        {!s.local && ' · outro dispositivo'}
                      </div>
                      <div className="mt-2 line-clamp-1 text-sm text-slate-300">
                        {s.itens.map((i) => `${i.quantidade}× ${i.nome}`).join(', ')}
                      </div>
                      <div className="mt-1 text-xs text-slate-500">
                        {s.pagamentos.map((p) => `${p.forma_pagamento_nome} ${brl(p.valor)}`).join(' + ')}
                        {s.gc_venda_id ? ` · GestãoClick #${s.gc_venda_id}` : ''}
                      </div>
                      {s.error && <div className="mt-1 text-xs text-red-400">{s.error}</div>}
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="font-bold text-brand-400">{brl(s.total)}</div>
                      <div className="mt-2 flex justify-end gap-1.5">
                        {canEdit(s) && (
                          <button
                            onClick={() => setEditRow(s)}
                            title="Editar pedido"
                            className="flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-700"
                          >
                            <Pencil size={13} /> Editar
                          </button>
                        )}
                        {canRefund(s) && (
                          <button
                            onClick={() => void estornar(s)}
                            title="Estornar pedido"
                            className="flex items-center gap-1 rounded-lg bg-red-500/10 px-2.5 py-1.5 text-xs font-semibold text-red-400 hover:bg-red-500/20"
                          >
                            <Undo2 size={13} /> Estornar
                          </button>
                        )}
                        {s.status === 'error' && s.local && (
                          <button
                            onClick={async () => {
                              await db.sales.update(s.uuid, { status: 'pending', error: null })
                              void processOutbox()
                            }}
                            className="flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-700"
                          >
                            <CloudUpload size={13} /> Reenviar
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {editRow && (
        <SaleEditModal
          titulo={`Editar venda #${editRow.uuid.slice(0, 8).toUpperCase()}`}
          itens={editRow.itens}
          pagamentos={editRow.pagamentos}
          desconto={editRow.desconto}
          formas={formas}
          products={products}
          saving={saving}
          onSave={(itens, pagamentos, desconto) => void saveEdit(editRow, itens, pagamentos, desconto)}
          onClose={() => setEditRow(null)}
        />
      )}
    </div>
  )
}
