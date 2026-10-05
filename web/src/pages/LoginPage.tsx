import { useState } from 'react'
import { LogOut, ShieldAlert, WifiOff } from 'lucide-react'
import { useAuth } from '../auth'
import { useOnline } from '../hooks'

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#FFC107"
        d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.1 8 3l5.7-5.7C34.5 6.1 29.6 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"
      />
      <path
        fill="#FF3D00"
        d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.1 8 3l5.7-5.7C34.5 6.1 29.6 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C41 35.4 44 30.2 44 24c0-1.3-.1-2.6-.4-3.9z"
      />
    </svg>
  )
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-full items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center">
        <img
          src="/zoom.png"
          alt="Logo Zoom Aventura"
          className="mx-auto h-16 w-16 rounded-full bg-white object-contain"
        />
        <h1 className="mt-4 text-xl font-bold">Zoom PDV</h1>
        <p className="text-sm text-slate-500">Aventura Horto</p>
        {children}
      </div>
    </div>
  )
}

export function LoginScreen() {
  const { signIn, message } = useAuth()
  const online = useOnline()
  const [busy, setBusy] = useState(false)

  const entrar = async () => {
    setBusy(true)
    try {
      await signIn()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <button
        onClick={entrar}
        disabled={busy || !online}
        className="mt-6 flex w-full items-center justify-center gap-3 rounded-xl bg-brand-500 py-3 text-sm font-bold text-brand-ink hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span className="flex h-6 w-6 items-center justify-center rounded-md bg-white">
          <GoogleMark />
        </span>
        {busy ? 'Entrando…' : 'Entrar com Google'}
      </button>
      {!online && (
        <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-amber-400">
          <WifiOff size={14} /> Conecte-se à internet para entrar
        </p>
      )}
      {message && <p className="mt-3 text-xs text-red-400">{message}</p>}
      <p className="mt-4 text-xs text-slate-500">
        Acesso restrito a usuários autorizados. Novas contas ficam pendentes até aprovação de um
        administrador.
      </p>
    </Card>
  )
}

export function BlockedScreen() {
  const { signOut, message } = useAuth()
  return (
    <Card>
      <div className="mt-5 flex justify-center">
        <ShieldAlert size={40} className="text-amber-400" />
      </div>
      <p className="mt-4 text-sm text-slate-300">
        {message ?? 'Conta ainda não autorizada — fale com um administrador'}
      </p>
      <button
        onClick={() => void signOut()}
        className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 py-3 text-sm font-semibold text-slate-300 hover:bg-slate-800"
      >
        <LogOut size={16} /> Entrar com outra conta
      </button>
    </Card>
  )
}
