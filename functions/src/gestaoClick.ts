const GC_BASE = 'https://api.gestaoclick.com'

export class GcError extends Error {
  status: number
  body: unknown

  constructor(message: string, status = 0, body?: unknown) {
    super(message)
    this.name = 'GcError'
    this.status = status
    this.body = body
  }
}

function authHeaders(): Record<string, string> {
  const access = process.env.GC_ACCESS_TOKEN
  const secret = process.env.GC_SECRET_TOKEN
  if (!access || !secret) {
    throw new GcError('Credenciais do GestãoClick não configuradas (functions/.env)')
  }
  return {
    'Content-Type': 'application/json',
    'access-token': access,
    'secret-access-token': secret,
  }
}

async function request(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<Record<string, unknown>> {
  let res: Response
  try {
    res = await fetch(`${GC_BASE}${path}`, {
      method,
      headers: authHeaders(),
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    })
  } catch (e) {
    throw new GcError(`GestãoClick inalcançável: ${(e as Error).message}`, 0)
  }

  const text = await res.text()
  let json: unknown = text
  try {
    json = JSON.parse(text)
  } catch {
    /* corpo não-JSON */
  }

  const obj = (json ?? {}) as Record<string, unknown>
  const detail = (obj.data as { mensagem?: unknown } | undefined)?.mensagem
  if ((res.status === 401 || obj.code === 401) && typeof detail === 'string' &&
      /plano atual não lhe permite integrar/i.test(detail)) {
    throw new GcError('GestãoClick HTTP 401: o plano atual não permite integração com a API.', 401, json)
  }
  if (!res.ok) throw new GcError(`GestãoClick HTTP ${res.status}`, res.status, json)

  if (typeof obj.code === 'number' && obj.code >= 400) {
    throw new GcError(String(obj.data ?? obj.message ?? `Erro ${obj.code}`), obj.code, obj)
  }
  return obj
}

export async function gcGet(path: string, params: Record<string, string> = {}): Promise<unknown> {
  const qs = new URLSearchParams(params).toString()
  const json = await request('GET', `${path}${qs ? `?${qs}` : ''}`)
  return json.data ?? json
}

export async function gcGetAll(
  path: string,
  params: Record<string, string> = {},
): Promise<Record<string, unknown>[]> {
  const items: Record<string, unknown>[] = []
  let pagina = 1
  for (let guard = 0; guard < 100; guard++) {
    const json = await request(
      'GET',
      `${path}?${new URLSearchParams({ ...params, pagina: String(pagina) })}`,
    )
    const data = json.data
    if (Array.isArray(data)) {
      items.push(...(data as Record<string, unknown>[]))
    } else if (data && typeof data === 'object') {
      items.push(data as Record<string, unknown>)
    }
    const meta = json.meta as Record<string, unknown> | undefined
    const proxima = meta?.proxima_pagina
    if (proxima == null || !Array.isArray(data) || data.length === 0) break
    pagina = Number(proxima)
    if (!Number.isFinite(pagina) || pagina <= 0) break
  }
  return items
}

export async function gcPost(path: string, body: unknown): Promise<Record<string, unknown>> {
  const json = await request('POST', path, body)
  const data = json.data
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    return data as Record<string, unknown>
  }
  return json
}

export async function gcPut(path: string, body: unknown): Promise<Record<string, unknown>> {
  const json = await request('PUT', path, body)
  const data = json.data
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    return data as Record<string, unknown>
  }
  return json
}

export async function gcDelete(path: string): Promise<Record<string, unknown>> {
  return request('DELETE', path)
}
