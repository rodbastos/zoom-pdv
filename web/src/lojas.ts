import { useEffect, useState } from 'react'
import { apiFetch } from './api'
import { useAuth } from './auth'
import { useOnline } from './hooks'
import { refreshConfig } from './sync'
import type { ConfigProfile } from './types'

/**
 * Lojas que o usuário logado pode operar.
 * - perfil_ids vazio/ausente → sem restrição (usa Padrão ou qualquer perfil)
 * - perfil_ids preenchido → só as lojas listadas; sem escolha válida,
 *   a primeira permitida é aplicada automaticamente
 */
export function useLojas() {
  const profile = useAuth((s) => s.profile)
  const online = useOnline()
  const restricted = (profile?.perfil_ids?.length ?? 0) > 0
  const [lojas, setLojas] = useState<ConfigProfile[]>([])

  useEffect(() => {
    if (!online) {
      setLojas([])
      return
    }
    let live = true
    apiFetch<{ profiles: ConfigProfile[] }>('/api/profiles')
      .then((r) => {
        if (!live) return
        const allowed = profile?.perfil_ids ?? []
        setLojas(
          profile?.role === 'admin' || allowed.length === 0
            ? r.profiles
            : r.profiles.filter((p) => allowed.includes(p.id)),
        )
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [online, profile?.perfil_ids, profile?.role])

  const current = profile?.settings?.perfil_id ?? null
  const lojaAtiva = lojas.find((p) => p.id === current) ?? null

  // usuário restrito sem escolha válida → aplica a primeira loja permitida
  useEffect(() => {
    if (!restricted || lojas.length === 0 || !profile) return
    if (lojaAtiva) return
    void useAuth
      .getState()
      .saveSettings({ perfil_id: lojas[0].id })
      .then(() => refreshConfig())
      .catch(() => {})
  }, [restricted, lojas, lojaAtiva, profile])

  const switchLoja = async (id: string) => {
    await useAuth.getState().saveSettings({ perfil_id: id })
    await refreshConfig().catch(() => {})
  }

  return { restricted, lojas, lojaAtiva, switchLoja }
}
