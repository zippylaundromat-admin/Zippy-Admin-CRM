import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AdminContext, useAdmin } from './AdminContext'
import { ManagementContext, useManagement } from '@/features/management/context/ManagementContext'
import { ServiceDeskContext, useServiceDesk } from '@/features/service-desk/context/ServiceDeskContext'
import { StaffAccountsContext, useStaffAccounts } from '@/features/staff-accounts/context/StaffAccountsContext'

const RefreshContext = createContext<{ refreshing: boolean; refresh: () => void } | null>(null)
export function useAdminRefresh() {
  const context = useContext(RefreshContext)
  if (!context) throw new Error('Admin refresh provider is required')
  return context
}

/** Refresh local Admin views without remounting forms or resetting workspace data. */
export function AdminRefreshProvider({ children }: { children: ReactNode }) {
  const admin = useAdmin(), management = useManagement(), desk = useServiceDesk(), accounts = useStaffAccounts()
  const [revision, setRevision] = useState(0), [refreshing, setRefreshing] = useState(false), frame = useRef<number | null>(null)
  useEffect(() => () => { if (frame.current !== null) cancelAnimationFrame(frame.current) }, [])
  function refresh() {
    if (frame.current !== null) return
    setRefreshing(true)
    frame.current = requestAnimationFrame(() => {
      frame.current = null
      setRevision(value => value + 1)
      setRefreshing(false)
      admin.notify('Current view refreshed.')
    })
  }
  // Fresh context snapshots notify all Admin data consumers while retaining their local UI state.
  const adminView = useMemo(() => ({ ...admin, state: { ...admin.state } }), [admin, revision])
  const managementView = useMemo(() => ({ ...management, state: { ...management.state } }), [management, revision])
  const deskView = useMemo(() => ({ ...desk, records: [...desk.records] }), [desk, revision])
  const accountsView = useMemo(() => ({ ...accounts, accounts: [...accounts.accounts] }), [accounts, revision])
  return <RefreshContext.Provider value={{ refreshing, refresh }}><AdminContext.Provider value={adminView}><ManagementContext.Provider value={managementView}><ServiceDeskContext.Provider value={deskView}><StaffAccountsContext.Provider value={accountsView}>{children}</StaffAccountsContext.Provider></ServiceDeskContext.Provider></ManagementContext.Provider></AdminContext.Provider></RefreshContext.Provider>
}
