import { createContext, useContext } from 'react'
export interface AccessStore {
  profile: string; name: string; email: string
  can: (module: string, action?: 'view' | 'manage' | 'approve' | 'reconcile' | 'adjust', branchId?: string) => boolean
  canBranch: (branchId: string) => boolean
}
export const CrmAccessContext = createContext<AccessStore | null>(null)
export function useCrmAccess() { const value = useContext(CrmAccessContext); if (!value) throw new Error('CrmAccessProvider is required'); return value }
