import { useEffect, useState } from 'react'
import { HashRouter, NavLink, Route, Routes } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { History, Moon, Settings, ShoppingCart, Sun, Wifi, WifiOff } from 'lucide-react'
import { db } from './db'
import { refreshCatalog, refreshConfig, startSyncEngine } from './sync'
import { useOnline } from './hooks'
import PosPage from './pages/PosPage'
import HistoryPage from './pages/HistoryPage'
import SettingsPage from './pages/SettingsPage'

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-2 rounded-lg px-2 py-2 text-sm font-medium transition-colors sm:px-3 ${
    isActive ? 'bg-brand-500/15 text-brand-400' : 'text-slate-400 hover:text-slate-200'
  }`

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    localStorage.getItem('zoom_pdv_theme') === 'dark' ? 'dark' : 'light',
  )
  const online = useOnline()
  const pendingCount =
    useLiveQuery(
      () => db.sales.where('status').anyOf('pending', 'server_pending', 'error').count(),
      [],
    ) ?? 0

  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#1b100b' : '#fff8ef')
  }, [theme])

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    localStorage.setItem('zoom_pdv_theme', next)
    setTheme(next)
  }

  useEffect(() => {
    const stop = startSyncEngine()
    refreshCatalog().catch(() => {})
    refreshConfig().catch(() => {})
    return stop
  }, [])

  return (
    <HashRouter>
      <div className={`app-shell flex h-dvh flex-col bg-slate-950 text-slate-100 ${theme === 'dark' ? 'theme-dark' : ''}`}>
        <header className="flex items-center justify-between gap-2 border-b border-slate-800 px-3 py-2 sm:gap-3 sm:px-4">
          <div className="flex items-center gap-3">
            <img src="/zoom.png" alt="Logo Zoom Aventura" className="h-10 w-10 rounded-full bg-white object-contain" />
            <div className="hidden leading-tight sm:block">
              <div className="font-bold">Zoom PDV</div>
              <div className="text-xs text-slate-500">Aventura Horto</div>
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
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'}
              title={theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'}
              aria-pressed={theme === 'dark'}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            >
              {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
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
      </div>
    </HashRouter>
  )
}
