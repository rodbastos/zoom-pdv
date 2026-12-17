import { createPortal } from 'react-dom'
import { brl, fmtDateTime } from '../format'
import type { LocalSale } from '../types'

export default function PrintTermo({ sale, termo }: { sale: LocalSale; termo: string }) {
  return createPortal(
    <div className="print-termo">
      <div style={{ maxWidth: 700, margin: '0 auto', fontFamily: 'system-ui, sans-serif' }}>
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <div style={{ fontSize: 22, fontWeight: 800 }}>
            {(sale.loja_nome ?? 'ZOOM AVENTURA').toUpperCase()}
          </div>
          <div style={{ fontSize: 15, fontWeight: 600, marginTop: 4 }}>
            Termo de Consentimento e Responsabilidade
          </div>
          <div style={{ fontSize: 11, color: '#555', marginTop: 6 }}>
            Venda {sale.uuid.slice(0, 8).toUpperCase()} · {fmtDateTime(sale.createdAt)}
          </div>
        </div>

        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginBottom: 16 }}>
          <thead>
            <tr>
              {['Produto', 'Qtd', 'Unitário', 'Total'].map((h, i) => (
                <th
                  key={h}
                  style={{
                    textAlign: i === 0 ? 'left' : 'right',
                    borderBottom: '1.5px solid #000',
                    padding: '6px 4px',
                  }}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sale.itens.map((i) => (
              <tr key={i.id}>
                <td style={{ padding: '5px 4px', borderBottom: '1px solid #ddd' }}>{i.nome}</td>
                <td style={{ padding: '5px 4px', borderBottom: '1px solid #ddd', textAlign: 'right' }}>
                  {i.quantidade}
                </td>
                <td style={{ padding: '5px 4px', borderBottom: '1px solid #ddd', textAlign: 'right' }}>
                  {brl(i.valor_venda)}
                </td>
                <td style={{ padding: '5px 4px', borderBottom: '1px solid #ddd', textAlign: 'right' }}>
                  {brl(i.valor_venda * i.quantidade)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div style={{ fontSize: 12, marginBottom: 6, textAlign: 'right' }}>
          Subtotal: {brl(sale.subtotal)}
          {sale.desconto > 0 && ` · Desconto: ${brl(sale.desconto)}`}
        </div>
        <div style={{ fontSize: 15, fontWeight: 700, textAlign: 'right', marginBottom: 4 }}>
          Total: {brl(sale.total)}
        </div>
        <div style={{ fontSize: 11, color: '#555', textAlign: 'right', marginBottom: 28 }}>
          Pagamento: {sale.pagamentos.map((p) => `${p.forma_pagamento_nome} (${brl(p.valor)})`).join(' + ')}
        </div>

        <div style={{ fontSize: 12, lineHeight: 1.6, whiteSpace: 'pre-wrap', marginBottom: 48 }}>
          {termo}
        </div>

        <div style={{ marginTop: 64 }}>
          <div style={{ borderTop: '1px solid #000', width: '70%', margin: '0 auto', paddingTop: 6, textAlign: 'center', fontSize: 12 }}>
            Assinatura do cliente
          </div>
          <div style={{ textAlign: 'center', fontSize: 12, marginTop: 24 }}>
            Data: ____ / ____ / ________
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
