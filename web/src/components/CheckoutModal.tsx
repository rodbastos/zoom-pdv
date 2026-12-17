import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CheckCircle2, Plus, Printer, X } from 'lucide-react'
import { db } from '../db'
import { brl, round2 } from '../format'
import type { AppConfig, LocalSale, Refs, SalePayment } from '../types'

interface Props {
  total: number
  onConfirm: (pagamentos: SalePayment[]) => Promise<LocalSale>
  onPrint: (sale: LocalSale) => void
  onClose: () => void
}

export default function CheckoutModal({ total, onConfirm, onPrint, onClose }: Props) {
  const refs = useLiveQuery(() => db.meta.get('refs'), [])?.value as Refs | undefined
  const config = useLiveQuery(() => db.meta.get('config'), [])?.value as AppConfig | undefined
  const permitidas = config?.formas_pagamento_ids
  const formas = (refs?.formas_pagamento ?? []).filter(
    (f) => !permitidas || permitidas.includes(f.id),
  )
  const [selectedRows, setSelectedRows] = useState<SalePayment[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState<LocalSale | null>(null)
  const rows = selectedRows ?? (formas.length > 0 ? [{
    forma_pagamento_id: formas[0].id,
    forma_pagamento_nome: formas[0].nome,
    valor: total,
  }] : [])

  const pago = round2(rows.reduce((a, r) => a + (r.valor || 0), 0))
  const restante = round2(total - pago)
  const valido =
    rows.length > 0 &&
    rows.every((r) => r.forma_pagamento_id > 0 && r.valor > 0) &&
    Math.abs(restante) < 0.005

  const updateRow = (i: number, patch: Partial<SalePayment>) =>
    setSelectedRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  const addRow = () => {
    const livres = formas.filter((f) => !rows.some((r) => r.forma_pagamento_id === f.id))
    const f = livres[0] ?? formas[0]
    if (!f) return
    setSelectedRows([
      ...rows,
      { forma_pagamento_id: f.id, forma_pagamento_nome: f.nome, valor: Math.max(0, restante) },
    ])
  }

  const confirm = async () => {
    setSaving(true)
    try {
      const sale = await onConfirm(rows)
      setDone(sale)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-6">
      <div className="flex max-h-[92dvh] w-full max-w-md flex-col rounded-t-2xl border border-slate-800 bg-slate-900 sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <h2 className="text-lg font-bold">{done ? 'Venda registrada' : 'Pagamento'}</h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X size={20} />
          </button>
        </div>

        {done ? (
          <div className="flex flex-col items-center gap-4 px-6 py-10">
            <CheckCircle2 size={56} className="text-brand-400" />
            <div className="text-center">
              <div className="text-2xl font-bold text-brand-400">{brl(done.total)}</div>
              <div className="mt-1 text-sm text-slate-400">
                {done.pagamentos.map((p) => `${p.forma_pagamento_nome} ${brl(p.valor)}`).join(' + ')}
              </div>
            </div>
            <button
              onClick={() => onPrint(done)}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-100 py-3.5 font-bold text-slate-900 hover:bg-slate-200"
            >
              <Printer size={18} />
              Imprimir termo de consentimento
            </button>
            <button
              onClick={onClose}
              className="w-full rounded-xl border border-slate-700 py-3 font-semibold text-slate-300 hover:bg-slate-800"
            >
              Nova venda
            </button>
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              <div className="mb-4 flex items-baseline justify-between">
                <span className="text-sm text-slate-400">Total a pagar</span>
                <span className="text-2xl font-bold text-brand-400">{brl(total)}</span>
              </div>

              {rows.map((r, i) => (
                <div key={i} className="mb-3 flex items-center gap-2">
                  <select
                    value={r.forma_pagamento_id}
                    onChange={(e) => {
                      const f = formas.find((x) => x.id === Number(e.target.value))
                      updateRow(i, {
                        forma_pagamento_id: Number(e.target.value),
                        forma_pagamento_nome: f?.nome ?? '',
                      })
                    }}
                    className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-3 outline-none focus:border-brand-500"
                  >
                    {formas.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.nome}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={r.valor || ''}
                    onChange={(e) => updateRow(i, { valor: Number(e.target.value) })}
                    className="w-28 rounded-xl border border-slate-700 bg-slate-800 px-3 py-3 text-right outline-none focus:border-brand-500"
                  />
                  {rows.length > 1 && (
                    <button
                      onClick={() => setSelectedRows(rows.filter((_, j) => j !== i))}
                      className="rounded-lg p-2 text-slate-500 hover:bg-slate-800 hover:text-red-400"
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>
              ))}

              {formas.length > 1 && (
                <button
                  onClick={addRow}
                  className="mb-3 flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-medium text-brand-400 hover:bg-brand-500/10"
                >
                  <Plus size={15} /> Dividir pagamento
                </button>
              )}

              {formas.length === 0 && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-300">
                  Nenhuma forma de pagamento disponível nesta loja. Confira a seleção de formas
                  aceitas em Config quando estiver online.
                </div>
              )}

              <div className="mt-2 flex items-center justify-between text-sm">
                <span className="text-slate-400">Restante</span>
                <span className={restante > 0.004 ? 'font-semibold text-amber-400' : 'font-semibold text-brand-400'}>
                  {brl(Math.max(0, restante))}
                </span>
              </div>
            </div>

            <div className="border-t border-slate-800 p-5">
              <button
                disabled={!valido || saving}
                onClick={confirm}
                className="w-full rounded-xl bg-brand-500 py-3.5 font-bold text-brand-ink hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-600"
              >
                {saving ? 'Registrando…' : 'Confirmar venda'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
