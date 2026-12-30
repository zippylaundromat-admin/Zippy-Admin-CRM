import { AdminRefreshProvider } from '@/features/admin/context/AdminRefreshProvider'
import { StaffAccountsProvider } from '@/features/staff-accounts/context/StaffAccountsProvider'
import '@/features/staff-accounts/styles/staff-accounts.css'
import { ManagementProvider } from '@/features/management/context/ManagementProvider'
import '@/features/management/styles/management.css'
import { ServiceDeskProvider } from '@/features/service-desk/context/ServiceDeskProvider'
import '@/features/service-desk/styles/service-desk.css'
import { AdminProvider } from '@/features/admin/context/AdminProvider'
import { ServicesProvider } from '@/features/catalogue/context/ServicesProvider'
import { AdminLayout } from '@/features/admin/components/AdminLayout'
import '@/features/operations/styles/operations.css'
import '@/features/admin/styles/workspace-design.css'
import '@/features/admin/styles/brand-refinement.css'
import '@/features/admin/styles/lavender-theme.css'
import '@/theme/workspace-fields.css'
import '@/theme/workspace-mobile.css'
import type { AdminSession } from '@/features/auth/utils/adminAuth'
import { AdminAccessContext } from '@/features/auth/utils/AdminAccessContext'
export function AdminRoot({ session }: { session: AdminSession }) {
  return (
    <AdminAccessContext.Provider value={session}><AdminProvider cleanLabels profileName={session.name} allowedBranchIds={session.superAdmin ? null : session.branchIds}>
      <ServicesProvider>
        <ManagementProvider cleanLabels>
          <ServiceDeskProvider>
            <StaffAccountsProvider>
              <AdminRefreshProvider><AdminLayout session={session} /></AdminRefreshProvider>
            </StaffAccountsProvider>
          </ServiceDeskProvider>
        </ManagementProvider>
      </ServicesProvider>
    </AdminProvider></AdminAccessContext.Provider>
  )
}
