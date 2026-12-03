import type { Operation } from '@/features/operations/utils/commands'
import { createContext, useContext } from 'react'
import type {
  AdminBranch,
  AdminCustomer,
  AdminState,
  CatalogueItem,
} from '@/types/admin'
export interface AdminStore {
  state: AdminState
  branchId: string
  setBranchId: (id: string) => void
  message: string
  notify: (message: string) => void
  dismissMessage: () => void
  orderId: string | null
  openOrder: (id: string) => void
  closeOrder: () => void
  removeRecord: (kind: 'branch' | 'product', id: string) => string | null
  saveBranch: (branch: AdminBranch) => string | null
  saveCustomer: (customer: AdminCustomer) => string | null
  saveItem: (item: CatalogueItem) => string | null
  advanceOrder: (id: string) => void
  collectPayment: (id: string) => void
  toggleTask: (id: string) => void
  readNotice: (id: string) => void
  readAll: () => void
  saveProfile: (name: string) => void
  resetDemo: () => void
  operate: (action: Operation) => { error: string | null; id: string }
}
export const AdminContext = createContext<AdminStore | null>(null)
export function useAdmin() {
  const value = useContext(AdminContext)
  if (!value) throw new Error('AdminProvider is required')
  return value
}
