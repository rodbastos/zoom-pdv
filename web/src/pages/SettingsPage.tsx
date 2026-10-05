import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CheckCircle2, RefreshCw, Wifi, WifiOff, XCircle } from 'lucide-react'
import { apiFetch } from '../api'
import { db } from '../db'
import { useOnline } from '../hooks'
import { getStatus, refreshCatalog, refreshConfig } from '../sync'
import type { AppConfig, Product, Refs, StatusResponse } from '../types'

export default function SettingsPage() {
  const online = useOnline()
  const [pdvKey, setPdvKey] = useState(() => localStorage.getItem('pdv_api_key') ?? '')
  const [status, setStatus] = useState<StatusResponse | null>(null)
  const [statusErr, setStatusErr] = useState<string | null>(null)
  const [syncMsg, setSyncMsg] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [cfg, setCfg] = useState<AppConfig>({})
  const [refs, setRefs] = useState<Refs | null>(null)
  const [savingCfg, setSavingCfg] = useState(false)
  const [cfgMsg, setCfgMsg] = useState<string | null>(null)
  const [catalogSearch, setCatalogSearch] = useState('')
  const [catalogType, setCatalogType] = useState<'servico' | 'produto'>('servico')
  const [selection, setSelection] = useState<string[] | null>(null)
  const [catalogSaving, setCatalogSaving] = useState(false)
  const [catalogMsg, setCatalogMsg] = useState<string | null>(null)

  const catalogMeta = useLiveQuery(() => db.meta.get('catalog'), [])?.value as
    | { updatedAt?: string; source?: string }
    | undefined
  const products = useLiveQuery(() => db.products.toArray(), []) ?? []
  const defaultSelection = products.filter((p) => p.tipo === 'servico' && p.valor_venda > 0)
    .map((p) => p.catalog_key).filter((key): key is string => Boolean(key))
  const selected = selection ?? cfg.catalog_item_ids ?? defaultSelection
  const visible = products.filter((p) => (p.tipo ?? 'produto') === catalogType &&
    `${p.nome} ${p.codigo ?? ''}`.toLocaleLowerCase('pt-BR').includes(catalogSearch.trim().toLocaleLowerCase('pt-BR')))
  const productCount = products.filter((p) => selected.includes(p.catalog_key ?? '')).length

  const toggleItem = (product: Product) => {
    if (!product.catalog_key) return
    setSelection(selected.includes(product.catalog_key)
      ? selected.filter((id) => id !== product.catalog_key)
      : [...selected, product.catalog_key])
  }

  const saveCatalog = async () => {
    setCatalogSaving(true)
    setCatalogMsg(null)
    try {
      const res = await apiFetch<{ config: AppConfig }>('/api/config', {
        method: 'POST',
        body: JSON.stringify({ catalog_item_ids: selected }),
      })
      setCfg(res.config)
      setSelection(null)
      await db.meta.put({ key: 'config', value: res.config })
      setCatalogMsg('Seleção salva para todos os dispositivos. Sincronize os demais dispositivos para atualizar.')
    } catch (e) {
      setCatalogMsg(`Falha: ${e instanceof Error ? e.message : 'erro desconhecido'}`)
    } finally {
      setCatalogSaving(false)
    }
  }

  useEffect(() => {
    refreshConfig()
      .then((d) => {
        setCfg(d.config ?? {})
        setSelection(null)
        setRefs(d.refs)
      })
      .catch(async () => {
        const cachedCfg = await db.meta.get('config')
        const cachedRefs = await db.meta.get('refs')
        setCfg((cachedCfg?.value as AppConfig) ?? {})
        setSelection(null)
        setRefs((cachedRefs?.value as Refs) ?? null)
      })
  }, [])

  const saveKey = (v: string) => {
    setPdvKey(v)
    localStorage.setItem('pdv_api_key', v)
  }

  const testConnection = async () => {
    setStatus(null)
    setStatusErr(null)
    try {
      setStatus(await getStatus())
    } catch (e) {
      setStatusErr(e instanceof Error ? e.message : 'Falha na conexão')
    }
  }

  const syncNow = async () => {
    setSyncing(true)
    setSyncMsg(null)
    try {
      const cat = await refreshCatalog()
      const cfgRes = await refreshConfig()
      setCfg(cfgRes.config ?? {})
      setRefs(cfgRes.refs)
      setSyncMsg(`${cat.products.length} itens sincronizados (${cat.source === 'live' ? 'GestãoClick' : 'cache do servidor'}).`)
    } catch (e) {
      setSyncMsg(`Falha: ${e instanceof Error ? e.message : 'erro desconhecido'}`)
    } finally {
      setSyncing(false)
    }
  }

  const saveConfig = async () => {
    setSavingCfg(true)
    setCfgMsg(null)
    try {
      const res = await apiFetch<{ config: AppConfig }>('/api/config', {
        method: 'POST',
        body: JSON.stringify({
          loja_id: cfg.loja_id,
          situacao_id: cfg.situacao_id,
          consumidor_cliente_id: cfg.consumidor_cliente_id,
          termo_texto: cfg.termo_texto,
          nome_canal_venda: cfg.nome_canal_venda,
        }),
      })
      setCfg(res.config)
      await db.meta.put({ key: 'config', value: res.config })
      setCfgMsg('Configurações salvas.')
    } catch (e) {
      setCfgMsg(`Falha: ${e instanceof Error ? e.message : 'erro desconhecido'}`)
    } finally {
      setSavingCfg(false)
    }
  }

  const numOrNull = (v: string) => (v === '' ? null : Number(v))

  return (
    <div className="h-full overflow-y-auto p-4">
      <div className="mx-auto max-w-2xl space-y-4">
        <h1 className="text-lg font-bold">Configurações</h1>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <h2 className="mb-3 font-semibold">Acesso ao servidor</h2>
          <label className="mb-1 block text-xs text-slate-400">
            Chave do PDV (PDV_API_KEY configurada na Function)
          </label>
          <div className="flex gap-2">
            <input
              type="password"
              value={pdvKey}
              onChange={(e) => saveKey(e.target.value)}
              placeholder="Deixe vazio se o servidor não exigir chave"
              className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm outline-none focus:border-brand-500"
            />
            <button
              onClick={testConnection}
              disabled={!online}
              className="flex items-center gap-2 rounded-xl bg-slate-800 px-4 py-2.5 text-sm font-semibold hover:bg-slate-700 disabled:opacity-50"
            >
              <Wifi size={15} /> Testar
            </button>
          </div>
          {status && (
            <div className="mt-3 flex items-center gap-2 text-sm">
              {status.gestaoClick ? (
                <CheckCircle2 size={16} className="text-brand-400" />
              ) : (
                <WifiOff size={16} className="text-amber-400" />
              )}
              <span>
                Servidor OK · GestãoClick {status.gestaoClick ? 'acessível' : 'inalcançável'} ·{' '}
                {status.pending} venda(s) pendente(s) no servidor
              </span>
            </div>
          )}
          {statusErr && (
            <div className="mt-3 flex items-center gap-2 text-sm text-red-400">
              <XCircle size={16} /> {statusErr}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <h2 className="mb-3 font-semibold">Catálogo</h2>
          <div className="flex items-center justify-between gap-3">
            <div className="text-sm text-slate-400">
              {productCount} item(ns) do Horto selecionado(s) neste dispositivo
              {catalogMeta?.updatedAt && (
                <>
                  <br />
                  Última sync: {new Date(catalogMeta.updatedAt).toLocaleString('pt-BR')}
                  {catalogMeta.source === 'cache' && ' (cache do servidor)'}
                </>
              )}
            </div>
            <button
              onClick={syncNow}
              disabled={syncing || !online}
              className="flex items-center gap-2 rounded-xl bg-brand-500 px-4 py-2.5 text-sm font-bold text-brand-ink hover:bg-brand-hover disabled:opacity-50"
            >
              <RefreshCw size={15} className={syncing ? 'animate-spin' : ''} />
              Sincronizar
            </button>
          </div>
          {syncMsg && <div className="mt-3 text-sm text-slate-300">{syncMsg}</div>}
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <h2 className="font-semibold">Itens à venda no Horto</h2>
          <p className="mt-1 text-xs text-slate-400">
            Serviços com preço são sugeridos inicialmente. Escolha os itens que devem aparecer no PDV; a seleção fica salva para todos os dispositivos.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {(['servico', 'produto'] as const).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setCatalogType(type)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold ${catalogType === type ? 'bg-brand-500 text-brand-ink' : 'bg-slate-800 text-slate-300'}`}
              >
                {type === 'servico' ? 'Serviços' : 'Produtos físicos'}
              </button>
            ))}
          </div>
          <input
            value={catalogSearch}
            onChange={(e) => setCatalogSearch(e.target.value)}
            placeholder="Filtrar por nome ou código…"
            className="mt-3 w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm outline-none focus:border-brand-500"
          />
          <div className="mt-2 flex items-center justify-between text-xs text-slate-400">
            <span>{visible.length} item(ns) encontrado(s)</span>
            <div className="flex gap-3">
              <button type="button" onClick={() => setSelection([...new Set([...selected, ...visible.map((p) => p.catalog_key).filter((key): key is string => Boolean(key))])])} className="text-brand-400 hover:underline">Selecionar visíveis</button>
              <button type="button" onClick={() => setSelection(selected.filter((id) => !visible.some((p) => p.catalog_key === id)))} className="text-brand-400 hover:underline">Desmarcar visíveis</button>
            </div>
          </div>
          <div className="mt-2 max-h-64 space-y-1 overflow-y-auto rounded-xl border border-slate-800 p-2">
            {visible.map((p) => (
              <label key={p.catalog_key ?? p.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 text-sm hover:bg-slate-800">
                <input type="checkbox" checked={selected.includes(p.catalog_key ?? '')} onChange={() => toggleItem(p)} className="accent-brand-500" />
                <span className="min-w-0 flex-1">{p.nome}</span>
              </label>
            ))}
            {visible.length === 0 && <p className="p-3 text-sm text-slate-500">Nenhum item encontrado. Sincronize o catálogo ou altere a busca.</p>}
          </div>
          <button
            type="button"
            onClick={saveCatalog}
            disabled={catalogSaving || !online}
            className="mt-3 rounded-xl bg-brand-500 px-4 py-2.5 text-sm font-bold text-brand-ink hover:bg-brand-hover disabled:opacity-50"
          >
            {catalogSaving ? 'Salvando…' : `Salvar seleção (${selected.length})`}
          </button>
          {catalogMsg && <p className="mt-2 text-sm text-slate-300">{catalogMsg}</p>}
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <h2 className="mb-3 font-semibold">GestãoClick</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-slate-400">Loja</label>
              <select
                value={cfg.loja_id ?? ''}
                onChange={(e) => setCfg({ ...cfg, loja_id: numOrNull(e.target.value) })}
                className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm outline-none focus:border-brand-500"
              >
                <option value="">Padrão</option>
                {refs?.lojas.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.nome}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs text-slate-400">Situação da venda</label>
              <select
                value={cfg.situacao_id ?? ''}
                onChange={(e) => setCfg({ ...cfg, situacao_id: numOrNull(e.target.value) })}
                className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm outline-none focus:border-brand-500"
              >
                <option value="">Padrão</option>
                {refs?.situacoes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nome}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="mt-3">
            <label className="mb-1 block text-xs text-slate-400">
              ID do cliente “Consumidor”{' '}
              {cfg.consumidor_cliente_id ? `(atual: ${cfg.consumidor_cliente_id})` : '(criado automaticamente na 1ª venda)'}
            </label>
            <input
              type="number"
              value={cfg.consumidor_cliente_id ?? ''}
              onChange={(e) => setCfg({ ...cfg, consumidor_cliente_id: numOrNull(e.target.value) })}
              placeholder="Deixe vazio para criar automaticamente"
              className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm outline-none focus:border-brand-500"
            />
          </div>
          <div className="mt-3">
            <label className="mb-1 block text-xs text-slate-400">Texto do termo de consentimento</label>
            <textarea
              value={cfg.termo_texto ?? ''}
              onChange={(e) => setCfg({ ...cfg, termo_texto: e.target.value })}
              rows={7}
              placeholder="Texto impresso no termo que o cliente assina…"
              className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm outline-none focus:border-brand-500"
            />
          </div>
          <div className="mt-3 flex items-center gap-3">
            <button
              onClick={saveConfig}
              disabled={savingCfg || !online}
              className="rounded-xl bg-slate-100 px-5 py-2.5 text-sm font-bold text-slate-900 hover:bg-slate-200 disabled:opacity-50"
            >
              {savingCfg ? 'Salvando…' : 'Salvar configurações'}
            </button>
            {cfgMsg && <span className="text-sm text-slate-300">{cfgMsg}</span>}
          </div>
        </section>
      </div>
    </div>
  )
}
