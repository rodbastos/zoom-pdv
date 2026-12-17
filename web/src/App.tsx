import { useEffect, useState } from 'react'
import { HashRouter, NavLink, Route, Routes } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { History, LogOut, Moon, Settings, ShoppingCart, Sun, Wifi, WifiOff } from 'lucide-react'
import { initAuth, useAuth } from './auth'
import { db } from './db'
import { useLojas } from './lojas'
import { refreshCatalog, refreshConfig, startSyncEngine } from './sync'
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

function Shell({ theme, onToggleTheme }: { theme: Theme; onToggleTheme: () => void }) {
  const online = useOnline()
  const profile = useAuth((s) => s.profile)
  const signOut = useAuth((s) => s.signOut)
  const perfil = useLiveQuery(() => db.meta.get('perfil'), [])?.value as
    | { id: string; nome: string }
    | null
    | undefined
  const { lojas, lojaAtiva, switchLoja } = useLojas()
  const pendingCount =
    useLiveQuery(
      () => db.sales.where('status').anyOf('pending', 'server_pending', 'error').count(),
      [],
    ) ?? 0

  useEffect(() => {
    const stop = startSyncEngine()
    refreshCatalog().catch(() => {})
    refreshConfig().catch(() => {})
    return stop
  }, [])

  return (
    <>
      <header className="flex items-center justify-between gap-2 border-b border-slate-800 px-3 py-2 sm:gap-3 sm:px-4">
        <div className="flex items-center gap-3">
          <img src="/zoom.png" alt="Logo Zoom Aventura" className="h-10 w-10 rounded-full bg-white object-contain" />
          <div className="hidden leading-tight sm:block">
            <div className="font-bold">Zoom PDV</div>
            {lojas.length > 1 ? (
              <select
                value={lojaAtiva?.id ?? ''}
                onChange={(e) => void switchLoja(e.target.value)}
                disabled={!online}
                className="mt-0.5 w-36 rounded-md border border-slate-700 bg-slate-800 px-1.5 py-0.5 text-xs text-slate-300 outline-none focus:border-brand-500 disabled:opacity-50"
              >
                {lojas.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.nome}
                  </option>
                ))}
              </select>
            ) : (
              <div className="text-xs text-slate-500">
                {lojaAtiva?.nome ?? perfil?.nome ?? 'Carregando loja…'}
              </div>
            )}
          </div>
        </div>

        <nav className="flex items-center gap-1">
          <NavLink to="/" end className={navLinkClass}>
            <ShoppingCart size={18} />
            <span className="hidden sm:inline">Vender</span>
          </NavLink>
          <NavLink to="/historico" className={navLinkClass}>
            <History size={18} />
            <span className="hidden sm:inline">Histórico</span>
          </NavLink>
          <NavLink to="/config" className={navLinkClass}>
            <Settings size={18} />
            <span className="hidden sm:inline">Config</span>
          </NavLink>
        </nav>

        <div className="flex items-center gap-1.5 sm:gap-2">
          {pendingCount > 0 && (
            <span className="rounded-full bg-amber-500/15 px-2 py-1 text-xs font-semibold text-amber-400 sm:px-3">
              {pendingCount}
              <span className="hidden sm:inline"> pendente{pendingCount > 1 ? 's' : ''}</span>
            </span>
          )}
          <span
            title={online ? 'Online' : 'Offline'}
            className={`flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-semibold sm:px-3 ${
              online ? 'bg-brand-500/15 text-brand-400' : 'bg-red-500/15 text-red-400'
            }`}
          >
            {online ? <Wifi size={14} /> : <WifiOff size={14} />}
            <span className="hidden sm:inline">{online ? 'Online' : 'Offline'}</span>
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
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <LogOut size={18} />
          </button>
        </div>
      </header>

      <main className="min-h-0 flex-1">
        <Routes>
          <Route path="/" element={<PosPage />} />
          <Route path="/historico" element={<HistoryPage />} />
          <Route path="/config" element={<SettingsPage />} />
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
