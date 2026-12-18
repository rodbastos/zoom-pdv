import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CheckCircle2, Lock, Pencil, Plus, RefreshCw, Trash2, Wifi, WifiOff, XCircle } from 'lucide-react'
import { apiFetch } from '../api'
import { useAuth } from '../auth'
import UsersSection from '../components/UsersSection'
import { db } from '../db'
import { useOnline } from '../hooks'
import { getStatus, refreshCatalog, refreshConfig, selectStore, type ConfigResponse } from '../sync'
import { useCart } from '../store'
import type { AppConfig, ConfigProfile, Product, Refs, StatusResponse } from '../types'

const pickConfigFields = (p: Partial<AppConfig> | undefined): AppConfig => ({
  loja_id: p?.loja_id ?? null,
  situacao_id: p?.situacao_id ?? null,
  consumidor_cliente_id: p?.consumidor_cliente_id ?? null,
  termo_texto: p?.termo_texto,
  termo_enabled: p?.termo_enabled,
  nome_canal_venda: p?.nome_canal_venda,
  catalog_item_ids: p?.catalog_item_ids,
  formas_pagamento_ids: p?.formas_pagamento_ids,
})

export default function SettingsPage() {
  const online = useOnline()
  const profile = useAuth((s) => s.profile)
  const isAdmin = profile?.role === 'admin'
  const [status, setStatus] = useState<StatusResponse | null>(null)
  const [statusErr, setStatusErr] = useState<string | null>(null)
  const [syncMsg, setSyncMsg] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [effConfig, setEffConfig] = useState<AppConfig>({})
  const [perfilAtivo, setPerfilAtivo] = useState<{ id: string; nome: string } | null>(null)
  const [profiles, setProfiles] = useState<ConfigProfile[]>([])
  const [refs, setRefs] = useState<Refs | null>(null)

  const [editTarget, setEditTarget] = useState('')
  const [baseCfg, setBaseCfg] = useState<AppConfig>({})
  const [editCfg, setEditCfg] = useState<AppConfig>({})
  const [renaming, setRenaming] = useState(false)
  const [renameNome, setRenameNome] = useState('')
  const [newProfileNome, setNewProfileNome] = useState('')
  const [savingCfg, setSavingCfg] = useState(false)
  const [cfgMsg, setCfgMsg] = useState<string | null>(null)
  const [catalogSearch, setCatalogSearch] = useState('')
  const [catalogType, setCatalogType] = useState<'servico' | 'produto'>('servico')
  const [selection, setSelection] = useState<string[] | null>(null)
  const [catalogSaving, setCatalogSaving] = useState(false)
  const [catalogMsg, setCatalogMsg] = useState<string | null>(null)
  const [savingVinculo, setSavingVinculo] = useState(false)
  const [vinculoMsg, setVinculoMsg] = useState<string | null>(null)
  const [newProfileLoja, setNewProfileLoja] = useState('')

  const catalogMeta = useLiveQuery(() => db.meta.get('catalog'), [])?.value as
    | { updatedAt?: string; source?: string }
    | undefined
  const products = useLiveQuery(() => db.products.toArray(), []) ?? []
  const defaultSelection = products.filter((p) => p.tipo === 'servico' && p.valor_venda > 0)
    .map((p) => p.catalog_key).filter((key): key is string => Boolean(key))
  const mySelected = effConfig.catalog_item_ids ?? defaultSelection
  // valor vigente da loja: override próprio, senão o da configuração-base
  const effCfg: AppConfig = {
    loja_id: editCfg.loja_id ?? baseCfg.loja_id ?? null,
    situacao_id: editCfg.situacao_id ?? baseCfg.situacao_id ?? null,
    consumidor_cliente_id: editCfg.consumidor_cliente_id ?? baseCfg.consumidor_cliente_id ?? null,
    termo_texto: editCfg.termo_texto ?? baseCfg.termo_texto,
    termo_enabled: editCfg.termo_enabled ?? baseCfg.termo_enabled,
    nome_canal_venda: editCfg.nome_canal_venda ?? baseCfg.nome_canal_venda,
    catalog_item_ids: editCfg.catalog_item_ids ?? baseCfg.catalog_item_ids,
    formas_pagamento_ids: editCfg.formas_pagamento_ids ?? baseCfg.formas_pagamento_ids,
  }
  const selected = selection ?? effCfg.catalog_item_ids ?? defaultSelection
  const visible = products.filter((p) => (p.tipo ?? 'produto') === catalogType &&
    `${p.nome} ${p.codigo ?? ''}`.toLocaleLowerCase('pt-BR').includes(catalogSearch.trim().toLocaleLowerCase('pt-BR')))
  const productCount = perfilAtivo ? products.filter((p) => mySelected.includes(p.catalog_key ?? '')).length : 0
  const targetNome = profiles.find((p) => p.id === editTarget)?.nome ?? 'loja'

  const applyConfigResponse = (d: { config: AppConfig; refs: Refs; perfil: { id: string; nome: string } | null; base?: AppConfig }) => {
    setEffConfig(d.config ?? {})
    setRefs(d.refs)
    setPerfilAtivo(d.perfil ?? null)
    if (d.base) setBaseCfg(d.base)
    setSelection(null)
  }

  useEffect(() => {
    refreshConfig()
      .then(applyConfigResponse)
      .catch(async () => {
        const cached = await db.meta.get(`lojas:${profile?.uid}`)
        if (cached?.value) applyConfigResponse(cached.value as Awaited<ReturnType<typeof refreshConfig>>)
      })
    apiFetch<{ profiles: ConfigProfile[] }>('/api/profiles')
      .then((r) => setProfiles(r.profiles))
      .catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // abre já editando a loja que está em uso na venda
  useEffect(() => {
    if (editTarget !== '' || !profiles.length) return
    const ativa = perfilAtivo?.id && profiles.some((p) => p.id === perfilAtivo.id)
    pickTarget(ativa ? perfilAtivo!.id : profiles[0].id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profiles, perfilAtivo, editTarget])

  const pickTarget = (t: string, list = profiles) => {
    setEditTarget(t)
    setRenaming(false)
    setSelection(null)
    setCfgMsg(null)
    setCatalogMsg(null)
    setVinculoMsg(null)
    setEditCfg(pickConfigFields(list.find((x) => x.id === t)))
    if (t && t !== perfilAtivo?.id) void syncSellingStore(t)
  }

  // trocar a loja em edição também troca a loja usada pra vender neste aparelho
  const syncSellingStore = async (id: string) => {
    if (!profile) return
    const data = (await db.meta.get(`lojas:${profile.uid}`))?.value as ConfigResponse | undefined
    if (!data) return
    const cart = useCart.getState()
    if (cart.itens.length && !window.confirm('Trocar a loja deste aparelho e limpar o carrinho?')) return
    try {
      applyConfigResponse(await selectStore(profile.uid, id, data))
      cart.clear()
    } catch {
      /* offline/cache antigo — só a edição muda */
    }
  }

  const saveTarget = async (patch: Partial<AppConfig>) => {
    if (editTarget === '') {
      const res = await apiFetch<{ config: AppConfig }>('/api/config', {
        method: 'POST',
        body: JSON.stringify(patch),
      })
      setBaseCfg(res.config)
      setEditCfg(pickConfigFields(res.config))
    } else {
      const res = await apiFetch<{ profile: ConfigProfile }>(`/api/profiles/${editTarget}`, {
        method: 'PUT',
        body: JSON.stringify(patch),
      })
      setProfiles((ps) =>
        [...ps.map((p) => (p.id === editTarget ? res.profile : p))].sort((a, b) =>
          a.nome.localeCompare(b.nome),
        ),
      )
      setEditCfg(pickConfigFields(res.profile))
    }
    setSelection(null)
    applyConfigResponse(await refreshConfig())
  }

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
      await saveTarget({ catalog_item_ids: selected })
      setCatalogMsg(`Seleção salva em “${targetNome}”.`)
    } catch (e) {
      setCatalogMsg(`Falha: ${e instanceof Error ? e.message : 'erro desconhecido'}`)
    } finally {
      setCatalogSaving(false)
    }
  }

  const saveConfigFields = (cfg: AppConfig) =>
    saveTarget({
      loja_id: cfg.loja_id,
      situacao_id: cfg.situacao_id,
      consumidor_cliente_id: cfg.consumidor_cliente_id,
      termo_texto: cfg.termo_texto,
      termo_enabled: cfg.termo_enabled ?? null,
      nome_canal_venda: cfg.nome_canal_venda,
      formas_pagamento_ids: cfg.formas_pagamento_ids ?? null,
    })

  const saveConfig = async () => {
    setSavingCfg(true)
    setCfgMsg(null)
    try {
      await saveConfigFields(effCfg)
      setCfgMsg(`Configurações salvas em “${targetNome}”.`)
    } catch (e) {
      setCfgMsg(`Falha: ${e instanceof Error ? e.message : 'erro desconhecido'}`)
    } finally {
      setSavingCfg(false)
    }
  }

  const changeVinculo = async (lojaId: number | null) => {
    const next = { ...effCfg, loja_id: lojaId }
    setEditCfg({ ...editCfg, loja_id: lojaId })
    setSavingVinculo(true)
    setVinculoMsg(null)
    try {
      await saveConfigFields(next)
      setVinculoMsg(lojaId == null ? 'Vínculo removido.' : 'Vínculo salvo.')
    } catch (e) {
      setVinculoMsg(`Falha: ${e instanceof Error ? e.message : 'erro desconhecido'}`)
    } finally {
      setSavingVinculo(false)
    }
  }

  const createProfile = async () => {
    const nome = newProfileNome.trim()
    if (!nome || !newProfileLoja) return
    setCfgMsg(null)
    try {
      const res = await apiFetch<{ id: string }>('/api/profiles', {
        method: 'POST',
        body: JSON.stringify({
          nome,
          ...effCfg,
          loja_id: Number(newProfileLoja),
          catalog_item_ids: selected,
        }),
      })
      const r = await apiFetch<{ profiles: ConfigProfile[] }>('/api/profiles')
      setProfiles(r.profiles)
      setNewProfileNome('')
      setNewProfileLoja('')
      pickTarget(res.id)
      setEditCfg(pickConfigFields(r.profiles.find((p) => p.id === res.id)))
      applyConfigResponse(await refreshConfig())
      setCfgMsg(`Loja “${nome}” criada.`)
    } catch (e) {
      setCfgMsg(`Falha: ${e instanceof Error ? e.message : 'erro desconhecido'}`)
    }
  }

  const removeProfile = async () => {
    if (!editTarget) return
    if (!window.confirm(`Excluir o perfil “${targetNome}”? Usuários sem outra loja ficarão sem acesso às vendas.`)) return
    try {
      await apiFetch(`/api/profiles/${editTarget}`, { method: 'DELETE' })
      const remaining = profiles.filter((p) => p.id !== editTarget)
      setProfiles(remaining)
      pickTarget(remaining[0]?.id ?? '', remaining)
      applyConfigResponse(await refreshConfig())
    } catch (e) {
      setCfgMsg(`Falha: ${e instanceof Error ? e.message : 'erro desconhecido'}`)
    }
  }

  const renameProfile = async () => {
    const nome = renameNome.trim()
    if (!nome || !editTarget) return
    setRenaming(false)
    setCfgMsg(null)
    try {
      const res = await apiFetch<{ profile: ConfigProfile }>(`/api/profiles/${editTarget}`, {
        method: 'PUT',
        body: JSON.stringify({ nome }),
      })
      setProfiles((ps) =>
        [...ps.map((p) => (p.id === editTarget ? res.profile : p))].sort((a, b) =>
          a.nome.localeCompare(b.nome),
        ),
      )
      applyConfigResponse(await refreshConfig())
      setCfgMsg(`Perfil renomeado para “${res.profile.nome}”.`)
    } catch (e) {
      setCfgMsg(`Falha: ${e instanceof Error ? e.message : 'erro desconhecido'}`)
    }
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
      applyConfigResponse(await refreshConfig())
      setSyncMsg(`${cat.products.length} itens sincronizados (${cat.source === 'live' ? 'GestãoClick' : 'cache do servidor'}).`)
    } catch (e) {
      setSyncMsg(`Falha: ${e instanceof Error ? e.message : 'erro desconhecido'}`)
    } finally {
      setSyncing(false)
    }
  }

  const numOrNull = (v: string) => (v === '' ? null : Number(v))
  const emptyOption = 'Selecione…'
  const todasFormas = refs?.formas_pagamento.map((f) => f.id) ?? []
  const formasSelecionadas = effCfg.formas_pagamento_ids ?? todasFormas
  const lojaEfetiva = effCfg.loja_id

  const toggleForma = (id: number) => {
    const cur = formasSelecionadas
    setEditCfg({
      ...editCfg,
      formas_pagamento_ids: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id],
    })
  }

  return (
    <div className="h-full overflow-y-auto p-4">
      <div className="mx-auto max-w-2xl space-y-4">
        <h1 className="text-lg font-bold">Configurações</h1>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <h2 className="mb-3 font-semibold">Conta e conexão</h2>
          <div className="flex items-center gap-3">
            {profile?.foto ? (
              <img src={profile.foto} alt="" className="h-10 w-10 rounded-full" referrerPolicy="no-referrer" />
            ) : (
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-500/20 text-sm font-bold text-brand-400">
                {(profile?.nome ?? profile?.email ?? '?').slice(0, 1).toUpperCase()}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{profile?.nome ?? '—'}</div>
              <div className="truncate text-xs text-slate-500">{profile?.email}</div>
            </div>
            <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${isAdmin ? 'bg-brand-500/15 text-brand-400' : 'bg-slate-800 text-slate-400'}`}>
              {isAdmin ? 'admin' : 'user'}
            </span>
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
                Servidor OK · {status.gestaoClickError ?? (status.gestaoClick ? 'GestãoClick acessível' : 'GestãoClick indisponível')} ·{' '}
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
          <h2 className="font-semibold">Loja em uso neste aparelho</h2>
          <p className="mt-1 text-xs text-slate-400">
            {perfilAtivo?.nome ?? 'Nenhuma loja selecionada'} — a troca é feita na tela Vender.
            Com apenas uma loja liberada, a seleção é automática.
          </p>
          {isAdmin && profiles.length === 0 && (
            <p className="mt-2 text-xs text-slate-500">
              Nenhuma loja/perfil criada ainda — um administrador pode criar abaixo.
            </p>
          )}
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <h2 className="mb-3 font-semibold">Catálogo</h2>
          <div className="flex items-center justify-between gap-3">
            <div className="text-sm text-slate-400">
              {productCount} item(ns) selecionado(s) para venda neste PDV
              {perfilAtivo && <> · perfil “{perfilAtivo.nome}”</>}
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

        {isAdmin && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <h2 className="font-semibold">Lojas</h2>
          <p className="mt-1 text-xs text-slate-400">
            Cada loja é um ponto de venda físico (ex.: Horto, Bike Park). Para registrar vendas, ela
            precisa estar vinculada a uma loja do GestãoClick — é lá no ERP que a venda é lançada.
            Trocar a loja aqui também troca a loja usada na tela Vender.
          </p>
          {profiles.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <select
              value={editTarget}
              onChange={(e) => pickTarget(e.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm outline-none focus:border-brand-500"
            >
              <option value="" disabled>
                Selecione uma loja para editar…
              </option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
            {editTarget !== '' && (
              <>
                <button
                  onClick={() => { setRenaming((r) => !r); setRenameNome(targetNome) }}
                  disabled={!online}
                  className="flex items-center gap-1.5 rounded-xl bg-slate-800 px-3 py-2.5 text-xs font-semibold hover:bg-slate-700 disabled:opacity-50"
                >
                  <Pencil size={14} /> Renomear
                </button>
                <button
                  onClick={removeProfile}
                  disabled={!online}
                  className="flex items-center gap-1.5 rounded-xl bg-red-500/10 px-3 py-2.5 text-xs font-semibold text-red-400 hover:bg-red-500/20 disabled:opacity-50"
                >
                  <Trash2 size={14} /> Excluir
                </button>
              </>
            )}
          </div>
          )}
          {editTarget !== '' && renaming && (
            <div className="mt-3 flex gap-2">
              <input
                value={renameNome}
                onChange={(e) => setRenameNome(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void renameProfile()}
                autoFocus
                className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm outline-none focus:border-brand-500"
              />
              <button
                onClick={renameProfile}
                disabled={!renameNome.trim() || renameNome.trim() === targetNome}
                className="rounded-xl bg-brand-500 px-4 py-2.5 text-sm font-semibold text-brand-ink hover:bg-brand-hover disabled:opacity-50"
              >
                Salvar
              </button>
            </div>
          )}
          {editTarget !== '' && (
          <div className="mt-3 border-t border-slate-800 pt-3">
            <label className="mb-1 block text-xs text-slate-400">
              Loja do GestãoClick vinculada a “{targetNome}” — salva ao escolher
            </label>
            <p className="mb-2 text-xs text-slate-500">
              Loja cadastrada no ERP onde as vendas deste ponto são lançadas.
            </p>
            <select
              value={effCfg.loja_id ?? ''}
              onChange={(e) => void changeVinculo(numOrNull(e.target.value))}
              disabled={savingVinculo || !online}
              className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm outline-none focus:border-brand-500 disabled:opacity-60"
            >
              {effCfg.loja_id == null && <option value="">Escolha a loja do GestãoClick…</option>}
              {refs?.lojas.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nome}
                </option>
              ))}
            </select>
            {savingVinculo ? (
              <p className="mt-2 text-xs text-slate-400">Salvando…</p>
            ) : (
              vinculoMsg && <p className="mt-2 text-xs text-brand-400">{vinculoMsg}</p>
            )}
            {lojaEfetiva == null && (
              <p className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/15 px-3 py-2 text-xs text-amber-400">
                “{targetNome}” não consegue registrar vendas sem uma loja do GestãoClick vinculada.
              </p>
            )}
            {refs && !refs.lojas.length && (
              <p className="mt-2 text-xs text-amber-400">
                Não consegui carregar as lojas do GestãoClick — teste a conexão em “Conta e conexão”
                e recarregue a página.
              </p>
            )}
          </div>
          )}
          <div className="mt-3 border-t border-slate-800 pt-3">
            <label className="mb-1 block text-xs text-slate-400">Nova loja</label>
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <input
                value={newProfileNome}
                onChange={(e) => setNewProfileNome(e.target.value)}
                placeholder="Nome (ex.: Bike Park)…"
                className="min-w-0 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm outline-none focus:border-brand-500"
              />
              <select
                value={newProfileLoja}
                onChange={(e) => setNewProfileLoja(e.target.value)}
                disabled={!online}
                className="min-w-0 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm outline-none focus:border-brand-500 disabled:opacity-60"
              >
                <option value="">Loja do GestãoClick…</option>
                {refs?.lojas.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.nome}
                  </option>
                ))}
              </select>
              <button
                onClick={createProfile}
                disabled={!newProfileNome.trim() || !newProfileLoja || !online}
                className="flex items-center justify-center gap-1.5 rounded-xl bg-brand-500 px-4 py-2.5 text-sm font-semibold text-brand-ink hover:bg-brand-hover disabled:opacity-50"
              >
                <Plus size={15} /> Criar
              </button>
            </div>
            <p className="mt-1.5 text-xs text-slate-500">
              As vendas da loja serão lançadas na loja do GestãoClick escolhida. As demais
              configurações são copiadas da loja selecionada acima.
            </p>
          </div>
        </section>
        )}

        {isAdmin && editTarget !== '' && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <h2 className="font-semibold">Itens à venda em “{targetNome}”</h2>
          <p className="mt-1 text-xs text-slate-400">
            O que pode ser vendido nesta loja. Serviços com preço são sugeridos inicialmente.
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
            {catalogSaving ? 'Salvando…' : `Salvar seleção (${selected.length}) em “${targetNome}”`}
          </button>
          {catalogMsg && <p className="mt-2 text-sm text-slate-300">{catalogMsg}</p>}
        </section>
        )}

        {isAdmin && editTarget !== '' && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <h2 className="mb-1 font-semibold">Opções de venda de “{targetNome}”</h2>
          <p className="mb-3 text-xs text-slate-400">
            Regras aplicadas às vendas registradas nesta loja.
          </p>
          {refs && (!refs.situacoes.length || !refs.formas_pagamento.length) && (
            <p className="mb-3 text-xs text-amber-400">
              Dados do GestãoClick não carregados (situações/formas de pagamento) — teste a conexão
              em “Conta e conexão” e recarregue a página.
            </p>
          )}
          <div>
            <label className="mb-1 block text-xs text-slate-400">Situação da venda no GestãoClick</label>
            <select
              value={effCfg.situacao_id ?? ''}
              onChange={(e) => setEditCfg({ ...editCfg, situacao_id: numOrNull(e.target.value) })}
              className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm outline-none focus:border-brand-500"
            >
              <option value="">{emptyOption}</option>
              {refs?.situacoes.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nome}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-xs text-slate-500">
              Status que a venda recebe no ERP ao ser registrada (ex.: Em andamento, Finalizado).
            </p>
          </div>
          <div className="mt-3">
            <label className="mb-1 block text-xs text-slate-400">
              Formas de pagamento aceitas
            </label>
            <div className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-slate-800 p-2">
              {(refs?.formas_pagamento ?? []).map((f) => (
                <label
                  key={f.id}
                  className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-800"
                >
                  <input
                    type="checkbox"
                    checked={formasSelecionadas.includes(f.id)}
                    onChange={() => toggleForma(f.id)}
                    className="accent-brand-500"
                  />
                  <span className="min-w-0 flex-1">{f.nome}</span>
                </label>
              ))}
              {(refs?.formas_pagamento ?? []).length === 0 && (
                <p className="p-2 text-xs text-slate-500">
                  Nenhuma forma carregada — sincronize/teste a conexão online.
                </p>
              )}
            </div>
            <div className="mt-1.5 flex items-center gap-3 text-xs">
              <button
                type="button"
                onClick={() => setEditCfg({ ...editCfg, formas_pagamento_ids: todasFormas })}
                className="text-brand-400 hover:underline"
              >
                Marcar todas
              </button>
              <button
                type="button"
                onClick={() => setEditCfg({ ...editCfg, formas_pagamento_ids: [] })}
                className="text-brand-400 hover:underline"
              >
                Desmarcar todas
              </button>
            </div>
          </div>
          <div className="mt-3">
            <label className="mb-1 block text-xs text-slate-400">
              Cliente “Consumidor” no GestãoClick{' '}
              {effCfg.consumidor_cliente_id ? `(atual: ${effCfg.consumidor_cliente_id})` : ''}
            </label>
            <input
              type="number"
              value={effCfg.consumidor_cliente_id ?? ''}
              onChange={(e) => setEditCfg({ ...editCfg, consumidor_cliente_id: numOrNull(e.target.value) })}
              placeholder="Deixe vazio para criar automaticamente"
              className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm outline-none focus:border-brand-500"
            />
            <p className="mt-1.5 text-xs text-slate-500">
              Vendas sem cliente identificado usam este cadastro — criado automaticamente na 1ª venda
              se vazio.
            </p>
          </div>
          <div className="mt-3">
            <label className="mb-1 block text-xs text-slate-400">Termo de consentimento no checkout</label>
            <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm">
              <input
                type="checkbox"
                checked={effCfg.termo_enabled !== false}
                onChange={(e) => setEditCfg({ ...editCfg, termo_enabled: e.target.checked })}
                className="h-4 w-4 accent-brand-500"
              />
              {effCfg.termo_enabled !== false
                ? 'Ativado — o operador pode imprimir o termo após a venda'
                : 'Desativado — o botão de imprimir termo não aparece'}
            </label>
          </div>
          <div className="mt-3">
            <label className="mb-1 block text-xs text-slate-400">Texto do termo de consentimento</label>
            <textarea
              value={effCfg.termo_texto ?? ''}
              onChange={(e) => setEditCfg({ ...editCfg, termo_texto: e.target.value })}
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
        )}

        {!isAdmin && (
          <p className="flex items-center gap-1.5 px-1 text-xs text-slate-500">
            <Lock size={12} /> Perfis, integrações e usuários: somente administradores.
          </p>
        )}

        {isAdmin && <UsersSection profiles={profiles} />}
      </div>
    </div>
  )
}
