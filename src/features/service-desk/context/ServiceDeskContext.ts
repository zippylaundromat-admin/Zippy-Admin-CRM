import { createContext, useContext } from 'react'
import type { DeskRecord } from '../types'
export interface DeskStore {
  records: DeskRecord[]
  decide: (id: string, status: string, note: string, owner: string) => string | null
  reviewKycDocument: (recordId: string, documentId: string, status: 'Approved' | 'Rejected', reason: string) => string | null
  replaceKycDocument: (recordId: string, documentId: string) => string | null
  reply: (id: string, body: string, channel: string) => string | null
  deliverReply: (id: string, messageId: string, status: 'Delivered' | 'Failed') => string | null
  advanceAction: (id: string, action: 'disburse' | 'repay', amount: number, reference: string, months: number) => string | null
  addIssue: (orderId: string, category: string, detail: string) => string | null
}
export const ServiceDeskContext = createContext<DeskStore | null>(null)
export function useServiceDesk() {
  const value = useContext(ServiceDeskContext)
  if (!value) throw new Error('ServiceDeskProvider is required')
  return value
}
