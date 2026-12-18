import { useEffect, useState } from 'react'
import { HashRouter, Navigate, NavLink, Route, Routes } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { ChevronsUpDown, History, LogOut, Menu, Moon, Settings, ShoppingCart, Store, Sun, Wifi, WifiOff, X } from 'lucide-react'
import { initAuth, useAuth } from './auth'
import { db } from './db'
import { useCart } from './store'
import { refreshCatalog, refreshConfig, selectStore, startSyncEngine, type ConfigResponse } from './sync'
import { useOnline } from './hooks'
import { BlockedScreen, LoginScreen } from './pages/LoginPage'
import PosPage from './pages/PosPage'
import HistoryPage from './pages/HistoryPage'
import SettingsPage from './pages/SettingsPage'

type Theme = 'light' | 'dark'

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2 rounded-lg px-2 py-2 text-sm font-medium transition-colors sm:px-3 ${
    isActive ? 'bg-brand-500/15 text-brand-400' : 'text-slate-400 hover:text-slate-200'
  }`

const menuLinkClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-sm font-medium transition-colors ${
    isActive ? 'bg-brand-500/15 text-brand-400' : 'text-slate-300 hover:bg-slate-800'
  }`

const menuActionClass =
  'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-left text-sm font-medium text-slate-300 transition-colors hover:bg-slate-800'

function SplashScreen() {
  return (
    <div className="flex h-full items-center justify-center">
      <img
        src="/zoom.png"
        alt="Logo Zoom Aventura"
        className="h-16 w-16 animate-pulse rounded-full bg-white object-contain"
      />
    </div>
  )
}

function StorePicker({
  stores,
  busy,
  online,
  onSwitch,
}: {
  stores: ConfigResponse | undefined
  busy: boolean
  online: boolean
  onSwitch: (id: string) => void
}) {
  const profile = useAuth((s) => s.profile)
  const lojas = stores?.lojas.filter((p) => profile?.role === 'admin' || profile?.perfil_ids?.includes(p.id)) ?? []
  const active = lojas.find((p) => p.id === stores?.perfil?.id)
  const disabled = busy || (stores?.legacy && !online)

  if (!stores) {
    return <span className="text-xs text-slate-500">Carregando lojas…</span>
  }
  if (!lojas.length) {
    return (
      <span className="flex items-center gap-1.5 text-xs text-slate-500">
        <Store size={14} />
        Sem loja liberada
      </span>
    )
  }
  if (lojas.length === 1 && !active) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => onSwitch(lojas[0].id)}
        className="flex max-w-44 items-center gap-1.5 rounded-lg border border-brand-500/60 bg-brand-500/10 px-2.5 py-1.5 text-sm font-semibold text-brand-400 transition-colors hover:bg-brand-500/20 disabled:opacity-50 sm:max-w-60"
      >
        <Store size={15} className="shrink-0" />
        <span className="truncate">{busy ? 'Aguarde…' : `Usar ${lojas[0].nome}`}</span>
      </button>
    )
  }
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 py-1.5 pr-2 pl-3 transition-colors hover:border-slate-600">
      <Store size={16} className="shrink-0 text-slate-500" />
      <span className="hidden shrink-0 text-[10px] font-semibold tracking-wider text-slate-500 uppercase lg:inline">
        Loja
      </span>
      {lojas.length === 1 ? (
        <span
          title={`Loja: ${lojas[0].nome}`}
          className="max-w-36 truncate text-sm font-semibold text-brand-400 sm:max-w-56"
        >
          {lojas[0].nome}
        </span>
      ) : (
        <span className="relative min-w-0">
          <select
            aria-label="Loja ativa"
            title="Loja ativa"
            disabled={disabled}
            value={active?.id ?? ''}
            onChange={(e) => onSwitch(e.target.value)}
            className="max-w-36 appearance-none truncate bg-transparent py-0.5 pr-6 text-sm font-semibold text-brand-400 outline-none disabled:opacity-60 sm:max-w-64"
          >
            <option disabled value="">
              Escolha uma loja
            </option>
            {lojas.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </select>
          <ChevronsUpDown size={13} className="pointer-events-none absolute top-1/2 right-0.5 -translate-y-1/2 text-slate-500" />
        </span>
      )}
    </div>
  )
}

function Shell({ theme, onToggleTheme }: { theme: Theme; onToggleTheme: () => void }) {
  const online = useOnline()
  const profile = useAuth((s) => s.profile)
  const signOut = useAuth((s) => s.signOut)
  const [storeError, setStoreError] = useState('')
  const [storeBusy, setStoreBusy] = useState(false)
  const [storeNotice, setStoreNotice] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const stores = useLiveQuery(async () =>
    (await db.meta.get(`lojas:${profile?.uid}`))?.value as ConfigResponse | undefined, [profile?.uid])
  const pendingCount =
    useLiveQuery(
      () => db.sales.where('status').anyOf('pending', 'server_pending', 'error').count(),
      [],
    ) ?? 0

  useEffect(() => {
    const stop = startSyncEngine()
    refreshCatalog().catch(() => {})
    return () => {
      stop()
      useCart.getState().clear()
    }
  }, [profile?.uid])

  useEffect(() => {
    if (!online) return
    let live = true
    refreshConfig().then(
      () => { if (live) setStoreError('') },
      (e: Error) => { if (live) setStoreError(e.message) },
    )
    return () => { live = false }
  }, [profile?.uid, online])

  const switchStore = async (id: string) => {
    if (!stores || !profile || storeBusy || !id) return
    const cart = useCart.getState()
    if (cart.itens.length && !window.confirm('Trocar de loja e limpar o carrinho?')) return
    try {
      setStoreBusy(true)
      setStoreNotice('')
      await selectStore(profile.uid, id, stores)
      cart.clear()
    } catch (e) {
      setStoreNotice((e as Error).message)
    } finally {
      setStoreBusy(false)
    }
  }

  return (
    <>
      <header className="relative flex items-center justify-between gap-2 border-b border-slate-800 px-3 py-2 sm:gap-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <img src="/zoom.png" alt="Logo Zoom Aventura" className="h-10 w-10 shrink-0 rounded-full bg-white object-contain" />
          <span className="hidden shrink-0 font-bold sm:block">Zoom PDV</span>
          <span aria-hidden="true" className="hidden h-6 w-px shrink-0 bg-slate-700 sm:block" />
          <StorePicker stores={stores} busy={storeBusy} online={online} onSwitch={(id) => void switchStore(id)} />
        </div>

        <nav className="hidden items-center gap-1 sm:flex">
          <NavLink to="/" end className={navLinkClass}>
            <ShoppingCart size={18} />
            <span className="hidden sm:inline">Vender</span>
          </NavLink>
          <NavLink to="/historico" className={navLinkClass}>
            <History size={18} />
            <span className="hidden sm:inline">Histórico</span>
          </NavLink>
          {profile?.role === 'admin' && (
            <NavLink to="/config" className={navLinkClass}>
              <Settings size={18} />
              <span className="hidden sm:inline">Config</span>
            </NavLink>
          )}
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <div className="hidden items-center gap-2 sm:flex">
            {pendingCount > 0 && (
              <span className="rounded-full bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-400">
                {pendingCount} pendente{pendingCount > 1 ? 's' : ''}
              </span>
            )}
            <span
              title={online ? 'Online' : 'Offline'}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                online ? 'bg-brand-500/15 text-brand-400' : 'bg-red-500/15 text-red-400'
              }`}
            >
              {online ? <Wifi size={14} /> : <WifiOff size={14} />}
              {online ? 'Online' : 'Offline'}
            </span>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'}
              title={theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'}
              aria-pressed={theme === 'dark'}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            >
              {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
            </button>
          </div>
          <span
            title={`${profile?.nome ?? ''} (${profile?.email ?? ''})${profile?.role === 'admin' ? ' — admin' : ''}`}
            className="flex items-center gap-2 rounded-full border border-slate-800 py-1 pr-2 pl-1 sm:pr-3"
          >
            {profile?.foto ? (
              <img src={profile.foto} alt="" className="h-7 w-7 rounded-full" referrerPolicy="no-referrer" />
            ) : (
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-500/20 text-xs font-bold text-brand-400">
                {(profile?.nome ?? profile?.email ?? '?').slice(0, 1).toUpperCase()}
              </span>
            )}
            <span className="hidden max-w-28 truncate text-xs font-medium text-slate-300 lg:inline">
              {profile?.nome?.split(' ')[0] ?? profile?.email}
            </span>
          </span>
          <button
            type="button"
            onClick={() => void signOut()}
            aria-label="Sair"
            title="Sair"
            className="hidden h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-200 sm:flex"
          >
            <LogOut size={18} />
          </button>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'}
            aria-expanded={menuOpen}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-200 sm:hidden"
          >
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>

        {menuOpen && (
          <>
            <div
              aria-hidden="true"
              className="fixed inset-0 z-20 sm:hidden"
              onClick={() => setMenuOpen(false)}
            />
            <div className="absolute inset-x-2 top-full z-30 mt-1.5 rounded-2xl border border-slate-800 bg-slate-900 p-2 shadow-2xl sm:hidden">
              <div className="flex items-center gap-2.5 px-2 pt-1 pb-3">
                {profile?.foto ? (
                  <img src={profile.foto} alt="" className="h-9 w-9 rounded-full" referrerPolicy="no-referrer" />
                ) : (
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-500/20 text-sm font-bold text-brand-400">
                    {(profile?.nome ?? profile?.email ?? '?').slice(0, 1).toUpperCase()}
                  </span>
                )}
                <div className="min-w-0 leading-tight">
                  <div className="truncate text-sm font-semibold">{profile?.nome}</div>
                  <div className="truncate text-xs text-slate-500">{profile?.email}</div>
                </div>
                <span
                  className={`ml-auto flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                    online ? 'bg-brand-500/15 text-brand-400' : 'bg-red-500/15 text-red-400'
                  }`}
                >
                  {online ? <Wifi size={13} /> : <WifiOff size={13} />}
                  {online ? 'Online' : 'Offline'}
                </span>
              </div>

              <nav className="flex flex-col gap-0.5 border-t border-slate-800 pt-2">
                <NavLink to="/" end onClick={() => setMenuOpen(false)} className={menuLinkClass}>
                  <ShoppingCart size={18} />
                  Vender
                </NavLink>
                <NavLink to="/historico" onClick={() => setMenuOpen(false)} className={menuLinkClass}>
                  <History size={18} />
                  Histórico
                  {pendingCount > 0 && (
                    <span className="ml-auto rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-400">
                      {pendingCount} pendente{pendingCount > 1 ? 's' : ''}
                    </span>
                  )}
                </NavLink>
                {profile?.role === 'admin' && (
                  <NavLink to="/config" onClick={() => setMenuOpen(false)} className={menuLinkClass}>
                    <Settings size={18} />
                    Config
                  </NavLink>
                )}
              </nav>

              <div className="mt-2 flex flex-col gap-0.5 border-t border-slate-800 pt-2">
                <button type="button" onClick={onToggleTheme} className={menuActionClass}>
                  {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
                  {theme === 'dark' ? 'Tema claro' : 'Tema escuro'}
                </button>
                <button type="button" onClick={() => void signOut()} className={menuActionClass}>
                  <LogOut size={18} />
                  Sair
                </button>
              </div>
            </div>
          </>
        )}
      </header>

      {storeNotice && (
        <div role="alert" className="flex items-center gap-3 border-b border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-400">
          <span className="min-w-0 flex-1 truncate">{storeNotice}</span>
          <button
            type="button"
            onClick={() => setStoreNotice('')}
            aria-label="Fechar aviso"
            title="Fechar"
            className="shrink-0 rounded p-1 hover:bg-red-500/15"
          >
            <X size={14} />
          </button>
        </div>
      )}

      <main className="min-h-0 flex-1">
        <Routes>
          <Route path="/" element={<PosPage key={profile?.uid} storeError={storeError} />} />
          <Route path="/historico" element={<HistoryPage key={`${profile?.uid}:${profile?.role}:${profile?.perfil_ids?.join(',')}`} />} />
          <Route
            path="/config"
            element={profile?.role === 'admin' ? <SettingsPage /> : <Navigate to="/" replace />}
          />
        </Routes>
      </main>
    </>
  )
}

export default function App() {
  const status = useAuth((s) => s.status)
  const profileTheme = useAuth((s) => s.profile?.settings?.theme)
  const saveSettings = useAuth((s) => s.saveSettings)
  const [theme, setTheme] = useState<Theme>(() =>
    localStorage.getItem('zoom_pdv_theme') === 'dark' ? 'dark' : 'light',
  )

  useEffect(() => {
    initAuth()
  }, [])

  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#1b100b' : '#fff8ef')
  }, [theme])

  useEffect(() => {
    if (profileTheme && profileTheme !== theme) {
      localStorage.setItem('zoom_pdv_theme', profileTheme)
      setTheme(profileTheme)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileTheme])

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    localStorage.setItem('zoom_pdv_theme', next)
    setTheme(next)
    void saveSettings({ theme: next })
  }

  return (
    <HashRouter>
      <div className={`app-shell flex h-dvh flex-col bg-slate-950 text-slate-100 ${theme === 'dark' ? 'theme-dark' : ''}`}>
        {status === 'loading' && <SplashScreen />}
        {status === 'out' && <LoginScreen />}
        {status === 'blocked' && <BlockedScreen />}
        {status === 'in' && <Shell theme={theme} onToggleTheme={toggleTheme} />}
      </div>
    </HashRouter>
  )
}
