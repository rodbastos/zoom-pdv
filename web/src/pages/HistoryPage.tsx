import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CloudUpload, RefreshCw, Receipt } from 'lucide-react'
import { apiFetch } from '../api'
import { db } from '../db'
import { brl, fmtDateTime } from '../format'
import { processOutbox } from '../sync'
import type { SaleStatus } from '../types'

const STATUS_LABEL: Record<SaleStatus, { label: string; cls: string }> = {
  pending: { label: 'Pendente', cls: 'bg-amber-500/15 text-amber-400' },
  server_pending: { label: 'Na fila do servidor', cls: 'bg-sky-500/15 text-sky-400' },
  synced: { label: 'Sincronizada', cls: 'bg-brand-500/15 text-brand-400' },
  error: { label: 'Erro', cls: 'bg-red-500/15 text-red-400' },
}

export default function HistoryPage() {
  const [syncing, setSyncing] = useState(false)
  const sales =
    useLiveQuery(() => db.sales.orderBy('createdAt').reverse().toArray(), []) ?? []

  const syncNow = async () => {
    setSyncing(true)
    try {
      await processOutbox()
      await apiFetch('/api/sales/retry', { method: 'POST' }).catch(() => {})
    } finally {
      setSyncing(false)
    }
  }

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

        {sales.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-20 text-center text-slate-500">
            <Receipt size={44} className="text-slate-700" />
            <p>Nenhuma venda registrada neste dispositivo ainda.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {sales.map((s) => {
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
                      {s.status === 'error' && (
                        <button
                          onClick={async () => {
                            await db.sales.update(s.uuid, { status: 'pending', error: null })
                            void processOutbox()
                          }}
                          className="mt-2 flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-700"
                        >
                          <CloudUpload size={13} /> Reenviar
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
