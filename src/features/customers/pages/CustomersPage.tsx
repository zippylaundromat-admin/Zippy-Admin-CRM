import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { AdminCustomer } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  PageHeading,
  Panel,
  Avatar,
  MetricCard,
  StatusBadge,
  SearchBox,
  IconButton,
  AdminSkeleton,
} from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { CustomerForm } from '../components/CustomerForm'
import { CustomerDeleteDialog } from '../components/CustomerDeleteDialog'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { money } from '@/utils/date'
import { exportCsv } from '@/utils/exportCsv'
import '../styles/customers-directory.css'
export function CustomersPage() {
  const admin = useAdmin()
  const [query, setQuery] = useState(''),
    [segment, setSegment] = useState('All'),
    [status, setStatus] = useState('All')
  const [editing, setEditing] = useState<AdminCustomer | null | undefined>(undefined)
  const [deleting, setDeleting] = useState<AdminCustomer | null>(null)
  const scoped = admin.state.customers
  const rows = scoped.filter(
    (row) =>
      `${row.name} ${row.email} ${row.phone} ${row.id}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (segment === 'All' || row.segment === segment) &&
      (status === 'All' || row.status === status),
  )
  const orders = (id: string) =>
    admin.state.orders.filter(
      (row) => row.customerId === id && row.status !== 'Cancelled',
    )
  const due = (id: string) => scoped.find(row => row.id === id)?.outstanding ?? orders(id).reduce((sum, row) => sum + orderDue(row), 0)
  const orderCount = (id: string) => scoped.find(row => row.id === id)?.orderCount ?? orders(id).length
  const columns: Column<AdminCustomer>[] = [
    {
      key: 'name',
      label: 'Customer',
      sortValue: (row) => row.name,
      render: (row) => (
        <Link className="admin-person-cell" to={`/customers/${row.id}`}>
          <Avatar name={row.name} />
          <span>
            <strong title={row.name}>{row.name}</strong>
            <small title={row.id}>{row.id}</small>
          </span>
        </Link>
      ),
    },
    {
      key: 'contact',
      label: 'Contact',
      render: (row) => (
        <span className="admin-cell-stack">
          <strong title={row.email}>{row.email}</strong>
          <small>{row.phoneE164 ?? `+91 ${row.phone}`}</small>
        </span>
      ),
    },
    {
      key: 'branch',
      label: 'Branch',
      render: (row) =>
        admin.state.branches.find((branch) => branch.id === row.branchId)
          ?.name ?? '—',
    },
    {
      key: 'segment',
      label: 'Segment',
      render: (row) => <StatusBadge status={row.segment} />,
    },
    {
      key: 'orders',
      label: 'Orders',
      sortValue: (row) => orderCount(row.id),
      render: (row) => orderCount(row.id),
    },
    {
      key: 'dues',
      label: 'Outstanding',
      sortValue: (row) => due(row.id),
      render: (row) => (
        <span className={due(row.id) ? 'admin-amount-due' : ''}>
          {money(due(row.id))}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    { key: 'actions', label: 'Actions', render: row => <div className="admin-row-actions">
      <IconButton label={`Edit ${row.name}`} icon="edit" onClick={() => setEditing(row)} />
      <button type="button" className="admin-text-button admin-danger-text" onClick={() => setDeleting(row)}>Delete</button>
    </div> },
  ]
  return (
    <>
      <PageHeading
        eyebrow="PEOPLE AT THE HEART OF ZIPPY"
        title="Customers"
        description="Manage customer profiles and order history."
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() =>
                exportCsv(
                  'zippy-customers.csv',
                  [
                    'Customer',
                    'Email',
                    'Mobile',
                    'Segment',
                    'Status',
                    'Orders',
                    'Outstanding INR',
                  ],
                  rows.map((row) => [
                    row.name,
                    row.email,
                    row.phone,
                    row.segment,
                    row.status,
                    orderCount(row.id),
                    due(row.id),
                  ]),
                )
              }
            >
              <Icon name="download" size={17} />
              Export
            </Button>
            <Button onClick={() => setEditing(null)}><Icon name="plus" size={18} />Add customer</Button>
          </>
        }
      />
      <div className="admin-metrics four-metrics">
        <MetricCard
          label="Customers in view"
          value={scoped.length}
          note="Across the selected branch scope"
          icon="users"
        />
        <MetricCard
          label="Active relationships"
          value={scoped.filter((row) => row.status === 'Active').length}
          note="Ready for their next fresh start"
          icon="checkCircle"
          tone="green"
        />
        <MetricCard
          label="VIP customers"
          value={scoped.filter((row) => row.segment === 'VIP').length}
          note="A little extra thoughtfulness"
          icon="sparkle"
          tone="pink"
        />
        <MetricCard
          label="Outstanding bills"
          value={money(scoped.reduce((sum, row) => sum + due(row.id), 0))}
          note="Unpaid balances, excluding cancellations"
          icon="receipt"
          tone="amber"
        />
      </div>
      <Panel
        className="customers-directory"
        title="Your customer directory"
        description={admin.customersError || (admin.ordersLoading ? '' : `${rows.length} matching customers`)}
      >
        <div className="admin-toolbar">
          <SearchBox
            value={query}
            onChange={setQuery}
            label="Search customers"
            placeholder="Search name, email, mobile or ID…"
          />
          <select
            aria-label="Filter customer segment"
            value={segment}
            onChange={(event) => setSegment(event.target.value)}
          >
            <option value="All">All segments</option>
            <option>Regular</option>
            <option>VIP</option>
            <option>Corporate</option>
          </select>
          <select
            aria-label="Filter customer status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="All">All statuses</option>
            <option>Active</option>
            <option>Inactive</option>
          </select>
          {(query || segment !== 'All' || status !== 'All') && (
            <button
              type="button"
              className="admin-text-button"
              onClick={() => {
                setQuery('')
                setSegment('All')
                setStatus('All')
              }}
            >
              Clear filters
            </button>
          )}
        </div>
        {admin.customersError && <p role="alert" className="admin-form-error">{admin.customersError}</p>}
        {admin.ordersLoading ? <AdminSkeleton variant="table" /> : !admin.customersError && <DataTable key={`${admin.branchId}-${query}-${segment}-${status}`} rows={rows} columns={columns} label="Customer directory" />}
      </Panel>
      {editing !== undefined && <CustomerForm initial={editing} onClose={() => setEditing(undefined)} />}
      {deleting && <CustomerDeleteDialog customer={deleting} onClose={() => setDeleting(null)} />}
    </>
  )
}
