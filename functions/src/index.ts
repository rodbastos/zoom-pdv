import { initializeApp } from 'firebase-admin/app'
import { onRequest } from 'firebase-functions/v2/https'
import { onSchedule } from 'firebase-functions/v2/scheduler'
import { app } from './routes'
import { retryPendingSales } from './sales'

initializeApp()

export const api = onRequest(
  { region: 'us-central1', timeoutSeconds: 60, memory: '256MiB' },
  app,
)

export const retryPending = onSchedule(
  { region: 'us-central1', schedule: 'every 15 minutes' },
  async () => {
    const { retried, synced } = await retryPendingSales()
    console.log(`retryPending: ${synced}/${retried} vendas sincronizadas`)
  },
)
