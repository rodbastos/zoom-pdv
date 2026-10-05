import { GcError, gcGetAll, gcPost } from './gestaoClick'
import { getConfig, listSalesByStatus, putSale, saveConfig } from './store'
import type { AppConfig, SaleIn } from './types'

function hoje(ts?: number): string {
  const d = ts ? new Date(ts) : new Date()
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d)
}

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

const unwrap = (x: Record<string, unknown>): Record<string, unknown> => {
  const keys = Object.keys(x)
  if (keys.length === 1) {
    const inner = x[keys[0]]
    if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
      return inner as Record<string, unknown>
    }
  }
  return x
}

async function findClientByName(nome: string): Promise<number | null> {
  const data = await gcGetAll('/clientes', { nome })
  const match = data.find(
    (c) => String(c.nome ?? '').toLowerCase().includes(nome.toLowerCase()) && String(c.ativo ?? '1') !== '0',
  )
  const id = num((match ?? data[0])?.id)
  return id > 0 ? id : null
}

async function ensureConsumidor(config: AppConfig): Promise<number | null> {
  if (config.consumidor_cliente_id) return config.consumidor_cliente_id

  const found = (await findClientByName('consumidor')) ?? (await findClientByName('geral'))
  if (found) {
    await saveConfig({ consumidor_cliente_id: found })
    return found
  }

  const created = await gcPost('/clientes', {
    tipo_pessoa: 'PF',
    nome: 'Consumidor PDV',
    apelido: 'Consumidor',
  })
  const id = num(created.id)
  if (id > 0) {
    await saveConfig({ consumidor_cliente_id: id })
    return id
  }
  return null
}

async function ensureSituacao(config: AppConfig): Promise<number | null> {
  if (config.situacao_id) return config.situacao_id
  const situacoes = await gcGetAll('/situacoes_vendas')
  const nomeOk = (s: Record<string, unknown>) =>
    /concret|finaliz|efetiv|conclu/i.test(String(s.nome ?? ''))
  const padrao = (s: Record<string, unknown>) => String(s.padrao) === '1'
  const preferida =
    situacoes.find((s) => nomeOk(s) && padrao(s)) ??
    situacoes.find(nomeOk) ??
    situacoes.find(padrao)
  const id = num(preferida?.id)
  if (id > 0) {
    await saveConfig({ situacao_id: id })
    return id
  }
  return null
}

export async function submitSaleToGestaoClick(
  sale: SaleIn,
  configOverride?: AppConfig,
): Promise<{ venda_id: number; codigo?: string; warnings: string[] }> {
  const config = configOverride ?? (await getConfig())
  const warnings: string[] = []

  let clienteId: number | null = null
  try {
    clienteId = await ensureConsumidor(config)
  } catch (e) {
    warnings.push(`cliente consumidor não resolvido: ${(e as Error).message}`)
  }

  let situacaoId: number | null = null
  try {
    situacaoId = await ensureSituacao(config)
  } catch (e) {
    warnings.push(`situação não resolvida: ${(e as Error).message}`)
  }

  const produtos = sale.itens.filter((i) => i.tipo !== 'servico')
  const servicos = sale.itens.filter((i) => i.tipo === 'servico')
  const base: Record<string, unknown> = {
    tipo: servicos.length ? 'servico' : 'produto',
    data: hoje(sale.createdAt),
    nome_canal_venda: config.nome_canal_venda ?? 'PDV Zoom',
    condicao_pagamento: 'a_vista',
    numero_parcelas: 1,
    desconto_valor: sale.desconto ?? 0,
    produtos: produtos.map((i) => ({
      produto: {
        produto_id: i.produto_id,
        ...(i.variacao_id ? { variacao_id: i.variacao_id } : {}),
        quantidade: i.quantidade,
        valor_venda: i.valor_venda,
      },
    })),
    servicos: servicos.map((i) => ({
      servico: {
        servico_id: i.produto_id,
        quantidade: i.quantidade,
        valor_venda: i.valor_venda,
      },
    })),
  }
  if (clienteId) base.cliente_id = clienteId
  if (situacaoId) base.situacao_id = situacaoId
  if (config.loja_id) {
    base.loja_id = config.loja_id
  } else {
    const lojas = await gcGetAll('/lojas')
    const horto = lojas.find((loja) => /zoom aventura horto/i.test(String(loja.nome ?? '')))
    if (!horto || !num(horto.id)) throw new GcError('Loja do Horto não encontrada. Configure a loja em Configurações.')
    base.loja_id = num(horto.id)
  }

  const pagamentos = (sale.pagamentos ?? [])
    .filter((p) => num(p.forma_pagamento_id) > 0 && num(p.valor) > 0)
    .map((p) => ({
      pagamento: {
        forma_pagamento_id: num(p.forma_pagamento_id),
        valor: num(p.valor),
        data_vencimento: base.data,
      },
    }))

  let venda: Record<string, unknown>
  try {
    venda = await gcPost('/vendas', { ...base, pagamentos })
  } catch (e1) {
    try {
      venda = await gcPost('/vendas', base)
      warnings.push('venda criada sem pagamentos embutidos')
    } catch {
      throw e1
    }
  }

  const vendaId = num(venda.id)
  if (!vendaId) throw new GcError('GestãoClick não retornou o id da venda', 0, venda)

  return { venda_id: vendaId, codigo: venda.codigo as string | undefined, warnings }
}

export async function retryPendingSales(): Promise<{ retried: number; synced: number }> {
  const pendings = await listSalesByStatus(['pending'])
  let synced = 0
  for (const sale of pendings) {
    try {
      const res = await submitSaleToGestaoClick(sale, sale.config_snapshot)
      await putSale(sale.client_uuid, {
        status: 'synced',
        gc_venda_id: res.venda_id,
        gc_codigo: res.codigo ?? null,
        warnings: res.warnings,
        error: null,
        syncedAt: Date.now(),
      })
      synced++
    } catch (e) {
      await putSale(sale.client_uuid, {
        error: (e as Error).message,
        tries: (sale.tries ?? 0) + 1,
      })
    }
  }
  return { retried: pendings.length, synced }
}

export async function referenceData() {
  const [situacoes, formas, lojas] = await Promise.all([
    gcGetAll('/situacoes_vendas'),
    gcGetAll('/formas_pagamentos'),
    gcGetAll('/lojas'),
  ])
  const pick = (arr: Record<string, unknown>[]) =>
    arr.map((raw) => {
      const x = unwrap(raw)
      return { id: num(x.id), nome: String(x.nome ?? x.descricao ?? x.id) }
    })
  const formasPdv = formas.map(unwrap)
  const situacoesDedup = [...situacoes]
    .sort((a, b) => num(b.padrao) - num(a.padrao) || num(a.id) - num(b.id))
    .filter((s, i, arr) => arr.findIndex((x) => String(x.nome) === String(s.nome)) === i)
  return {
    situacoes: pick(situacoesDedup),
    formas_pagamento: formasPdv
      .sort(
        (a, b) =>
          num(b.disponivel_pdv) - num(a.disponivel_pdv) ||
          String(a.nome ?? '').localeCompare(String(b.nome ?? '')),
      )
      .map((x) => ({ id: num(x.id), nome: String(x.nome ?? x.id) })),
    lojas: pick(lojas),
  }
}
