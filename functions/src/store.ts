import { FieldValue, getFirestore } from 'firebase-admin/firestore'
import type { AppConfig, ConfigProfile, PdvUser, SaleRecord, SaleStatus } from './types'

const db = () => getFirestore()

export async function getConfig(): Promise<AppConfig> {
  const snap = await db().doc('config/app').get()
  return (snap.exists ? (snap.data() as AppConfig) : {}) ?? {}
}

export async function saveConfig(patch: Partial<AppConfig>): Promise<AppConfig> {
  await db()
    .doc('config/app')
    .set({ ...patch, updatedAt: FieldValue.serverTimestamp() }, { merge: true })
  return getConfig()
}

export async function getCache<T>(key: string): Promise<T | null> {
  const snap = await db().doc(`cache/${key}`).get()
  if (!snap.exists) return null
  const data = snap.data() as { payload?: T }
  return data?.payload ?? null
}

export async function setCache(key: string, payload: unknown): Promise<void> {
  await db()
    .doc(`cache/${key}`)
    .set({ payload, updatedAt: FieldValue.serverTimestamp() })
}

export async function getSale(uuid: string): Promise<SaleRecord | null> {
  const snap = await db().doc(`sales/${uuid}`).get()
  return snap.exists ? (snap.data() as SaleRecord) : null
}

export async function putSale(uuid: string, data: Partial<SaleRecord>): Promise<void> {
  await db()
    .doc(`sales/${uuid}`)
    .set({ ...data, updatedAt: FieldValue.serverTimestamp() }, { merge: true })
}

export async function listSalesByStatus(status: SaleStatus[]): Promise<SaleRecord[]> {
  const snap = await db().collection('sales').where('status', 'in', status).get()
  return snap.docs.map((d) => d.data() as SaleRecord)
}

export async function listSales(limit = 200, profileIds?: string[]): Promise<SaleRecord[]> {
  const query = db().collection('sales').orderBy('receivedAt', 'desc').limit(limit)
  if (!profileIds) return (await query.get()).docs.map((d) => d.data() as SaleRecord)

  // Firestore accepts at most 30 values in each "in" query.
  const ids = [...new Set(profileIds)]
  const sales: SaleRecord[] = []
  for (let i = 0; i < ids.length; i += 30) {
    const snap = await query.where('gc_perfil_id', 'in', ids.slice(i, i + 30)).get()
    sales.push(...snap.docs.map((d) => d.data() as SaleRecord))
  }
  return sales.sort((a, b) => (b.receivedAt ?? 0) - (a.receivedAt ?? 0)).slice(0, limit)
}

export async function countPending(): Promise<number> {
  const snap = await db().collection('sales').where('status', '==', 'pending').count().get()
  return snap.data().count
}

export async function getUser(uid: string): Promise<PdvUser | null> {
  const snap = await db().doc(`users/${uid}`).get()
  return snap.exists ? ({ uid, ...(snap.data() as Omit<PdvUser, 'uid'>) } as PdvUser) : null
}

export async function putUser(uid: string, data: Partial<PdvUser>): Promise<void> {
  const { uid: _omit, ...rest } = data
  await db()
    .doc(`users/${uid}`)
    .set({ ...rest, updatedAt: FieldValue.serverTimestamp() }, { merge: true })
}

export async function countUsers(): Promise<number> {
  const snap = await db().collection('users').count().get()
  return snap.data().count
}

export async function listUsers(): Promise<PdvUser[]> {
  const snap = await db().collection('users').get()
  return snap.docs
    .map((d) => ({ uid: d.id, ...(d.data() as Omit<PdvUser, 'uid'>) }) as PdvUser)
    .sort((a, b) => a.email.localeCompare(b.email))
}

export async function listProfiles(): Promise<ConfigProfile[]> {
  const snap = await db().collection('profiles').get()
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<ConfigProfile, 'id'>) }) as ConfigProfile)
    .sort((a, b) => a.nome.localeCompare(b.nome))
}

export async function getProfile(id: string): Promise<ConfigProfile | null> {
  const snap = await db().doc(`profiles/${id}`).get()
  return snap.exists ? ({ id, ...(snap.data() as Omit<ConfigProfile, 'id'>) } as ConfigProfile) : null
}

export async function createProfile(data: Omit<ConfigProfile, 'id'>): Promise<string> {
  const ref = await db()
    .collection('profiles')
    .add({ ...data, updatedAt: FieldValue.serverTimestamp() })
  return ref.id
}

export async function putProfile(id: string, data: Partial<ConfigProfile>): Promise<void> {
  const { id: _omit, ...rest } = data
  await db()
    .doc(`profiles/${id}`)
    .set({ ...rest, updatedAt: FieldValue.serverTimestamp() }, { merge: true })
}

export async function deleteProfile(id: string): Promise<void> {
  await db().doc(`profiles/${id}`).delete()
}
