import { StaffAccountsProvider } from '@/features/staff-accounts/context/StaffAccountsProvider'
import '@/features/staff-accounts/styles/staff-accounts.css'
import { ManagementProvider } from '@/features/management/context/ManagementProvider'
import '@/features/management/styles/management.css'
import { ServiceDeskProvider } from '@/features/service-desk/context/ServiceDeskProvider'
import '@/features/service-desk/styles/service-desk.css'
import { AdminProvider } from '@/features/admin/context/AdminProvider'
import { AdminLayout } from '@/features/admin/components/AdminLayout'
import '@/features/operations/styles/operations.css'
export function AdminRoot() {
  return (
    <AdminProvider>
      <ManagementProvider><ServiceDeskProvider><StaffAccountsProvider><AdminLayout /></StaffAccountsProvider></ServiceDeskProvider></ManagementProvider>
    </AdminProvider>
  )
}
