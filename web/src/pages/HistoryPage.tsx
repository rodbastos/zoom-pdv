import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CalendarDays, CloudUpload, FileDown, Pencil, RefreshCw, Receipt, Undo2 } from 'lucide-react'
import { apiFetch } from '../api'
import { useAuth } from '../auth'
import PrintReport from '../components/PrintReport'
import SaleEditModal, { type EditableItem } from '../components/SaleEditModal'
import { db } from '../db'
import { brl, fmtDateTime, round2 } from '../format'
import { useOnline } from '../hooks'
import { processOutbox, refreshCatalog, refreshConfig, type ConfigResponse } from '../sync'
import type {
  LocalSale,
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

const dateKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const toMinutes = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

export interface HistoryRow {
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
  loja?: string | null
  local?: LocalSale
  server?: ServerSale
}

export default function HistoryPage() {
  const online = useOnline()
  const profile = useAuth((s) => s.profile)
  const isAdmin = profile?.role === 'admin'
  const [syncing, setSyncing] = useState(false)
  const [serverSales, setServerSales] = useState<ServerSale[]>([])
  const [source, setSource] = useState<'loading' | 'server' | 'failed'>('loading')
  const requestId = useRef(0)
  const [editRow, setEditRow] = useState<HistoryRow | null>(null)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [dayFilter, setDayFilter] = useState('')
  const [timeFrom, setTimeFrom] = useState('')
  const [timeTo, setTimeTo] = useState('')
  const [todayOnly, setTodayOnly] = useState(
    () => localStorage.getItem('pdv_history_today') === 'on',
  )
  const [today, setTodayKey] = useState(() => dateKey(new Date()))
  const [printAt, setPrintAt] = useState<number | null>(null)

  const setToday = (on: boolean) => {
    setTodayOnly(on)
    localStorage.setItem('pdv_history_today', on ? 'on' : 'off')
    if (on) {
      setTodayKey(dateKey(new Date()))
      setTimeFrom('')
      setTimeTo('')
    }
  }

  const effectiveDay = todayOnly ? today : dayFilter

  const sales = useLiveQuery(() => db.sales.orderBy('createdAt').reverse().toArray(), [])
  const localSales = useMemo(() => (sales ?? []).filter((s) => isAdmin ||
    (s.perfil_id && profile?.perfil_ids?.includes(s.perfil_id))), [sales, isAdmin, profile])
  const products = useLiveQuery(() => db.products.toArray(), [], [])
  const data = useLiveQuery(async () =>
    (await db.meta.get(`lojas:${profile?.uid}`))?.value as ConfigResponse | undefined, [profile?.uid])
  const refs = data?.refs
  const config = editRow?.server?.config_snapshot ??
    data?.lojas.find((p) => p.id === editRow?.local?.perfil_id)

  const formas = (refs?.formas_pagamento ?? []).filter(
    (f) => !config?.formas_pagamento_ids || config.formas_pagamento_ids.includes(f.id),
  )

  const loadServer = useCallback(async () => {
    const id = ++requestId.current
    try {
      const res = await apiFetch<{ sales: ServerSale[] }>('/api/sales?limit=200', {
        signal: AbortSignal.timeout(20_000),
      })
      if (id !== requestId.current) return
      setServerSales(res.sales)
      setSource('server')
    } catch {
      if (id === requestId.current) setSource('failed')
    }
  }, [])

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
    const localByUuid = new Map(localSales.map((l) => [l.uuid, l]))
    const out: HistoryRow[] = localSales.filter((s) => !byUuid.has(s.uuid)).map((s) => ({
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
      loja: s.loja_nome,
      local: s,
    }))
    for (const s of serverSales) {
      const local = localByUuid.get(s.client_uuid)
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
        vendedor: s.created_by?.nome ?? local?.vendedor,
        loja: s.perfil_nome ?? local?.loja_nome,
        local,
        server: s,
      })
    }
    return out.sort((a, b) => b.createdAt - a.createdAt)
  }, [localSales, serverSales, productByKey, refs])

  const filteredRows = useMemo(() => {
    if (!effectiveDay && !timeFrom && !timeTo) return rows
    const fromMin = timeFrom ? toMinutes(timeFrom) : null
    const toMin = timeTo ? toMinutes(timeTo) : null
    return rows.filter((r) => {
      const d = new Date(r.createdAt)
      if (effectiveDay && dateKey(d) !== effectiveDay) return false
      const mins = d.getHours() * 60 + d.getMinutes()
      if (fromMin != null && mins < fromMin) return false
      if (toMin != null && mins > toMin) return false
      return true
    })
  }, [rows, effectiveDay, timeFrom, timeTo])

  const filteredTotal = useMemo(
    () => filteredRows.reduce((a, r) => a + (r.status === 'canceled' ? 0 : r.total), 0),
    [filteredRows],
  )

  const periodo = [
    effectiveDay
      ? `Dia ${new Date(`${effectiveDay}T00:00:00`).toLocaleDateString('pt-BR')}`
      : 'Todos os dias',
    timeFrom || timeTo ? `Horário ${timeFrom || '00:00'}–${timeTo || '23:59'}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  const exportReport = () => {
    if (!filteredRows.length || printAt != null) return
    setPrintAt(Date.now())
    const clear = () => {
      setPrintAt(null)
      window.removeEventListener('afterprint', clear)
    }
    window.addEventListener('afterprint', clear)
    setTimeout(() => window.print(), 60)
  }

  const syncNow = async () => {
    setSyncing(true)
    try {
      await processOutbox()
      setMsg(null)
      await apiFetch('/api/sales/retry', { method: 'POST' }).catch(() =>
        setMsg('Não foi possível reprocessar a fila do servidor.'))
      await refreshCatalog().catch(() => {})
      await refreshConfig().catch(() => {})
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
      setEditRow(null)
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
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="w-full sm:w-auto sm:flex-1">
            <h1 className="text-lg font-bold">Vendas</h1>
            <p role="status" className="text-xs text-slate-500">
              {!online || source === 'failed'
                ? `${online ? 'Servidor indisponível' : 'Offline'} · ${serverSales.length ? 'Última consulta e vendas locais' : 'Somente este dispositivo'}`
                : source === 'loading' ? 'Consultando o servidor…'
                  : `Todos os dispositivos · ${isAdmin ? 'Todas as lojas' : 'Lojas autorizadas'} · Até 200 vendas do servidor e vendas locais`}
            </p>
          </div>
          <button
            onClick={exportReport}
            disabled={filteredRows.length === 0 || printAt != null}
            className="flex items-center gap-2 rounded-xl bg-slate-800 px-3 py-2 text-sm font-semibold hover:bg-slate-700 disabled:opacity-50"
          >
            <FileDown size={15} /> Exportar relatório
          </button>
          <button
            onClick={syncNow}
            disabled={!online || syncing || source === 'loading'}
            className="flex items-center gap-2 rounded-xl bg-slate-800 px-3 py-2 text-sm font-semibold hover:bg-slate-700 disabled:opacity-50"
          >
            <RefreshCw size={15} className={syncing ? 'animate-spin' : ''} />
            Sincronizar agora
          </button>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <button
            onClick={() => setToday(!todayOnly)}
            aria-pressed={todayOnly}
            className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold ${
              todayOnly
                ? 'bg-brand-500 text-brand-ink hover:bg-brand-hover'
                : 'bg-slate-800 hover:bg-slate-700'
            }`}
          >
            <CalendarDays size={15} /> Vendas do dia
          </button>
          <input
            type="date"
            aria-label="Filtrar por dia"
            value={effectiveDay}
            onChange={(e) => { setToday(false); setDayFilter(e.target.value) }}
            className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-sm outline-none focus:border-brand-500"
          />
          <input
            type="time"
            aria-label="Horário inicial"
            value={timeFrom}
            onChange={(e) => setTimeFrom(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-sm outline-none focus:border-brand-500"
          />
          <span className="text-xs text-slate-500">até</span>
          <input
            type="time"
            aria-label="Horário final"
            value={timeTo}
            onChange={(e) => setTimeTo(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-sm outline-none focus:border-brand-500"
          />
          {(effectiveDay || timeFrom || timeTo) && (
            <button
              onClick={() => { setToday(false); setDayFilter(''); setTimeFrom(''); setTimeTo('') }}
              className="text-sm font-semibold text-slate-400 hover:text-slate-200"
            >
              Limpar
            </button>
          )}
          <span className="ml-auto text-xs text-slate-500">
            {filteredRows.length} venda{filteredRows.length === 1 ? '' : 's'} · {brl(filteredTotal)}
          </span>
        </div>

        {msg && <p className="mb-3 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-400">{msg}</p>}

        {rows.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-20 text-center text-slate-500">
            <Receipt size={44} className="text-slate-700" />
            <p>{online && source === 'loading' ? 'Buscando vendas…' : 'Nenhuma venda disponível.'}</p>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-20 text-center text-slate-500">
            <Receipt size={44} className="text-slate-700" />
            <p>Nenhuma venda no período selecionado.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {filteredRows.map((s) => {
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
                        {s.loja ? ` · ${s.loja}` : ''}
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
                        {s.status === 'error' && s.local && !s.server && (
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
          products={products.filter((p) => config?.catalog_item_ids
            ? config.catalog_item_ids.includes(p.catalog_key ?? '')
            : p.tipo === 'servico' && p.valor_venda > 0)}
          saving={saving}
          onSave={(itens, pagamentos, desconto) => void saveEdit(editRow, itens, pagamentos, desconto)}
          onCancel={() => {
            setSaving(true)
            void estornar(editRow).finally(() => setSaving(false))
          }}
          onClose={() => setEditRow(null)}
        />
      )}

      {printAt != null && (
        <PrintReport rows={filteredRows} periodo={periodo} geradoEm={printAt} />
      )}
    </div>
  )
}
