import { createContext, useContext } from 'react'
import type { AdminSession } from './adminAuth'
export const AdminAccessContext = createContext<AdminSession | null>(null)
export function useAdminAccess() {
  const session = useContext(AdminAccessContext)
  if (!session) throw new Error('Admin access session required')
  return session
}
