import { createContext, useContext } from 'react'
import type { DeskRecord } from '../types'
export interface DeskStore {
  records: DeskRecord[]
  decide: (id: string, status: string, note: string, owner: string) => string | null
  addIssue: (orderId: string, category: string, detail: string) => string | null
}
export const ServiceDeskContext = createContext<DeskStore | null>(null)
export function useServiceDesk() {
  const value = useContext(ServiceDeskContext)
  if (!value) throw new Error('ServiceDeskProvider is required')
  return value
}
