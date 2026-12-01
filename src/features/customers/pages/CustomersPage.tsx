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
} from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { CustomerForm } from '../components/CustomerForm'
import { money } from '@/utils/date'
import { exportCsv } from '@/utils/exportCsv'
export function CustomersPage() {
  const admin = useAdmin()
  const [query, setQuery] = useState(''),
    [segment, setSegment] = useState('All'),
    [status, setStatus] = useState('All')
  const [editing, setEditing] = useState<AdminCustomer | null | undefined>(
    undefined,
  )
  const scoped = admin.state.customers.filter(
    (row) => admin.branchId === 'all' || row.branchId === admin.branchId,
  )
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
  const due = (id: string) =>
    orders(id).reduce((sum, row) => sum + Math.max(0, row.total - row.paid), 0)
  const columns: Column<AdminCustomer>[] = [
    {
      key: 'name',
      label: 'Customer',
      sortValue: (row) => row.name,
      render: (row) => (
        <Link className="admin-person-cell" to={`/customers/${row.id}`}>
          <Avatar name={row.name} />
          <span>
            <strong>{row.name}</strong>
            <small>{row.id}</small>
          </span>
        </Link>
      ),
    },
    {
      key: 'contact',
      label: 'Contact',
      render: (row) => (
        <span className="admin-cell-stack">
          <strong>{row.email}</strong>
          <small>+91 {row.phone}</small>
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
      sortValue: (row) => orders(row.id).length,
      render: (row) => orders(row.id).length,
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
    {
      key: 'actions',
      label: 'Actions',
      render: (row) => (
        <IconButton
          label={`Edit ${row.name}`}
          icon="edit"
          onClick={() => setEditing(row)}
        />
      ),
    },
  ]
  return (
    <>
      <PageHeading
        eyebrow="PEOPLE AT THE HEART OF ZIPPY"
        title="Every customer, a little closer."
        description="Thoughtful profiles, care preferences and order history in one place."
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
                    orders(row.id).length,
                    due(row.id),
                  ]),
                )
              }
            >
              <Icon name="download" size={17} />
              Export
            </Button>
            <Button onClick={() => setEditing(null)}>
              <Icon name="plus" size={18} />
              Add customer
            </Button>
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
        title="Your customer directory"
        description={`${rows.length} matching customers · All details are fictional demo records.`}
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
        <DataTable rows={rows} columns={columns} label="Customer directory" />
      </Panel>
      {editing !== undefined && (
        <CustomerForm initial={editing} onClose={() => setEditing(undefined)} />
      )}
    </>
  )
}
