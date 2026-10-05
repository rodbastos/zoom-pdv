import { auth } from './firebase'

const API_BASE = ((import.meta.env.VITE_API_URL as string | undefined) ?? '').replace(/\/$/, '')

export class ApiError extends Error {
  status: number
  code?: string

  constructor(status: number, message: string, code?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

async function bearerToken(forceRefresh = false): Promise<string> {
  try {
    return (await auth.currentUser?.getIdToken(forceRefresh)) ?? ''
  } catch {
    return ''
  }
}

async function doFetch(path: string, init: RequestInit, forceRefresh: boolean): Promise<Response> {
  const token = await bearerToken(forceRefresh)
  return fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  })
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res = await doFetch(path, init, false)
  if (res.status === 401 && auth.currentUser) {
    res = await doFetch(path, init, true)
  }
  if (!res.ok) {
    let msg = `HTTP ${res.status}`
    let code: string | undefined
    try {
      const j = (await res.json()) as { error?: string; code?: string }
      if (j?.error) msg = j.error
      code = j?.code
    } catch {
      /* resposta sem corpo json */
    }
    throw new ApiError(res.status, msg, code)
  }
  return (await res.json()) as T
}
