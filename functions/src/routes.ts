import cors from 'cors'
import express, { type Request } from 'express'
import { FieldValue } from 'firebase-admin/firestore'
import { invalidateUser, requireAdmin, requireAuth, userOf } from './auth'
import { gcGet, gcGetAll } from './gestaoClick'
import {
  cancelSaleInGestaoClick,
  referenceData,
  retryPendingSales,
  submitSaleToGestaoClick,
} from './sales'
import {
  countPending,
  createProfile,
  deleteProfile,
  getCache,
  getConfig,
  getProfile,
  getSale,
  getUser,
  listProfiles,
  listSales,
  listSalesByStatus,
  listUsers,
  putProfile,
  putSale,
  putUser,
  saveConfig,
  setCache,
} from './store'
import type { AppConfig, ConfigProfile, NamedRef, ReferenceData, SaleIn, SaleRecord, UserSettings } from './types'

export const app = express()
app.use(cors({ origin: true }))
app.use(express.json({ limit: '1mb' }))
app.use(requireAuth)

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

const strOrNull = (v: unknown): string | null => {
  const s = typeof v === 'string' ? v.trim() : ''
  return s || null
}

const CONFIG_KEYS = [
  'loja_id',
  'situacao_id',
  'consumidor_cliente_id',
  'termo_texto',
  'nome_canal_venda',
  'catalog_item_ids',
  'formas_pagamento_ids',
] as const

function configPatchFrom(body: unknown): { patch: Partial<AppConfig> } | { error: string } {
  const b = (body ?? {}) as Record<string, unknown>
  const patch: Record<string, unknown> = {}
  for (const k of CONFIG_KEYS) {
    if (k === 'catalog_item_ids' || k === 'formas_pagamento_ids') continue
    if (k in b) patch[k] = b[k]
  }
  if ('catalog_item_ids' in b) {
    if (
      !Array.isArray(b.catalog_item_ids) ||
      !b.catalog_item_ids.every(
        (id) => typeof id === 'string' && /^(produto:\d+:\d+|servico:\d+)$/.test(id),
      )
    ) {
      return { error: 'Seleção do catálogo inválida' }
    }
    patch.catalog_item_ids = [...new Set(b.catalog_item_ids as string[])]
  }
  if ('formas_pagamento_ids' in b) {
    const v = b.formas_pagamento_ids
    if (v !== null && (!Array.isArray(v) || !v.every((id) => Number.isFinite(Number(id))))) {
      return { error: 'Formas de pagamento inválidas' }
    }
    patch.formas_pagamento_ids = v === null ? null : [...new Set((v as unknown[]).map(Number))]
  }
  return { patch: patch as Partial<AppConfig> }
}

interface ResolvedConfig {
  base: AppConfig
  config: AppConfig
  perfil: { id: string; nome: string } | null
}

function mergeProfile(base: AppConfig, perfil: ConfigProfile): AppConfig {
  const config = { ...base } as Record<string, unknown>
  const src = perfil as unknown as Record<string, unknown>
  for (const key of CONFIG_KEYS) {
    if (src[key] != null) config[key] = src[key]
  }
  return { ...config } as AppConfig
}

async function resolveConfigFor(req: Request): Promise<ResolvedConfig> {
  const base = await getConfig()
  const user = userOf(req)
  const pid = user.settings?.perfil_id
  const allowed = user.perfil_ids ?? []
  const allowedIds = user.role === 'admin' || allowed.length === 0 ? null : new Set(allowed)
  const perfilId =
    pid && (!allowedIds || allowedIds.has(String(pid)))
      ? String(pid)
      : allowedIds?.size
        ? allowed[0]
        : null
  const perfilDoc = perfilId ? await getProfile(perfilId) : null
  if (!perfilDoc && allowedIds?.size) {
    const fallbackId = allowed[0]
    const fallback = fallbackId ? await getProfile(fallbackId) : null
    if (fallback) {
      return { base, config: mergeProfile(base, fallback), perfil: { id: fallback.id, nome: fallback.nome } }
    }
  }
  if (!perfilDoc) {
    return user.role === 'admin'
      ? { base, config: base, perfil: null }
      : { base, config: {}, perfil: null }
  }
  const config = { ...base } as Record<string, unknown>
  const src = perfilDoc as unknown as Record<string, unknown>
  for (const k of CONFIG_KEYS) {
    // num perfil, campo nulo/ausente herda o valor do Padrão
    if (src[k] != null) config[k] = src[k]
  }
  return { base, config: { ...config }, perfil: { id: perfilDoc.id, nome: perfilDoc.nome } }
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

app.get('/api/me', (req, res) => {
  res.json({ user: userOf(req) })
})

app.put('/api/me/settings', async (req, res) => {
  const me = userOf(req)
  const body = (req.body ?? {}) as Partial<UserSettings>
  const settings: UserSettings = { ...(me.settings ?? {}) }
  if ('theme' in body) {
    if (body.theme === 'light' || body.theme === 'dark') settings.theme = body.theme
    else delete settings.theme
  }
  if ('perfil_id' in body) {
    const pid = body.perfil_id
    const allowedIds = me.perfil_ids ?? []
    if (pid === '' || pid === null) {
      if (me.role !== 'admin' && allowedIds.length > 0) {
        res.status(400).json({ error: 'Selecione uma loja atribuída ao seu usuário' })
        return
      }
      delete settings.perfil_id
    } else {
      if (!(await getProfile(String(pid)))) {
        res.status(400).json({ error: 'Perfil de configuração não encontrado' })
        return
      }
      if (me.role !== 'admin' && !allowedIds.includes(String(pid))) {
        res.status(403).json({ error: 'Você não tem acesso a essa loja/perfil' })
        return
      }
      settings.perfil_id = String(pid)
    }
  }
  await putUser(me.uid, { settings })
  invalidateUser(me.uid)
  res.json({ settings })
})

app.get('/api/users', requireAdmin, async (_req, res) => {
  res.json({ users: await listUsers() })
})

app.get('/api/profiles', async (req, res) => {
  const all = await listProfiles()
  const me = userOf(req)
  if (me.role === 'admin') {
    res.json({ profiles: all })
    return
  }
  res.json({ profiles: me.perfil_ids?.length ? all.filter((p) => me.perfil_ids!.includes(p.id)) : [] })
})

app.post('/api/profiles', requireAdmin, async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>
  const nome = strOrNull(body.nome)
  if (!nome) {
    res.status(400).json({ error: 'Nome do perfil obrigatório' })
    return
  }
  const parsed = configPatchFrom(body)
  if ('error' in parsed) {
    res.status(400).json({ error: parsed.error })
    return
  }
  // campos nulos não viram override — o perfil herda do Padrão
  const fields = Object.fromEntries(
    Object.entries(parsed.patch).filter(([, v]) => v != null),
  ) as Partial<AppConfig>
  const id = await createProfile({ nome, ...fields })
  res.json({ id, nome })
})

app.put('/api/profiles/:id', requireAdmin, async (req, res) => {
  const id = String(req.params.id)
  if (!(await getProfile(id))) {
    res.status(404).json({ error: 'Perfil não encontrado' })
    return
  }
  const body = (req.body ?? {}) as Record<string, unknown>
  const parsed = configPatchFrom(body)
  if ('error' in parsed) {
    res.status(400).json({ error: parsed.error })
    return
  }
  // null em PUT remove o override (volta a herdar do Padrão)
  const patch: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(parsed.patch)) {
    patch[k] = v === null ? FieldValue.delete() : v
  }
  if ('nome' in body) {
    const nome = strOrNull(body.nome)
    if (!nome) {
      res.status(400).json({ error: 'Nome do perfil obrigatório' })
      return
    }
    patch.nome = nome
  }
  await putProfile(id, patch as Partial<ConfigProfile>)
  res.json({ profile: await getProfile(id) })
})

app.delete('/api/profiles/:id', requireAdmin, async (req, res) => {
  await deleteProfile(String(req.params.id))
  res.json({ ok: true })
})

app.patch('/api/users/:uid', requireAdmin, async (req, res) => {
  const uid = String(req.params.uid)
  if (uid === userOf(req).uid) {
    res.status(400).json({ error: 'Use outra conta admin para alterar seu próprio acesso' })
    return
  }
  const target = await getUser(uid)
  if (!target) {
    res.status(404).json({ error: 'Usuário não encontrado' })
    return
  }
  const body = (req.body ?? {}) as Record<string, unknown>
  const patch: Record<string, unknown> = {}
  if ('active' in body) patch.active = Boolean(body.active)
  if ('role' in body) {
    if (body.role !== 'admin' && body.role !== 'user') {
      res.status(400).json({ error: 'Papel inválido' })
      return
    }
    patch.role = body.role
  }
  if ('perfil_ids' in body) {
    const v = body.perfil_ids
    if (!Array.isArray(v) || !v.every((id) => typeof id === 'string')) {
      res.status(400).json({ error: 'Lista de lojas/perfis inválida' })
      return
    }
    const ids = [...new Set(v as string[])]
    for (const id of ids) {
      if (!(await getProfile(id))) {
        res.status(400).json({ error: `Perfil não encontrado: ${id}` })
        return
      }
    }
    patch.perfil_ids = ids
  }
  const nextRole = patch.role ?? target.role
  const nextActive = patch.active ?? target.active
  const nextAllowed: string[] | undefined =
    nextRole === 'user' && nextActive
      ? ((patch.perfil_ids as string[] | undefined) ?? target.perfil_ids)
      : undefined
  if (nextRole === 'user' && nextActive && !(nextAllowed?.length)) {
    res.status(400).json({ error: 'Selecione ao menos uma loja em Lojas antes de aprovar o acesso' })
    return
  }
  await putUser(uid, patch)
  invalidateUser(uid)
  res.json({ user: { ...target, ...patch } })
})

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

app.get('/api/config', async (req, res) => {
  const me = userOf(req)
  const { base, perfil } = await resolveConfigFor(req)
  if (!perfil) {
    res.status(409).json({ error: 'Selecione uma loja atribuída ao seu usuário' })
    return
  }
  const profile = await getProfile(perfil.id)
  if (!profile) {
    res.status(404).json({ error: 'Loja do perfil não encontrada' })
    return
  }
  const merged: Record<string, unknown> = { ...base }
  const source = profile as unknown as Record<string, unknown>
  for (const key of CONFIG_KEYS) if (source[key] != null) merged[key] = source[key]
  const effectiveConfig = merged as AppConfig
  let refs: ReferenceData
  try {
    refs = await referenceData()
    await setCache('refs', refs)
  } catch {
    refs = (await getCache('refs')) ?? { situacoes: [], formas_pagamento: [], lojas: [] }
  }
  const allowed = me.role === 'admin' ? undefined : me.perfil_ids
  const allowedProfiles = allowed?.length
    ? (await listProfiles()).filter((p) => allowed.includes(p.id))
    : []
  const allowedLojas = new Set<number>()
  for (const allowedProfile of allowedProfiles) {
    const mergedProfile: Record<string, unknown> = { ...base }
    const source = allowedProfile as unknown as Record<string, unknown>
    for (const key of CONFIG_KEYS) if (source[key] != null) mergedProfile[key] = source[key]
    const lojaId = (mergedProfile as AppConfig).loja_id
    if (lojaId != null) allowedLojas.add(lojaId)
  }
  const forms = effectiveConfig.formas_pagamento_ids
  if (forms && forms.length > 0) {
    refs.formas_pagamento = refs.formas_pagamento.filter((f) => forms.includes(f.id))
  } else if (me.role !== 'admin') {
    refs.formas_pagamento = []
  }
  const lojas = refs.lojas.filter((loja) => me.role === 'admin' || allowedLojas.has(loja.id))
  res.json({
    config: effectiveConfig,
    refs: { ...refs, lojas },
    perfil,
    profile_id: perfil.id,
    ...(me.role === 'admin' ? { base } : {}),
  })
})

app.post('/api/config', requireAdmin, async (req, res) => {
  const parsed = configPatchFrom(req.body)
  if ('error' in parsed) {
    res.status(400).json({ error: parsed.error })
    return
  }
  const config = await saveConfig(parsed.patch)
  res.json({ config })
})

function validateSalePayload(body: unknown): Omit<SaleIn, 'client_uuid' | 'createdAt'> | null {
  const b = body as Partial<SaleIn>
  if (!b || !Array.isArray(b.itens) || b.itens.length === 0) return null
  for (const i of b.itens) {
    if (!i || num(i.produto_id) <= 0 || num(i.quantidade) <= 0 ||
      (i.tipo != null && i.tipo !== 'servico' && i.tipo !== 'produto')) return null
  }
  if (b.pagamentos != null && !Array.isArray(b.pagamentos)) return null
  return {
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

function validateSale(body: unknown): SaleIn | null {
  const b = body as Partial<SaleIn>
  if (!b || typeof b.client_uuid !== 'string' || b.client_uuid.length < 8) return null
  const payload = validateSalePayload(body)
  if (!payload) return null
  return {
    client_uuid: b.client_uuid,
    createdAt: num(b.createdAt) || Date.now(),
    ...payload,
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

  const u = userOf(req)
  const created_by = { uid: u.uid, email: u.email, nome: u.nome }
  const { config: effectiveConfig, perfil } = await resolveConfigFor(req)
  if (!perfil) {
    res.status(409).json({ error: 'Selecione uma loja atribuída ao seu usuário' })
    return
  }
  const record = {
    ...sale,
    gc_perfil_config: effectiveConfig,
    gc_perfil_id: perfil.id,
    perfil_nome: perfil.nome,
  }
  await putSale(sale.client_uuid, {
    ...record,
    status: 'processing',
    receivedAt: Date.now(),
    created_by,
    config_snapshot: effectiveConfig,
    gc_perfil_id: perfil.id,
    perfil_nome: perfil.nome,
  })

  try {
    const result = await submitSaleToGestaoClick(record, effectiveConfig)
    await putSale(sale.client_uuid, {
      status: 'synced',
      gc_venda_id: result.venda_id,
      gc_codigo: result.codigo ?? null,
      gc_perfil_id: perfil.id,
      perfil_nome: perfil.nome,
      warnings: result.warnings,
      error: null,
      syncedAt: Date.now(),
    })
    res.json({ status: 'synced', gc_venda_id: result.venda_id })
  } catch (e) {
    await putSale(sale.client_uuid, {
      status: 'pending',
      gc_perfil_id: perfil.id,
      perfil_nome: perfil.nome,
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

app.get('/api/sales', requireAdmin, async (req, res) => {
  const limit = Math.min(Math.max(num(req.query.limit) || 200, 1), 500)
  res.json({ sales: await listSales(limit) })
})

app.get('/api/sales/:uuid', async (req, res) => {
  const sale = await getSale(String(req.params.uuid))
  if (!sale) {
    res.status(404).json({ error: 'Venda não encontrada' })
    return
  }
  res.json({ sale })
})

app.put('/api/sales/:uuid', requireAdmin, async (req, res) => {
  const uuid = String(req.params.uuid)
  const sale = await getSale(uuid)
  if (!sale) {
    res.status(404).json({ error: 'Venda não encontrada' })
    return
  }
  if (sale.status === 'canceled') {
    res.status(409).json({ error: 'Venda estornada não pode ser editada' })
    return
  }
  const payload = validateSalePayload(req.body)
  if (!payload) {
    res.status(400).json({ error: 'Payload de venda inválido' })
    return
  }

  const u = userOf(req)
  const updated = { ...sale, ...payload }
  const patch: Record<string, unknown> = {
    ...payload,
    editedAt: Date.now(),
    edited_by: { uid: u.uid, email: u.email, nome: u.nome },
    error: null,
  }

  if (sale.gc_venda_id) {
    // já está no GestãoClick: PUT /vendas/{id} substitui itens e pagamentos
    try {
      const result = await submitSaleToGestaoClick(updated, sale.config_snapshot)
      Object.assign(patch, {
        status: 'synced',
        warnings: result.warnings,
        syncedAt: Date.now(),
      })
    } catch (e) {
      Object.assign(patch, { status: 'pending', error: (e as Error).message })
    }
  } else if (sale.status !== 'pending') {
    patch.status = 'pending'
  }

  await putSale(uuid, patch as Partial<SaleRecord>)
  res.json({ sale: await getSale(uuid) })
})

app.post('/api/sales/:uuid/estorno', requireAdmin, async (req, res) => {
  const uuid = String(req.params.uuid)
  const sale = await getSale(uuid)
  if (!sale) {
    res.status(404).json({ error: 'Venda não encontrada' })
    return
  }
  if (sale.status === 'canceled') {
    res.json({ sale })
    return
  }
  const u = userOf(req)
  const canceled_by = { uid: u.uid, email: u.email, nome: u.nome }
  if (!sale.gc_venda_id) {
    await putSale(uuid, {
      status: 'canceled',
      cancel_requested: false,
      canceledAt: Date.now(),
      canceled_by,
      error: null,
    })
    res.json({ sale: await getSale(uuid) })
    return
  }
  try {
    await cancelSaleInGestaoClick(num(sale.gc_venda_id))
    await putSale(uuid, {
      status: 'canceled',
      cancel_requested: false,
      canceledAt: Date.now(),
      canceled_by,
      error: null,
    })
    res.json({ sale: await getSale(uuid) })
  } catch (e) {
    // GestãoClick inalcançável: agenda o estorno para a próxima rodada de retry
    await putSale(uuid, {
      status: 'pending',
      cancel_requested: true,
      canceled_by,
      error: (e as Error).message,
    })
    res.json({ sale: await getSale(uuid), cancel_pending: true })
  }
})
