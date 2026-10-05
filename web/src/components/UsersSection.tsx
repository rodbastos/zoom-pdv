import { useCallback, useEffect, useState } from 'react'
import { Check, RefreshCw, ShieldCheck, UserX } from 'lucide-react'
import { apiFetch } from '../api'
import { useAuth } from '../auth'
import { useOnline } from '../hooks'
import type { PdvUser } from '../types'

export default function UsersSection() {
  const me = useAuth((s) => s.profile)
  const online = useOnline()
  const [users, setUsers] = useState<PdvUser[] | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ users: PdvUser[] }>('/api/users')
      setUsers(res.users)
    } catch (e) {
      setMsg(`Falha: ${e instanceof Error ? e.message : 'erro desconhecido'}`)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const patch = async (uid: string, body: { active?: boolean; role?: 'admin' | 'user' }) => {
    setBusy(uid)
    setMsg(null)
    try {
      await apiFetch(`/api/users/${uid}`, { method: 'PATCH', body: JSON.stringify(body) })
      await load()
    } catch (e) {
      setMsg(`Falha: ${e instanceof Error ? e.message : 'erro desconhecido'}`)
    } finally {
      setBusy(null)
    }
  }

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">Usuários</h2>
        <button
          onClick={() => void load()}
          disabled={!online}
          className="flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold hover:bg-slate-700 disabled:opacity-50"
        >
          <RefreshCw size={13} /> Atualizar
        </button>
      </div>
      <p className="mt-1 text-xs text-slate-400">
        Quem entra com Google fica pendente até ser aprovado aqui. Admins podem alterar as
        configurações compartilhadas e gerenciar usuários.
      </p>
      <div className="mt-3 space-y-2">
        {(users ?? []).map((u) => {
          const isSelf = u.uid === me?.uid
          return (
            <div
              key={u.uid}
              className="flex items-center gap-3 rounded-xl border border-slate-800 px-3 py-2.5"
            >
              {u.foto ? (
                <img src={u.foto} alt="" className="h-8 w-8 rounded-full" referrerPolicy="no-referrer" />
              ) : (
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-500/20 text-xs font-bold text-brand-400">
                  {(u.nome || u.email || '?').slice(0, 1).toUpperCase()}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">
                  {u.nome || u.email}
                  {isSelf && <span className="ml-1 text-xs text-slate-500">(você)</span>}
                </div>
                <div className="truncate text-xs text-slate-500">{u.email}</div>
              </div>
              <select
                value={u.role}
                disabled={isSelf || busy === u.uid || !online}
                onChange={(e) => void patch(u.uid, { role: e.target.value as 'admin' | 'user' })}
                className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-xs outline-none focus:border-brand-500 disabled:opacity-50"
              >
                <option value="user">user</option>
                <option value="admin">admin</option>
              </select>
              {u.active ? (
                <button
                  onClick={() => void patch(u.uid, { active: false })}
                  disabled={isSelf || busy === u.uid || !online}
                  title="Desativar acesso"
                  className="flex items-center gap-1 rounded-lg bg-red-500/10 px-2.5 py-1.5 text-xs font-semibold text-red-400 hover:bg-red-500/20 disabled:opacity-50"
                >
                  <UserX size={13} /> <span className="hidden sm:inline">Desativar</span>
                </button>
              ) : (
                <button
                  onClick={() => void patch(u.uid, { active: true })}
                  disabled={busy === u.uid || !online}
                  title="Aprovar acesso"
                  className="flex items-center gap-1 rounded-lg bg-brand-500/15 px-2.5 py-1.5 text-xs font-semibold text-brand-400 hover:bg-brand-500/25 disabled:opacity-50"
                >
                  <Check size={13} /> <span className="hidden sm:inline">Aprovar</span>
                </button>
              )}
            </div>
          )
        })}
        {users === null && !msg && <p className="text-sm text-slate-500">Carregando…</p>}
        {users?.length === 0 && <p className="text-sm text-slate-500">Nenhum usuário cadastrado.</p>}
      </div>
      {msg && <p className="mt-3 text-sm text-red-400">{msg}</p>}
      {users?.some((u) => !u.active) && (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-amber-400">
          <ShieldCheck size={13} /> Há contas aguardando aprovação.
        </p>
      )}
    </section>
  )
}
