import { useMemo, useState } from 'react'
import { Minus, Plus, Search, Trash2, X } from 'lucide-react'
import { brl, round2 } from '../format'
import type { NamedRef, Product, SalePayment } from '../types'

export interface EditableItem {
  id: number
  produto_id: number
  variacao_id?: number | null
  tipo?: 'produto' | 'servico'
  nome: string
  valor_venda: number
  quantidade: number
}

interface Props {
  titulo: string
  itens: EditableItem[]
  pagamentos: SalePayment[]
  desconto: number
  formas: NamedRef[]
  products: Product[]
  saving: boolean
  onSave: (itens: EditableItem[], pagamentos: SalePayment[], desconto: number) => void
  /** chamado quando o usuário zerou todos os itens — cancela/estorna o pedido */
  onCancel?: () => void
  onClose: () => void
}

export default function SaleEditModal({
  titulo,
  itens: itensInicial,
  pagamentos: pagamentosInicial,
  desconto: descontoInicial,
  formas,
  products,
  saving,
  onSave,
  onCancel,
  onClose,
}: Props) {
  const [itens, setItens] = useState<EditableItem[]>(itensInicial)
  const [pagamentos, setPagamentos] = useState<SalePayment[]>(pagamentosInicial)
  const [desconto, setDesconto] = useState(descontoInicial)
  const [busca, setBusca] = useState('')

  const subtotal = round2(itens.reduce((acc, i) => acc + i.valor_venda * i.quantidade, 0))
  const total = Math.max(0, round2(subtotal - desconto))
  const pago = round2(pagamentos.reduce((a, p) => a + (p.valor || 0), 0))
  const restante = round2(total - pago)
  const valido =
    itens.length > 0 &&
    itens.every((i) => i.quantidade > 0) &&
    pagamentos.length > 0 &&
    pagamentos.every((p) => p.forma_pagamento_id > 0 && p.valor > 0) &&
    Math.abs(restante) < 0.005

  const setQty = (id: number, qtd: number) =>
    setItens(
      qtd <= 0
        ? itens.filter((i) => i.id !== id)
        : itens.map((i) => (i.id === id ? { ...i, quantidade: qtd } : i)),
    )

  const addProduct = (p: Product) => {
    const exists = itens.find(
      (i) =>
        i.produto_id === p.produto_id &&
        (i.variacao_id ?? 0) === (p.variacao_id ?? 0) &&
        (i.tipo ?? 'produto') === (p.tipo ?? 'produto'),
    )
    if (exists) setQty(exists.id, exists.quantidade + 1)
    else
      setItens([
        ...itens,
        {
          id: p.id,
          produto_id: p.produto_id,
          variacao_id: p.variacao_id ?? null,
          tipo: p.tipo ?? 'produto',
          nome: p.nome,
          valor_venda: p.valor_venda,
          quantidade: 1,
        },
      ])
    setBusca('')
  }

  const sugestoes = useMemo(() => {
    const q = busca.trim().toLowerCase()
    if (!q) return []
    return products
      .filter(
        (p) =>
          p.nome.toLowerCase().includes(q) || (p.codigo ?? '').toLowerCase().includes(q),
      )
      .slice(0, 6)
  }, [products, busca])

  const updatePagamento = (i: number, patch: Partial<SalePayment>) =>
    setPagamentos(pagamentos.map((p, j) => (j === i ? { ...p, ...patch } : p)))

  const addPagamento = () => {
    const livres = formas.filter((f) => !pagamentos.some((p) => p.forma_pagamento_id === f.id))
    const f = livres[0] ?? formas[0]
    if (!f) return
    setPagamentos([
      ...pagamentos,
      { forma_pagamento_id: f.id, forma_pagamento_nome: f.nome, valor: Math.max(0, restante) },
    ])
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-6">
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-2xl border border-slate-800 bg-slate-900 sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <h2 className="text-lg font-bold">{titulo}</h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X size={20} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="relative mb-3">
            <Search size={15} className="absolute top-1/2 left-3 -translate-y-1/2 text-slate-500" />
            <input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Adicionar item do catálogo…"
              className="w-full rounded-xl border border-slate-700 bg-slate-800 py-2 pr-3 pl-9 text-sm outline-none focus:border-brand-500"
            />
            {sugestoes.length > 0 && (
              <div className="absolute inset-x-0 top-full z-10 mt-1 overflow-hidden rounded-xl border border-slate-700 bg-slate-800 shadow-xl">
                {sugestoes.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => addProduct(p)}
                    className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-slate-700"
                  >
                    <span className="min-w-0 flex-1 truncate">{p.nome}</span>
                    <span className="shrink-0 text-xs font-semibold text-brand-400">
                      {brl(p.valor_venda)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-1">
            {itens.map((i) => (
              <div key={i.id} className="flex items-center gap-2 rounded-lg bg-slate-800/60 px-2 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{i.nome}</div>
                  <div className="text-xs text-slate-500">{brl(i.valor_venda)} un.</div>
                </div>
                <div className="flex items-center gap-1 rounded-lg bg-slate-800 p-1">
                  <button
                    onClick={() => setQty(i.id, i.quantidade - 1)}
                    className="flex h-7 w-7 items-center justify-center rounded-md bg-slate-700 hover:bg-slate-600"
                  >
                    <Minus size={13} />
                  </button>
                  <span className="w-7 text-center text-sm font-semibold">{i.quantidade}</span>
                  <button
                    onClick={() => setQty(i.id, i.quantidade + 1)}
                    className="flex h-7 w-7 items-center justify-center rounded-md bg-slate-700 hover:bg-slate-600"
                  >
                    <Plus size={13} />
                  </button>
                </div>
                <button
                  onClick={() => setQty(i.id, 0)}
                  className="rounded p-1.5 text-slate-500 hover:bg-slate-800 hover:text-red-400"
                  aria-label="Remover"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
            {itens.length === 0 && (
              <p className="py-3 text-center text-sm text-slate-500">Pedido sem itens.</p>
            )}
          </div>

          <div className="mt-4 flex items-center justify-between gap-2 text-sm">
            <span className="text-slate-400">Desconto R$</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={desconto || ''}
              placeholder="0,00"
              onChange={(e) => setDesconto(Math.max(0, Number(e.target.value) || 0))}
              className="w-24 rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-right outline-none focus:border-brand-500"
            />
          </div>

          <div className="mt-4 border-t border-slate-800 pt-3">
            <div className="mb-2 text-xs font-semibold text-slate-400">Pagamentos</div>
            {pagamentos.map((p, i) => (
              <div key={i} className="mb-2 flex items-center gap-2">
                <select
                  value={p.forma_pagamento_id}
                  onChange={(e) => {
                    const f = formas.find((x) => x.id === Number(e.target.value))
                    updatePagamento(i, {
                      forma_pagamento_id: Number(e.target.value),
                      forma_pagamento_nome: f?.nome ?? '',
                    })
                  }}
                  className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm outline-none focus:border-brand-500"
                >
                  {!formas.some((f) => f.id === p.forma_pagamento_id) && (
                    <option value={p.forma_pagamento_id}>
                      {p.forma_pagamento_nome || `Forma #${p.forma_pagamento_id}`}
                    </option>
                  )}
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
                  value={p.valor || ''}
                  onChange={(e) => updatePagamento(i, { valor: Number(e.target.value) })}
                  className="w-24 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-right text-sm outline-none focus:border-brand-500"
                />
                {pagamentos.length > 1 && (
                  <button
                    onClick={() => setPagamentos(pagamentos.filter((_, j) => j !== i))}
                    className="rounded-lg p-2 text-slate-500 hover:bg-slate-800 hover:text-red-400"
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
            ))}
            {formas.length > 1 && (
              <button
                onClick={addPagamento}
                className="flex items-center gap-1.5 rounded-lg px-1 py-1 text-sm font-medium text-brand-400 hover:bg-brand-500/10"
              >
                <Plus size={14} /> Adicionar pagamento
              </button>
            )}
            {formas.length === 0 && (
              <p className="text-xs text-amber-400">
                Nenhuma forma de pagamento carregada neste dispositivo.
              </p>
            )}
          </div>
        </div>

        <div className="border-t border-slate-800 p-5">
          <div className="mb-3 flex items-center justify-between text-sm">
            <span className="text-slate-400">
              Subtotal {brl(subtotal)} · Restante {brl(Math.max(0, restante))}
            </span>
            <span className="text-xl font-bold text-brand-400">{brl(total)}</span>
          </div>
          {itens.length === 0 && onCancel ? (
            <button
              disabled={saving}
              onClick={onCancel}
              className="w-full rounded-xl bg-red-500 py-3.5 font-bold text-white hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? 'Cancelando…' : 'Cancelar pedido'}
            </button>
          ) : (
            <button
              disabled={!valido || saving}
              onClick={() => onSave(itens, pagamentos, round2(desconto))}
              className="w-full rounded-xl bg-brand-500 py-3.5 font-bold text-brand-ink hover:bg-brand-hover disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-600"
            >
              {saving ? 'Salvando…' : 'Salvar alterações'}
            </button>
          )}
          <p className="mt-2 text-center text-[11px] text-slate-500">
            {itens.length === 0
              ? 'Sem itens, o pedido será estornado (ou cancelado se ainda não foi enviado).'
              : 'Se a venda já foi para o GestãoClick, a alteração é enviada na hora; senão, entra na fila de sincronização.'}
          </p>
        </div>
      </div>
    </div>
  )
}
