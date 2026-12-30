import { createContext, useContext } from 'react'
import type { DeskRecord } from '../types'
export interface DeskStore {
  records: DeskRecord[]
  loading: boolean
  error: string
  refresh: () => Promise<void>
}
export const ServiceDeskContext = createContext<DeskStore | null>(null)
export function useServiceDesk() {
  const value = useContext(ServiceDeskContext)
  if (!value) throw new Error('ServiceDeskProvider is required')
  return value
}
