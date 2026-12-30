import { bookingOrigin } from '@/features/orders/data/ordersRepository'
import type { AdminOrder } from '@/types/admin'
import { useSyncExternalStore } from 'react'

export type Values = Record<string, string | number | boolean | string[] | Rows>
export type Rows = Record<string, string | number | boolean>[]
let snapshot: Record<string, Values> = {}
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export function readOperations(key: string): Values | undefined { return snapshot[key] }
export function saveOperations(key: string, value: Values) {
  snapshot = { ...snapshot, [key]: value }
  listeners.forEach(listener => listener())
}
export function useOperations(key: string, fallback: Values): Values {
  return useSyncExternalStore(subscribe, () => snapshot)[key] ?? fallback
}
export function useOperationsRevision() { return useSyncExternalStore(subscribe, () => snapshot) }
if (typeof window !== 'undefined') window.addEventListener('zippy:management-reset', () => {
  snapshot = {}; listeners.forEach(listener => listener())
})

export type OrderOrigin = { source: string; partnerId: string; partner: string; confirmation: string }
export function orderOrigin(id: string, index: number, status = 'Pending', order?: AdminOrder): OrderOrigin {
  if (order?.backendId) return bookingOrigin(order)
  const saved = readOperations(`origin:${id}`)
  // Seed attribution is stable by ID; newly created orders default to counter entries.
  const seedNumber = /^ZP-\d{4}$/.test(id) ? Number(id.slice(3)) : -1
  index = seedNumber < 0 ? -1 : seedNumber
  const source = index < 0 ? 'Counter' : ['Customer App', 'Partner App', 'Counter'][index % 3]!
  return saved ? { source: String(saved['source']), partnerId: String(saved['partnerId'] ?? ''), partner: String(saved['partner'] ?? ''), confirmation: String(saved['confirmation']) }
    : { source, partnerId: source === 'Partner App' ? 'PARTNER-SAMPLE' : '', partner: source === 'Partner App' ? 'Sample branch partner' : '', confirmation: index >= 0 && index % 4 === 0 && status === 'Pending' ? 'Unconfirmed' : 'Confirmed' }
}
