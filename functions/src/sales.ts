import { GcError, gcDelete, gcGetAll, gcPost, gcPut } from './gestaoClick'
import { getConfig, getProfile, listSalesByStatus, putSale } from './store'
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
  if (found) return found

  const created = await gcPost('/clientes', {
    tipo_pessoa: 'PF',
    nome: 'Consumidor PDV',
    apelido: 'Consumidor',
  })
  const id = num(created.id)
  if (id > 0) return id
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
  if (id > 0) return id
  return null
}

async function buildVendaPayload(
  sale: SaleIn,
  config: AppConfig,
  warnings: string[],
): Promise<Record<string, unknown>> {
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
  return { ...base, pagamentos }
}

export async function submitSaleToGestaoClick(
  sale: SaleIn & { gc_venda_id?: number | null; gc_codigo?: string | null; gc_perfil_id?: string | null; perfil_nome?: string; gc_perfil_config?: AppConfig },
  configOverride?: AppConfig,
): Promise<{ venda_id: number; codigo?: string; warnings: string[] }> {
  const warnings: string[] = []
  const config: AppConfig = { ...(configOverride ?? await getConfig()) }
  const formas = config.formas_pagamento_ids
  if (formas?.length && sale.pagamentos.some((p) => !formas.includes(num(p.forma_pagamento_id)) || num(p.valor) <= 0)) {
    throw new GcError('Forma de pagamento não autorizada para esta loja')
  }
  const perfil = sale.gc_perfil_id ? await getProfile(sale.gc_perfil_id) : null
  const perfilSnapshot = sale.gc_perfil_config
  if (sale.gc_perfil_id && (!perfil || perfil.nome !== sale.perfil_nome ||
    perfil.loja_id !== perfilSnapshot?.loja_id || perfil.situacao_id !== perfilSnapshot?.situacao_id)) {
    throw new GcError('A loja do pedido mudou ou não foi encontrada; cancele e registre novamente')
  }
  if (perfil?.catalog_item_ids?.length && sale.itens.some((item) =>
    !perfil.catalog_item_ids!.includes(`${item.tipo === 'servico' ? 'servico' : 'produto'}:${item.produto_id}:${item.tipo === 'servico' ? '' : (item.variacao_id ?? 0)}`),
  )) throw new GcError('Item fora da seleção da loja; cancele este pedido e registre novamente')
  const payload = await buildVendaPayload(sale, config, warnings)
  if (sale.gc_venda_id && num(payload.loja_id) !== num(perfilSnapshot?.loja_id)) {
    throw new GcError('A loja da venda não pode ser alterada; cancele este pedido e registre novamente')
  }
  const { pagamentos: _p, ...semPagamentos } = payload

  // edição: a venda já existe no GestãoClick — PUT substitui os itens/pagamentos
  if (sale.gc_venda_id) {
    const putBody = { ...payload, ...(sale.gc_codigo ? { codigo: sale.gc_codigo } : {}) }
    try {
      await gcPut(`/vendas/${sale.gc_venda_id}`, putBody)
    } catch (e1) {
      try {
        await gcPut(`/vendas/${sale.gc_venda_id}`, { ...semPagamentos, ...(sale.gc_codigo ? { codigo: sale.gc_codigo } : {}) })
        warnings.push('venda atualizada sem pagamentos embutidos')
      } catch {
        throw e1
      }
    }
    return { venda_id: num(sale.gc_venda_id), codigo: sale.gc_codigo ?? undefined, warnings }
  }

  let venda: Record<string, unknown>
  try {
    venda = await gcPost('/vendas', payload)
  } catch (e1) {
    try {
      venda = await gcPost('/vendas', semPagamentos)
      warnings.push('venda criada sem pagamentos embutidos')
    } catch {
      throw e1
    }
  }

  const vendaId = num(venda.id)
  if (!vendaId) throw new GcError('GestãoClick não retornou o id da venda', 0, venda)

  return { venda_id: vendaId, codigo: venda.codigo as string | undefined, warnings }
}

export async function cancelSaleInGestaoClick(gcVendaId: number): Promise<void> {
  try {
    await gcDelete(`/vendas/${gcVendaId}`)
    return
  } catch {
    /* fallback: marca a situação “Cancelada” */
  }
  const situacoes = await gcGetAll('/situacoes_vendas')
  const cancelada = situacoes.find((s) => /cancel/i.test(String(s.nome ?? '')))
  const canceladaId = num(cancelada?.id)
  if (!canceladaId) throw new GcError('Não foi possível excluir a venda e não há situação “Cancelada” no GestãoClick')
  await gcPut(`/vendas/${gcVendaId}`, { situacao_id: canceladaId })
}

export async function retryPendingSales(): Promise<{ retried: number; synced: number }> {
  const pendings = await listSalesByStatus(['pending'])
  let synced = 0
  for (const sale of pendings) {
    if (sale.cancel_requested) {
      try {
        if (sale.gc_venda_id) await cancelSaleInGestaoClick(num(sale.gc_venda_id))
        await putSale(sale.client_uuid, {
          status: 'canceled',
          cancel_requested: false,
          canceledAt: Date.now(),
          error: null,
        })
        synced++
      } catch (e) {
        await putSale(sale.client_uuid, {
          error: (e as Error).message,
          tries: (sale.tries ?? 0) + 1,
        })
      }
      continue
    }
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
