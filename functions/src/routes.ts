import cors from 'cors'
import express from 'express'
import { gcGet, gcGetAll } from './gestaoClick'
import { referenceData, retryPendingSales, submitSaleToGestaoClick } from './sales'
import {
  countPending,
  getCache,
  getConfig,
  getSale,
  listSalesByStatus,
  putSale,
  saveConfig,
  setCache,
} from './store'
import type { NamedRef, SaleIn } from './types'

export const app = express()
app.use(cors({ origin: true }))
app.use(express.json({ limit: '1mb' }))

app.use((req, res, next) => {
  const required = process.env.PDV_API_KEY
  if (required && req.headers['x-pdv-key'] !== required) {
    res.status(401).json({ error: 'Chave do PDV inválida ou ausente' })
    return
  }
  next()
})

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

const strOrNull = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v.trim() : ''
  return s || null
}

function fotoUrl(fotos: unknown): string | null {
  if (!Array.isArray(fotos) || fotos.length === 0) return null
  const f = fotos[0] as Record<string, unknown>
  const inner = (f?.foto ?? f) as Record<string, unknown>
  for (const k of ['url', 'link', 'imagem', 'src']) {
    if (typeof inner?.[k] === 'string' && inner[k]) return inner[k] as string
  }
  return typeof f === 'string' ? f : null
}

function valorDe(v: Record<string, unknown>, fallback: number): number {
  const valores = Array.isArray(v.valores) ? (v.valores as Record<string, unknown>[]) : []
  const preco = num(valores[0]?.valor_venda)
  return preco > 0 ? preco : fallback
}

interface ProductRow {
  produto_id: number
  variacao_id: number | null
  tipo: 'produto' | 'servico'
  catalog_key: string
  nome: string
  codigo: string | null
  valor_venda: number
  grupo_id: number | null
  grupo_nome: string | null
  imagem: string | null
  estoque: number | null
}

function mapProduct(p: Record<string, unknown>): ProductRow[] {
  if (String(p.ativo ?? '1') === '0') return []
  const produtoId = num(p.id)
  if (!produtoId) return []

  const base = {
    produto_id: produtoId,
    tipo: 'produto' as const,
    codigo: strOrNull(p.codigo_interno) ?? strOrNull(p.codigo_barra),
    grupo_id: num(p.grupo_id) || null,
    grupo_nome: strOrNull(p.nome_grupo),
    imagem: fotoUrl(p.fotos),
  }
  const precoBase = num(p.valor_venda)

  const variacoes = Array.isArray(p.variacoes)
    ? (p.variacoes as Record<string, unknown>[]).map((w) => (w.variacao ?? w) as Record<string, unknown>)
    : []

  if (String(p.possui_variacao) === '1' && variacoes.length > 0) {
    return variacoes.map((v) => ({
      ...base,
      variacao_id: num(v.id) || null,
      catalog_key: `produto:${produtoId}:${num(v.id) || 0}`,
      nome: strOrNull(v.nome) ? `${String(p.nome ?? '')} — ${String(v.nome)}` : String(p.nome ?? ''),
      valor_venda: valorDe(v, precoBase),
      estoque: v.estoque != null ? num(v.estoque) : null,
    }))
  }

  return [
    {
      ...base,
      variacao_id: null,
      catalog_key: `produto:${produtoId}:0`,
      nome: String(p.nome ?? ''),
      valor_venda: precoBase,
      estoque: p.estoque != null ? num(p.estoque) : null,
    },
  ]
}

export async function fetchCatalog() {
  const [produtos, grupos, servicos] = await Promise.all([
    gcGetAll('/produtos'), gcGetAll('/grupos_produtos'), gcGetAll('/servicos'),
  ])
  let rowId = 0
  const products = produtos.flatMap((p) => mapProduct(p)).filter((p) => p.nome)
  const services: ProductRow[] = servicos
    .filter((s) => num(s.id) > 0 && num(s.valor_venda) > 0 && strOrNull(s.nome))
    .map((s) => ({
      produto_id: num(s.id),
      variacao_id: null,
      tipo: 'servico',
      catalog_key: `servico:${num(s.id)}`,
      nome: String(s.nome),
      codigo: strOrNull(s.codigo),
      valor_venda: num(s.valor_venda),
      grupo_id: null,
      grupo_nome: null,
      imagem: null,
      estoque: null,
    }))
  return {
    products: [...services, ...products].map((p) => ({ id: ++rowId, ...p })),
    grupos: grupos.map(
      (g): NamedRef => ({ id: num(g.id), nome: String(g.nome ?? g.descricao ?? '') }),
    ),
    source: 'live' as const,
    updatedAt: new Date().toISOString(),
  }
}

app.get('/api/status', async (_req, res) => {
  let gestaoClick = false
  try {
    await gcGet('/produtos', { pagina: '1' })
    gestaoClick = true
  } catch {
    gestaoClick = false
  }
  res.json({
    ok: true,
    gestaoClick,
    pending: await countPending(),
    time: new Date().toISOString(),
  })
})

app.get('/api/catalog', async (_req, res) => {
  try {
    const payload = await fetchCatalog()
    await setCache('catalog', payload)
    res.json(payload)
  } catch (e) {
    const cached = await getCache<{ products: unknown[] }>('catalog')
    if (cached) {
      res.json({ ...cached, source: 'cache' })
      return
    }
    res
      .status(502)
      .json({ error: `GestãoClick inalcançável e sem cache: ${(e as Error).message}` })
  }
})

app.post('/api/sync', async (_req, res) => {
  try {
    const payload = await fetchCatalog()
    await setCache('catalog', payload)
    res.json(payload)
  } catch (e) {
    res.status(502).json({ error: (e as Error).message })
  }
})

app.get('/api/config', async (_req, res) => {
  const config = await getConfig()
  let refs
  try {
    refs = await referenceData()
    await setCache('refs', refs)
  } catch {
    refs = (await getCache('refs')) ?? { situacoes: [], formas_pagamento: [], lojas: [] }
  }
  res.json({ config, refs })
})

app.post('/api/config', async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>
  const patch: Record<string, unknown> = {}
  for (const k of [
    'loja_id',
    'situacao_id',
    'consumidor_cliente_id',
    'termo_texto',
    'nome_canal_venda',
  ]) {
    if (k in body) patch[k] = body[k]
  }
  if ('catalog_item_ids' in body) {
    if (!Array.isArray(body.catalog_item_ids) ||
      !body.catalog_item_ids.every((id) => typeof id === 'string' && /^(produto:\d+:\d+|servico:\d+)$/.test(id))) {
      res.status(400).json({ error: 'Seleção do catálogo inválida' })
      return
    }
    patch.catalog_item_ids = [...new Set(body.catalog_item_ids)]
  }
  const config = await saveConfig(patch)
  res.json({ config })
})

function validateSale(body: unknown): SaleIn | null {
  const b = body as Partial<SaleIn>
  if (!b || typeof b.client_uuid !== 'string' || b.client_uuid.length < 8) return null
  if (!Array.isArray(b.itens) || b.itens.length === 0) return null
  for (const i of b.itens) {
    if (!i || num(i.produto_id) <= 0 || num(i.quantidade) <= 0 ||
      (i.tipo != null && i.tipo !== 'servico' && i.tipo !== 'produto')) return null
  }
  if (b.pagamentos != null && !Array.isArray(b.pagamentos)) return null
  return {
    client_uuid: b.client_uuid,
    createdAt: num(b.createdAt) || Date.now(),
    itens: b.itens.map((i) => ({
      produto_id: num(i.produto_id),
      variacao_id: i.variacao_id ? num(i.variacao_id) : null,
      tipo: i.tipo === 'servico' ? 'servico' : 'produto',
      quantidade: num(i.quantidade),
      valor_venda: num(i.valor_venda),
    })),
    pagamentos: (b.pagamentos ?? []).map((p) => ({
      forma_pagamento_id: num(p.forma_pagamento_id),
      valor: num(p.valor),
    })),
    desconto: num(b.desconto),
    total: num(b.total),
  }
}

app.post('/api/sales', async (req, res) => {
  const sale = validateSale(req.body)
  if (!sale) {
    res.status(400).json({ error: 'Payload de venda inválido' })
    return
  }

  const existing = await getSale(sale.client_uuid)
  if (existing) {
    res.json({
      status: existing.status === 'processing' ? 'queued' : existing.status,
      gc_venda_id: existing.gc_venda_id ?? null,
      queued: existing.status === 'pending',
      error: existing.error ?? null,
    })
    return
  }

  await putSale(sale.client_uuid, { ...sale, status: 'processing', receivedAt: Date.now() })

  try {
    const result = await submitSaleToGestaoClick(sale)
    await putSale(sale.client_uuid, {
      status: 'synced',
      gc_venda_id: result.venda_id,
      gc_codigo: result.codigo ?? null,
      warnings: result.warnings,
      error: null,
      syncedAt: Date.now(),
    })
    res.json({ status: 'synced', gc_venda_id: result.venda_id })
  } catch (e) {
    await putSale(sale.client_uuid, {
      status: 'pending',
      error: (e as Error).message,
      tries: 1,
    })
    res.json({ status: 'queued', queued: true, error: (e as Error).message })
  }
})

app.get('/api/sales/pending', async (_req, res) => {
  const sales = await listSalesByStatus(['pending', 'error'])
  res.json({ sales })
})

app.post('/api/sales/retry', async (_req, res) => {
  try {
    res.json(await retryPendingSales())
  } catch (e) {
    res.status(500).json({ error: (e as Error).message })
  }
})
