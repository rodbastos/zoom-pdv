import { create } from 'zustand'
import type { CartItem, Product } from './types'
import { round2 } from './format'

interface CartState {
  itens: CartItem[]
  desconto: number
  add: (p: Product) => void
  remove: (id: number) => void
  setQty: (id: number, qtd: number) => void
  setDesconto: (v: number) => void
  clear: () => void
}

export const useCart = create<CartState>((set) => ({
  itens: [],
  desconto: 0,
  add: (p) =>
    set((s) => {
      const exists = s.itens.some((i) => i.id === p.id)
      return {
        itens: exists
          ? s.itens.map((i) => (i.id === p.id ? { ...i, quantidade: i.quantidade + 1 } : i))
          : [
              ...s.itens,
              {
                id: p.id,
                produto_id: p.produto_id,
                variacao_id: p.variacao_id ?? null,
                tipo: p.tipo ?? 'produto',
                nome: p.nome,
                valor_venda: p.valor_venda,
                quantidade: 1,
              },
            ],
      }
    }),
  remove: (id) => set((s) => ({ itens: s.itens.filter((i) => i.id !== id) })),
  setQty: (id, qtd) =>
    set((s) => ({
      itens:
        qtd <= 0
          ? s.itens.filter((i) => i.id !== id)
          : s.itens.map((i) => (i.id === id ? { ...i, quantidade: qtd } : i)),
    })),
  setDesconto: (v) => set({ desconto: Math.max(0, round2(v || 0)) }),
  clear: () => set({ itens: [], desconto: 0 }),
}))

export function cartTotals(itens: CartItem[], desconto: number) {
  const subtotal = round2(itens.reduce((acc, i) => acc + i.valor_venda * i.quantidade, 0))
  const total = Math.max(0, round2(subtotal - desconto))
  const count = itens.reduce((acc, i) => acc + i.quantidade, 0)
  return { subtotal, total, count }
}
