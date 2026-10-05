const API_BASE = ((import.meta.env.VITE_API_URL as string | undefined) ?? '').replace(/\/$/, '')

export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export const getPdvKey = () =>
  localStorage.getItem('pdv_api_key') || ((import.meta.env.VITE_PDV_KEY as string | undefined) ?? '')

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-PDV-Key': getPdvKey(),
      ...(init.headers ?? {}),
    },
  })
  if (!res.ok) {
    let msg = `HTTP ${res.status}`
    try {
      const j = (await res.json()) as { error?: string }
      if (j?.error) msg = j.error
    } catch {
      /* resposta sem corpo json */
    }
    throw new ApiError(res.status, msg)
  }
  return (await res.json()) as T
}
