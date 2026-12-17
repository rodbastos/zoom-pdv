import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { CheckCircle2, Lock, Plus, RefreshCw, Trash2, Wifi, WifiOff, XCircle } from 'lucide-react'
import { apiFetch } from '../api'
import { useAuth } from '../auth'
import UsersSection from '../components/UsersSection'
import { db } from '../db'
import { useOnline } from '../hooks'
import { getStatus, refreshCatalog, refreshConfig } from '../sync'
import type { AppConfig, ConfigProfile, Product, Refs, StatusResponse } from '../types'

const pickConfigFields = (p: Partial<AppConfig> | undefined): AppConfig => ({
  loja_id: p?.loja_id ?? null,
  situacao_id: p?.situacao_id ?? null,
  consumidor_cliente_id: p?.consumidor_cliente_id ?? null,
  termo_texto: p?.termo_texto,
  nome_canal_venda: p?.nome_canal_venda,
  catalog_item_ids: p?.catalog_item_ids,
  formas_pagamento_ids: p?.formas_pagamento_ids,
})

export default function SettingsPage() {
  const online = useOnline()
  const profile = useAuth((s) => s.profile)
  const saveSettings = useAuth((s) => s.saveSettings)
  const isAdmin = profile?.role === 'admin'
  const [status, setStatus] = useState<StatusResponse | null>(null)
  const [statusErr, setStatusErr] = useState<string | null>(null)
  const [syncMsg, setSyncMsg] = useState<string | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [effConfig, setEffConfig] = useState<AppConfig>({})
  const [perfilAtivo, setPerfilAtivo] = useState<{ id: string; nome: string } | null>(null)
  const [profiles, setProfiles] = useState<ConfigProfile[]>([])
  const [perfilMsg, setPerfilMsg] = useState<string | null>(null)
  const [savingPerfil, setSavingPerfil] = useState(false)
  const [refs, setRefs] = useState<Refs | null>(null)

  const [editTarget, setEditTarget] = useState('')
  const [baseCfg, setBaseCfg] = useState<AppConfig>({})
  const [editCfg, setEditCfg] = useState<AppConfig>({})
  const [profileNome, setProfileNome] = useState('')
  const [newProfileNome, setNewProfileNome] = useState('')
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
  const mySelected = effConfig.catalog_item_ids ?? defaultSelection
  const selected =
    selection ??
    editCfg.catalog_item_ids ??
    (editTarget !== '' ? baseCfg.catalog_item_ids : undefined) ??
    defaultSelection
  const visible = products.filter((p) => (p.tipo ?? 'produto') === catalogType &&
    `${p.nome} ${p.codigo ?? ''}`.toLocaleLowerCase('pt-BR').includes(catalogSearch.trim().toLocaleLowerCase('pt-BR')))
  const productCount = products.filter((p) => mySelected.includes(p.catalog_key ?? '')).length
  const targetNome = editTarget === '' ? 'Padrão' : profileNome

  const applyConfigResponse = (d: { config: AppConfig; refs: Refs; perfil: { id: string; nome: string } | null; base?: AppConfig }) => {
    setEffConfig(d.config ?? {})
    setRefs(d.refs)
    setPerfilAtivo(d.perfil ?? null)
    if (d.base) {
      setBaseCfg(d.base)
      if (editTarget === '') setEditCfg(pickConfigFields(d.base))
    }
    setSelection(null)
  }

  useEffect(() => {
    refreshConfig()
      .then(applyConfigResponse)
      .catch(async () => {
        const cachedCfg = await db.meta.get('config')
        const cachedRefs = await db.meta.get('refs')
        const cfg = (cachedCfg?.value as AppConfig) ?? {}
        setEffConfig(cfg)
        setEditCfg(cfg)
        setSelection(null)
        setRefs((cachedRefs?.value as Refs) ?? null)
      })
    apiFetch<{ profiles: ConfigProfile[] }>('/api/profiles')
      .then((r) => setProfiles(r.profiles))
      .catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const pickTarget = (t: string) => {
    setEditTarget(t)
    setSelection(null)
    setCfgMsg(null)
    setCatalogMsg(null)
    const p = profiles.find((x) => x.id === t)
    setEditCfg(t === '' ? pickConfigFields(baseCfg) : pickConfigFields(p))
    setProfileNome(t === '' ? '' : (p?.nome ?? ''))
  }

  const choosePerfil = async (id: string) => {
    setSavingPerfil(true)
    setPerfilMsg(null)
    try {
      await saveSettings({ perfil_id: id || null })
      applyConfigResponse(await refreshConfig())
      setPerfilMsg('Perfil atualizado — catálogo e vendas desta conta usarão essa configuração.')
    } catch (e) {
      setPerfilMsg(`Falha: ${e instanceof Error ? e.message : 'erro desconhecido'}`)
    } finally {
      setSavingPerfil(false)
    }
  }

  const saveTarget = async (patch: Partial<AppConfig>, nome?: string) => {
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
        body: JSON.stringify({ ...patch, ...(nome != null ? { nome } : {}) }),
      })
      setProfiles((ps) =>
        [...ps.map((p) => (p.id === editTarget ? res.profile : p))].sort((a, b) =>
          a.nome.localeCompare(b.nome),
        ),
      )
      setEditCfg(pickConfigFields(res.profile))
      setProfileNome(res.profile.nome)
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

  const saveConfig = async () => {
    setSavingCfg(true)
    setCfgMsg(null)
    try {
      await saveTarget(
        {
          loja_id: editCfg.loja_id,
          situacao_id: editCfg.situacao_id,
          consumidor_cliente_id: editCfg.consumidor_cliente_id,
          termo_texto: editCfg.termo_texto,
          nome_canal_venda: editCfg.nome_canal_venda,
          formas_pagamento_ids: editCfg.formas_pagamento_ids ?? null,
        },
        editTarget !== '' ? profileNome : undefined,
      )
      setCfgMsg(`Configurações salvas em “${targetNome}”.`)
    } catch (e) {
      setCfgMsg(`Falha: ${e instanceof Error ? e.message : 'erro desconhecido'}`)
    } finally {
      setSavingCfg(false)
    }
  }

  const createProfile = async () => {
    const nome = newProfileNome.trim()
    if (!nome) return
    setCfgMsg(null)
    try {
      const res = await apiFetch<{ id: string }>('/api/profiles', {
        method: 'POST',
        body: JSON.stringify({
          nome,
          ...pickConfigFields(editCfg),
          catalog_item_ids: selected,
        }),
      })
      const r = await apiFetch<{ profiles: ConfigProfile[] }>('/api/profiles')
      setProfiles(r.profiles)
      setNewProfileNome('')
      pickTarget(res.id)
      setCfgMsg(`Perfil “${nome}” criado a partir de “${targetNome}”.`)
    } catch (e) {
      setCfgMsg(`Falha: ${e instanceof Error ? e.message : 'erro desconhecido'}`)
    }
  }

  const removeProfile = async () => {
    if (!editTarget) return
    if (!window.confirm(`Excluir o perfil “${profileNome}”? Usuários que o usam voltam para o Padrão.`)) return
    try {
      await apiFetch(`/api/profiles/${editTarget}`, { method: 'DELETE' })
      setProfiles((ps) => ps.filter((p) => p.id !== editTarget))
      pickTarget('')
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
  const emptyOption = editTarget !== '' ? 'Herdar do Padrão' : 'Padrão'
  const todasFormas = refs?.formas_pagamento.map((f) => f.id) ?? []
  const formasSelecionadas = editCfg.formas_pagamento_ids ?? todasFormas
  const allowedProfiles = profile?.perfil_ids?.length
    ? profiles.filter((p) => profile.perfil_ids!.includes(p.id))
    : profiles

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
          <h2 className="font-semibold">Loja deste PDV</h2>
          <p className="mt-1 text-xs text-slate-400">
            A Zoom tem várias lojas (Horto, Bike Park…). Cada perfil junta loja, situação da venda,
            termo, itens e formas de pagamento. Escolha em qual loja esta conta opera — vendas e
            catálogo seguem o perfil escolhido.
          </p>
          <div className="mt-3 flex items-center gap-2">
            <select
              value={profile?.settings?.perfil_id ?? ''}
              onChange={(e) => void choosePerfil(e.target.value)}
              disabled={savingPerfil || !online}
              className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm outline-none focus:border-brand-500 disabled:opacity-50"
            >
              <option value="">Padrão (configuração global)</option>
              {allowedProfiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
          </div>
          {perfilMsg && <p className="mt-2 text-sm text-slate-300">{perfilMsg}</p>}
          {profiles.length === 0 && (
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
          <h2 className="font-semibold">Lojas e perfis de configuração</h2>
          <p className="mt-1 text-xs text-slate-400">
            Um perfil representa uma loja/ponto de venda (ex.: Horto, Bike Park). As seções abaixo
            editam o perfil selecionado — num perfil, campos vazios herdam o valor do Padrão.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <select
              value={editTarget}
              onChange={(e) => pickTarget(e.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm outline-none focus:border-brand-500"
            >
              <option value="">Padrão (global)</option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
            {editTarget !== '' && (
              <button
                onClick={removeProfile}
                disabled={!online}
                className="flex items-center gap-1.5 rounded-xl bg-red-500/10 px-3 py-2.5 text-xs font-semibold text-red-400 hover:bg-red-500/20 disabled:opacity-50"
              >
                <Trash2 size={14} /> Excluir
              </button>
            )}
          </div>
          {editTarget !== '' && (
            <div className="mt-3">
              <label className="mb-1 block text-xs text-slate-400">Nome do perfil</label>
              <input
                value={profileNome}
                onChange={(e) => setProfileNome(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm outline-none focus:border-brand-500"
              />
            </div>
          )}
          <div className="mt-3 flex gap-2">
            <input
              value={newProfileNome}
              onChange={(e) => setNewProfileNome(e.target.value)}
              placeholder="Nome da nova loja/perfil (ex.: Horto, Bike Park)…"
              className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm outline-none focus:border-brand-500"
            />
            <button
              onClick={createProfile}
              disabled={!newProfileNome.trim() || !online}
              className="flex items-center gap-1.5 rounded-xl bg-slate-800 px-4 py-2.5 text-sm font-semibold hover:bg-slate-700 disabled:opacity-50"
            >
              <Plus size={15} /> Criar
            </button>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Criar copia os valores e a seleção atualmente exibidos (“{targetNome}”).
          </p>
        </section>
        )}

        {isAdmin && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <h2 className="font-semibold">Itens à venda nesta loja</h2>
          <p className="mt-1 text-xs text-slate-400">
            Salvos em “{targetNome}”. Serviços com preço são sugeridos inicialmente; num perfil,
            sem seleção salva o perfil herda a do Padrão.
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

        {isAdmin && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
          <h2 className="mb-1 font-semibold">GestãoClick</h2>
          <p className="mb-3 text-xs text-slate-400">Salvos em “{targetNome}”.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs text-slate-400">Loja</label>
              <select
                value={editCfg.loja_id ?? ''}
                onChange={(e) => setEditCfg({ ...editCfg, loja_id: numOrNull(e.target.value) })}
                className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm outline-none focus:border-brand-500"
              >
                <option value="">{emptyOption}</option>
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
                value={editCfg.situacao_id ?? ''}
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
            </div>
          </div>
          <div className="mt-3">
            <label className="mb-1 block text-xs text-slate-400">
              Formas de pagamento aceitas nesta loja
            </label>
            {editTarget !== '' && editCfg.formas_pagamento_ids == null ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm">
                <span className="text-slate-400">Herdando do Padrão</span>
                <button
                  type="button"
                  onClick={() =>
                    setEditCfg({
                      ...editCfg,
                      formas_pagamento_ids: baseCfg.formas_pagamento_ids ?? todasFormas,
                    })
                  }
                  className="text-xs font-semibold text-brand-400 hover:underline"
                >
                  Personalizar
                </button>
              </div>
            ) : (
              <>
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
                  {editTarget !== '' && (
                    <button
                      type="button"
                      onClick={() => setEditCfg({ ...editCfg, formas_pagamento_ids: undefined })}
                      className="text-brand-400 hover:underline"
                    >
                      Herdar do Padrão
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
          <div className="mt-3">
            <label className="mb-1 block text-xs text-slate-400">
              ID do cliente “Consumidor”{' '}
              {editCfg.consumidor_cliente_id ? `(atual: ${editCfg.consumidor_cliente_id})` : '(criado automaticamente na 1ª venda)'}
            </label>
            <input
              type="number"
              value={editCfg.consumidor_cliente_id ?? ''}
              onChange={(e) => setEditCfg({ ...editCfg, consumidor_cliente_id: numOrNull(e.target.value) })}
              placeholder="Deixe vazio para criar automaticamente"
              className="w-full rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm outline-none focus:border-brand-500"
            />
          </div>
          <div className="mt-3">
            <label className="mb-1 block text-xs text-slate-400">Texto do termo de consentimento</label>
            <textarea
              value={editCfg.termo_texto ?? ''}
              onChange={(e) => setEditCfg({ ...editCfg, termo_texto: e.target.value })}
              rows={7}
              placeholder={
                editTarget !== ''
                  ? 'Vazio = herda o texto do Padrão'
                  : 'Texto impresso no termo que o cliente assina…'
              }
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

        {isAdmin && <UsersSection />}
      </div>
    </div>
  )
}
