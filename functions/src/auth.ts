import type { NextFunction, Request, Response } from 'express'
import { getAuth } from 'firebase-admin/auth'
import { FieldValue } from 'firebase-admin/firestore'
import { countUsers, getUser, putUser } from './store'
import type { PdvUser } from './types'

export interface AuthedRequest extends Request {
  pdvUser?: PdvUser
}

export function userOf(req: Request): PdvUser {
  return (req as AuthedRequest).pdvUser!
}

const CACHE_TTL_MS = 60_000
const userCache = new Map<string, { user: PdvUser; at: number }>()

export function invalidateUser(uid: string): void {
  userCache.delete(uid)
}

async function resolveUser(decoded: {
  uid: string
  email?: string
  name?: string
  picture?: string
}): Promise<PdvUser> {
  const cached = userCache.get(decoded.uid)
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.user

  let user = await getUser(decoded.uid)
  const email = decoded.email ?? ''
  const nome = decoded.name ?? email
  const foto = decoded.picture ?? null

  if (!user) {
    // primeiro usuário do projeto vira admin; demais entram pendentes de aprovação
    const isFirst = (await countUsers()) === 0
    user = { uid: decoded.uid, email, nome, foto, role: isFirst ? 'admin' : 'user', active: isFirst }
    await putUser(decoded.uid, {
      ...user,
      createdAt: FieldValue.serverTimestamp(),
      lastLoginAt: FieldValue.serverTimestamp(),
    })
  } else {
    void putUser(decoded.uid, {
      lastLoginAt: FieldValue.serverTimestamp(),
      email,
      nome,
      foto,
    }).catch(() => {})
    user = { ...user, email, nome, foto }
  }

  userCache.set(decoded.uid, { user, at: Date.now() })
  return user
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const header = req.headers.authorization ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!token) {
    res.status(401).json({ error: 'Login necessário', code: 'unauthenticated' })
    return
  }
  let decoded
  try {
    decoded = await getAuth().verifyIdToken(token)
  } catch {
    res.status(401).json({ error: 'Sessão inválida ou expirada', code: 'unauthenticated' })
    return
  }
  const user = await resolveUser(decoded)
  if (!user.active) {
    res
      .status(403)
      .json({ error: 'Conta ainda não autorizada — fale com um administrador', code: 'pending' })
    return
  }
  ;(req as AuthedRequest).pdvUser = user
  next()
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if ((req as AuthedRequest).pdvUser?.role !== 'admin') {
    res.status(403).json({ error: 'Requer usuário administrador', code: 'forbidden' })
    return
  }
  next()
}
