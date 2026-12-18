import { useCallback, useEffect, useState } from 'react'
import { Check, RefreshCw, ShieldCheck, Store, UserX } from 'lucide-react'
import { apiFetch } from '../api'
import { useAuth } from '../auth'
import { useOnline } from '../hooks'
import type { ConfigProfile, PdvUser } from '../types'

export default function UsersSection({ profiles }: { profiles: ConfigProfile[] }) {
  const me = useAuth((s) => s.profile)
  const online = useOnline()
  const [users, setUsers] = useState<PdvUser[] | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [lojasOpen, setLojasOpen] = useState<string | null>(null)
  const [perfilSel, setPerfilSel] = useState<Record<string, string[]>>({})

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ users: PdvUser[] }>('/api/users')
      setUsers(res.users)
      setPerfilSel(
        Object.fromEntries(res.users.map((u) => [u.uid, u.perfil_ids?.filter((id) => profiles.some((p) => p.id === id)) ?? []])),
      )
    } catch (e) {
      setMsg(`Falha: ${e instanceof Error ? e.message : 'erro desconhecido'}`)
    }
  }, [profiles])

  useEffect(() => {
    void load()
  }, [load])

  const patch = async (
    uid: string,
    body: { active?: boolean; role?: 'admin' | 'user'; perfil_ids?: string[] },
  ) => {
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

  const togglePerfil = (uid: string, perfilId: string) => {
    const cur = perfilSel[uid] ?? []
    const next = cur.includes(perfilId) ? cur.filter((x) => x !== perfilId) : [...cur, perfilId]
    setPerfilSel({ ...perfilSel, [uid]: next })
  }

  const saveLojas = async (uid: string) => {
    await patch(uid, { perfil_ids: perfilSel[uid] ?? [] })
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
        Quem entra com Google fica pendente até ser aprovado aqui. Ao aprovar, escolha também em
        quais lojas o usuário pode operar. Admins têm acesso a todas as lojas e podem alterar as
        configurações compartilhadas e gerenciar usuários.
      </p>
      <div className="mt-3 space-y-2">
        {(users ?? []).map((u) => {
          const isSelf = u.uid === me?.uid
          const sel = perfilSel[u.uid] ?? []
          const dirty =
            JSON.stringify([...sel].sort()) !==
            JSON.stringify([...(u.perfil_ids ?? [])].sort())
          return (
            <div key={u.uid} className="rounded-xl border border-slate-800 px-3 py-2.5">
              <div className="flex items-center gap-3">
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
                {profiles.length > 0 && u.role === 'user' && (
                  <button
                    onClick={() => setLojasOpen(lojasOpen === u.uid ? null : u.uid)}
                    disabled={busy === u.uid || !online}
                    title="Lojas que o usuário pode operar"
                    className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50 ${
                      sel.length === 0
                        ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                        : 'bg-brand-500/15 text-brand-400 hover:bg-brand-500/25'
                    }`}
                  >
                    <Store size={13} />
                    <span>
                      {sel.length === 0 ? 'Lojas' : `${sel.length} loja(s)`}
                    </span>
                  </button>
                )}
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
                    onClick={() => {
                      if (u.role === 'user' && !sel.length) {
                        setLojasOpen(u.uid)
                        setMsg(profiles.length ? 'Escolha ao menos uma loja antes de aprovar.' : 'Crie uma loja antes de aprovar.')
                        return
                      }
                      void patch(u.uid, u.role === 'admin' ? { active: true } : { active: true, perfil_ids: sel })
                    }}
                    disabled={busy === u.uid || !online}
                    title="Aprovar acesso"
                    className="flex items-center gap-1 rounded-lg bg-brand-500/15 px-2.5 py-1.5 text-xs font-semibold text-brand-400 hover:bg-brand-500/25 disabled:opacity-50"
                  >
                    <Check size={13} /> <span className="hidden sm:inline">Aprovar</span>
                  </button>
                )}
              </div>
              {u.role === 'user' && (lojasOpen === u.uid || !u.active) && profiles.length > 0 && (
                <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/40 p-3">
                  <p className="mb-2 text-xs text-slate-400">
                    Lojas/perfis que {u.nome?.split(' ')[0] ?? 'este usuário'} pode operar.
                    Selecione ao menos uma loja. {u.active ? '' : 'Aprovar também salva a seleção.'}
                  </p>
                  <div className="space-y-1">
                    {profiles.map((p) => (
                      <label
                        key={p.id}
                        className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-800"
                      >
                        <input
                          type="checkbox"
                          checked={sel.includes(p.id)}
                          onChange={() => togglePerfil(u.uid, p.id)}
                          className="accent-brand-500"
                        />
                        <span className="min-w-0 flex-1">{p.nome}</span>
                      </label>
                    ))}
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      onClick={() => void saveLojas(u.uid)}
                      disabled={!dirty || !sel.length || busy === u.uid || !online}
                      className="rounded-lg bg-brand-500 px-3 py-1.5 text-xs font-bold text-brand-ink hover:bg-brand-hover disabled:opacity-50"
                    >
                      Salvar lojas
                    </button>
                    {dirty && <span className="text-xs text-amber-400">Alterações não salvas</span>}
                  </div>
                </div>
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
