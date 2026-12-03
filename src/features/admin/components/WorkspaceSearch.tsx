import { useStaffAccounts } from '@/features/staff-accounts/context/StaffAccountsContext'
import { useServiceDesk } from '@/features/service-desk/context/ServiceDeskContext'
import { useManagement } from '@/features/management/context/ManagementContext'
import { text } from '@/features/management/types'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Dialog } from '@/components/admin/AdminDialog'
import { Icon } from '@/components/ui/Icon'
import { useAdmin } from '../context/AdminContext'
import { SearchBox, EmptyState } from '@/components/admin/Primitives'
export function WorkspaceSearch({ onClose }: { onClose: () => void }) {
  const { state } = useAdmin()
  const management = useManagement(), desk = useServiceDesk(), staffAccounts = useStaffAccounts()
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const results = [
    ...staffAccounts.accounts.map(account => ({ id: account.id, name: account.name, detail: `Staff account · ${account.email} · ${account.status}`, to: '/staff-accounts', icon: 'users' as const })),
    ...desk.records.map(row => ({ id: row.id, name: `${row.person} · ${row.subject}`, detail: `Service desk · ${row.status}`, to: `/service-desk/${row.queue}/${row.id}`, icon: 'help' as const })),
    ...state.branches.map((row) => ({
      id: row.id,
      name: row.name,
      detail: `Branch · ${row.city}`,
      to: `/branches/${row.id}`,
      icon: 'building' as const,
    })),
    ...state.customers.map((row) => ({
      id: row.id,
      name: row.name,
      detail: `Customer · ${row.email}`,
      to: `/customers/${row.id}`,
      icon: 'users' as const,
    })),
    ...state.catalogue.map((row) => ({
      id: row.id,
      name: row.name,
      detail: `Catalogue · ${row.category}`,
      to: `/catalogue/${row.id}`,
      icon: 'layers' as const,
    })),
    ...state.orders.map((row) => ({
      id: row.id,
      name: row.id,
      detail: `Order · ${row.snapshot.customer} · ${row.serviceName}`,
      to: `/orders/${row.id}`,
      icon: 'receipt' as const,
    })),
    ...state.payments.map((row) => ({
      id: row.id,
      name: row.id,
      detail: `Payment · ${row.reference}`,
      to: `/payments/${row.id}`,
      icon: 'coins' as const,
    })),
    ...state.orders.map((row) => ({
      id: `${row.id}-INV`,
      name: row.invoiceNumber,
      detail: `Invoice · ${row.snapshot.customer}`,
      to: `/billing/${row.id}`,
      icon: 'coins' as const,
    })),
    ...state.customers.map((row) => ({
      id: `${row.id}-WL`,
      name: `${row.name} · Wallet`,
      detail: `Wallet · ${row.phone}`,
      to: `/wallet/${row.id}`,
      icon: 'wallet' as const,
    })),
    ...state.refunds.map((row) => ({
      id: row.id,
      name: row.id,
      detail: `Refund · ${row.reason}`,
      to: `/payments/${row.paymentId}`,
      icon: 'refresh' as const,
    })),
    ...Object.entries(management.state.records).flatMap(([module, rows]) => rows.map((row) => ({ id: `M3-${module}-${row.id}`, name: text(row, 'name'), detail: `${module} · ${text(row, 'code') || text(row, 'email') || row.id}`, to: `/${module}/${row.id}`, icon: 'list' as const }))),
  ]
    .filter((row) =>
      `${row.name} ${row.detail} ${row.id}`.toLowerCase().includes(needle),
    )
    .slice(0, 10)
  return (
    <Dialog
      title="Find your way around"
      onClose={onClose}
      className="admin-dialog"
    >
      <div className="admin-dialog-body">
        <SearchBox
          value={query}
          onChange={setQuery}
          label="Search workspace"
          placeholder="Search orders, invoices, customers or services…"
        />
        <div className="admin-search-results">
          {results.length ? (
            results.map((row) => (
              <Link to={row.to} key={row.id} onClick={onClose}>
                <span>
                  <Icon name={row.icon} size={20} />
                </span>
                <div>
                  <strong>{row.name}</strong>
                  <small>{row.detail}</small>
                </div>
                <Icon name="chevron" size={16} />
              </Link>
            ))
          ) : (
            <EmptyState title="No matching records" />
          )}
        </div>
      </div>
    </Dialog>
  )
}
