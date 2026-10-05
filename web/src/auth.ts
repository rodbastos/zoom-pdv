import {
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut as fbSignOut,
} from 'firebase/auth'
import { create } from 'zustand'
import { apiFetch, ApiError } from './api'
import { auth } from './firebase'
import type { PdvUser, UserSettings } from './types'

export type AuthStatus = 'loading' | 'out' | 'blocked' | 'in'

interface AuthState {
  status: AuthStatus
  profile: PdvUser | null
  message: string | null
  signIn: () => Promise<void>
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
  saveSettings: (settings: UserSettings) => Promise<void>
}

const PROFILE_KEY = 'pdv_profile'

function cachedProfile(uid: string): PdvUser | null {
  try {
    const p = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? 'null') as PdvUser | null
    return p && p.uid === uid ? p : null
  } catch {
    return null
  }
}

function cacheProfile(p: PdvUser | null) {
  if (p) localStorage.setItem(PROFILE_KEY, JSON.stringify(p))
  else localStorage.removeItem(PROFILE_KEY)
}

export const useAuth = create<AuthState>((set, get) => ({
  status: 'loading',
  profile: null,
  message: null,

  signIn: async () => {
    set({ message: null })
    const provider = new GoogleAuthProvider()
    provider.setCustomParameters({ prompt: 'select_account' })
    try {
      await signInWithPopup(auth, provider)
    } catch (e) {
      const code = (e as { code?: string }).code ?? ''
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        code === 'auth/web-storage-unsupported'
      ) {
        await signInWithRedirect(auth, provider)
        return
      }
      set({ message: `Falha ao entrar: ${(e as Error).message}` })
    }
  },

  signOut: async () => {
    cacheProfile(null)
    await fbSignOut(auth)
  },

  refreshProfile: async () => {
    if (!auth.currentUser) return
    try {
      const { user } = await apiFetch<{ user: PdvUser }>('/api/me')
      cacheProfile(user)
      set({ status: 'in', profile: user, message: null })
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) {
        cacheProfile(null)
        set({ status: 'blocked', profile: null, message: e.message })
      }
    }
  },

  saveSettings: async (settings: UserSettings) => {
    const profile = get().profile
    if (!profile) return
    const merged = { ...(profile.settings ?? {}), ...settings }
    set({ profile: { ...profile, settings: merged } })
    cacheProfile({ ...profile, settings: merged })
    try {
      await apiFetch('/api/me/settings', { method: 'PUT', body: JSON.stringify(settings) })
    } catch {
      /* offline — a preferência já ficou salva localmente */
    }
  },
}))

let started = false

export function initAuth() {
  if (started) return
  started = true
  void getRedirectResult(auth).catch(() => {})
  onAuthStateChanged(auth, async (fbUser) => {
    if (!fbUser) {
      cacheProfile(null)
      useAuth.setState({ status: 'out', profile: null, message: null })
      return
    }
    try {
      const { user } = await apiFetch<{ user: PdvUser }>('/api/me')
      cacheProfile(user)
      useAuth.setState({ status: 'in', profile: user, message: null })
    } catch (e) {
      if (e instanceof ApiError && e.status === 403) {
        useAuth.setState({ status: 'blocked', profile: null, message: e.message })
        return
      }
      const cached = cachedProfile(fbUser.uid)
      if (cached) {
        useAuth.setState({ status: 'in', profile: cached, message: null })
      } else {
        useAuth.setState({
          status: 'out',
          profile: null,
          message: 'Sem conexão para validar o acesso',
        })
      }
    }
  })
}
