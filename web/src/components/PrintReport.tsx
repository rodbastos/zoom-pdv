import { createPortal } from 'react-dom'
import { brl, fmtDateTime } from '../format'
import type { HistoryRow } from '../pages/HistoryPage'
import type { SaleStatus } from '../types'

const STATUS: Record<SaleStatus, string> = {
  pending: 'Pendente',
  server_pending: 'Na fila do servidor',
  synced: 'Sincronizada',
  error: 'Erro',
  canceled: 'Estornada',
}

export default function PrintReport({
  rows,
  periodo,
  geradoEm,
}: {
  rows: HistoryRow[]
  periodo: string
  geradoEm: number
}) {
  const byForma = new Map<string, number>()
  const servicos = new Map<number, { nome: string; vendas: number; pessoas: number }>()
  let total = 0
  for (const r of rows) {
    if (r.status === 'canceled') continue
    total += r.total
    for (const p of r.pagamentos) {
      byForma.set(p.forma_pagamento_nome, (byForma.get(p.forma_pagamento_nome) ?? 0) + p.valor)
    }
    const seen = new Set<number>()
    for (const i of r.itens) {
      if (i.tipo !== 'servico') continue
      const s = servicos.get(i.produto_id) ?? { nome: i.nome, vendas: 0, pessoas: 0 }
      s.pessoas += i.quantidade
      if (!seen.has(i.produto_id)) {
        s.vendas += 1
        seen.add(i.produto_id)
      }
      servicos.set(i.produto_id, s)
    }
  }
  const totalPessoas = [...servicos.values()].reduce((a, s) => a + s.pessoas, 0)

  const plural = (n: number, s: string, p: string) => (n === 1 ? s : p)

  const cell: React.CSSProperties = { padding: '5px 4px', borderBottom: '1px solid #ddd' }

  return createPortal(
    <div className="print-report">
      <div style={{ maxWidth: 700, margin: '0 auto', fontFamily: 'system-ui, sans-serif' }}>
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          <div style={{ fontSize: 20, fontWeight: 800 }}>Relatório de vendas</div>
          <div style={{ fontSize: 12, color: '#555', marginTop: 4 }}>{periodo}</div>
          <div style={{ fontSize: 11, color: '#777', marginTop: 2 }}>
            Gerado em {fmtDateTime(geradoEm)}
          </div>
        </div>

        {servicos.size > 0 && (
          <div
            style={{
              border: '1.5px solid #000',
              borderRadius: 6,
              padding: '8px 12px',
              marginBottom: 16,
              fontSize: 12,
            }}
          >
            <div style={{ fontWeight: 700, marginBottom: 4 }}>Serviços vendidos</div>
            {[...servicos.values()].map((s) => (
              <div key={s.nome} style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>{s.nome}</span>
                <span>
                  {s.vendas} {plural(s.vendas, 'venda', 'vendas')} · {s.pessoas}{' '}
                  {plural(s.pessoas, 'pessoa', 'pessoas')}
                </span>
              </div>
            ))}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                borderTop: '1px solid #000',
                marginTop: 4,
                paddingTop: 4,
                fontWeight: 700,
              }}
            >
              <span>Total</span>
              <span>
                {totalPessoas} {plural(totalPessoas, 'pessoa', 'pessoas')}
              </span>
            </div>
          </div>
        )}

        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11, marginBottom: 16 }}>
          <thead>
            <tr>
              {['Venda', 'Data', 'Itens', 'Pagamento', 'Status', 'Total'].map((h, i) => (
                <th
                  key={h}
                  style={{
                    textAlign: i >= 5 ? 'right' : 'left',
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
            {rows.map((s) => (
              <tr key={s.uuid}>
                <td style={cell}>
                  #{s.uuid.slice(0, 8).toUpperCase()}
                  {s.gc_venda_id ? (
                    <div style={{ color: '#666' }}>GC #{s.gc_venda_id}</div>
                  ) : null}
                  {s.vendedor ? <div style={{ color: '#666' }}>{s.vendedor}</div> : null}
                </td>
                <td style={cell}>{fmtDateTime(s.createdAt)}</td>
                <td style={cell}>{s.itens.map((i) => `${i.quantidade}× ${i.nome}`).join(', ')}</td>
                <td style={cell}>
                  {s.pagamentos.map((p) => `${p.forma_pagamento_nome} ${brl(p.valor)}`).join(' + ')}
                </td>
                <td style={cell}>{STATUS[s.status]}</td>
                <td style={{ ...cell, textAlign: 'right', fontWeight: 600 }}>{brl(s.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div style={{ fontSize: 12, textAlign: 'right', marginBottom: 4 }}>
          {rows.length} venda{rows.length === 1 ? '' : 's'}
          {rows.some((r) => r.status === 'canceled') ? ' (estornadas não somadas)' : ''}
        </div>
        {[...byForma.entries()].map(([nome, valor]) => (
          <div key={nome} style={{ fontSize: 12, textAlign: 'right', color: '#444' }}>
            {nome}: {brl(valor)}
          </div>
        ))}
        <div style={{ fontSize: 15, fontWeight: 700, textAlign: 'right', marginTop: 4 }}>
          Total: {brl(total)}
        </div>
      </div>
    </div>,
    document.body,
  )
}
