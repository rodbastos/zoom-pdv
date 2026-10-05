import { Minus, Plus, Trash2 } from 'lucide-react'
import { brl } from '../format'
import { cartTotals, useCart } from '../store'

export default function CartPanel({ onCheckout }: { onCheckout: () => void }) {
  const itens = useCart((s) => s.itens)
  const desconto = useCart((s) => s.desconto)
  const setQty = useCart((s) => s.setQty)
  const remove = useCart((s) => s.remove)
  const setDesconto = useCart((s) => s.setDesconto)
  const { subtotal, total } = cartTotals(itens, desconto)

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-800 px-4 py-3">
        <h2 className="font-semibold">Carrinho</h2>
        <p className="text-xs text-slate-500">
          {itens.length === 0 ? 'Toque nos produtos para adicionar' : `${itens.length} item(ns)`}
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {itens.map((i) => (
          <div key={i.id} className="border-b border-slate-800/60 px-4 py-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium">{i.nome}</div>
                <div className="text-xs text-slate-500">{brl(i.valor_venda)} un.</div>
              </div>
              <button
                onClick={() => remove(i.id)}
                className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-red-400"
                aria-label="Remover"
              >
                <Trash2 size={15} />
              </button>
            </div>
            <div className="mt-2 flex items-center justify-between">
              <div className="flex items-center gap-1 rounded-lg bg-slate-800 p-1">
                <button
                  onClick={() => setQty(i.id, i.quantidade - 1)}
                  className="flex h-7 w-7 items-center justify-center rounded-md bg-slate-700 hover:bg-slate-600 active:bg-slate-500"
                >
                  <Minus size={14} />
                </button>
                <span className="w-8 text-center text-sm font-semibold">{i.quantidade}</span>
                <button
                  onClick={() => setQty(i.id, i.quantidade + 1)}
                  className="flex h-7 w-7 items-center justify-center rounded-md bg-slate-700 hover:bg-slate-600 active:bg-slate-500"
                >
                  <Plus size={14} />
                </button>
              </div>
              <div className="text-sm font-semibold">{brl(i.valor_venda * i.quantidade)}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="border-t border-slate-800 p-4">
        <div className="mb-2 flex items-center justify-between text-sm">
          <span className="text-slate-400">Subtotal</span>
          <span>{brl(subtotal)}</span>
        </div>
        <div className="mb-2 flex items-center justify-between gap-2 text-sm">
          <span className="text-slate-400">Desconto R$</span>
          <input
            type="number"
            min={0}
            step="0.01"
            value={desconto || ''}
            placeholder="0,00"
            onChange={(e) => setDesconto(Number(e.target.value))}
            className="w-24 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-right outline-none focus:border-brand-500"
          />
        </div>
        <div className="mb-4 flex items-center justify-between">
          <span className="font-semibold">Total</span>
          <span className="text-xl font-bold text-brand-400">{brl(total)}</span>
        </div>
        <button
          disabled={itens.length === 0}
          onClick={onCheckout}
          className="w-full rounded-xl bg-brand-500 py-3.5 text-base font-bold text-brand-ink transition-colors hover:bg-brand-hover active:bg-brand-600 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-600"
        >
          Finalizar venda
        </button>
      </div>
    </div>
  )
}
