import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { AdminOrder } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  PageHeading,
  Panel,
  SearchBox,
  MetricCard,
  StatusBadge,
} from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Button } from '@/components/ui/Button'
import { PaymentDialog } from '../components/PaymentDialog'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { dayKey, displayDate, money } from '@/utils/date'
import { exportCsv } from '@/utils/exportCsv'
export function PendingCollectionsPage() {
  const admin = useAdmin(),
    [query, setQuery] = useState(''),
    [timing, setTiming] = useState('All'),
    [payId, setPayId] = useState<string | null>(null),
    today = dayKey()
  const scoped = admin.state.orders.filter(
    (row) =>
      orderDue(row) > 0 &&
      (admin.branchId === 'all' || row.branchId === admin.branchId),
  )
  const rows = scoped.filter(
    (row) =>
      `${row.id} ${row.snapshot.customer} ${row.snapshot.phone}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (timing === 'All' ||
        (timing === 'Overdue'
          ? row.dueDate < today
          : timing === 'Due today'
            ? row.dueDate === today
            : row.dueDate > today)),
  )
  const columns: Column<AdminOrder>[] = [
    {
      key: 'order',
      label: 'Order / customer',
      render: (row) => (
        <Link className="admin-record-link" to={`/orders/${row.id}`}>
          <strong>{row.id}</strong>
          <small>
            {row.snapshot.customer} · {row.snapshot.phone}
          </small>
        </Link>
      ),
    },
    { key: 'branch', label: 'Branch', render: (row) => row.snapshot.branch },
    {
      key: 'date',
      label: 'Due date',
      sortValue: (row) => row.dueDate,
      render: (row) => (
        <span className={row.dueDate < today ? 'admin-amount-due' : ''}>
          {displayDate(row.dueDate)}
          {row.dueDate < today ? ' · Overdue' : ''}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Order status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'due',
      label: 'Balance due',
      sortValue: orderDue,
      render: (row) => (
        <strong className="admin-amount-due">{money(orderDue(row))}</strong>
      ),
    },
    {
      key: 'action',
      label: 'Action',
      render: (row) => (
        <button
          type="button"
          className="admin-text-button"
          onClick={() => setPayId(row.id)}
        >
          Record collection
        </button>
      ),
    },
  ]
  return (
    <>
      <AdminBackButton to="/payments">
        Back to payments
      </AdminBackButton>
      <PageHeading
        eyebrow="EVERY BALANCE, CLEARLY IN VIEW"
        title="Pending collections."
        description="Partial or full collections are recorded against the original order."
        actions={
          <Button
            variant="secondary"
            onClick={() =>
              exportCsv(
                'zippy-pending-collections.csv',
                ['Order', 'Customer', 'Branch', 'Due date', 'Balance INR'],
                rows.map((row) => [
                  row.id,
                  row.snapshot.customer,
                  row.snapshot.branch,
                  row.dueDate,
                  orderDue(row),
                ]),
              )
            }
          >
            Export queue
          </Button>
        }
      />
      <div className="admin-metrics four-metrics">
        <MetricCard
          label="Open balances"
          value={scoped.length}
          note="Non-cancelled orders with dues"
          icon="receipt"
        />
        <MetricCard
          label="Amount to collect"
          value={money(scoped.reduce((sum, row) => sum + orderDue(row), 0))}
          note="Across the selected branch scope"
          icon="wallet"
          tone="pink"
        />
        <MetricCard
          label="Overdue bills"
          value={scoped.filter((row) => row.dueDate < today).length}
          note="Ready for a careful follow-up"
          icon="clock"
          tone="amber"
        />
        <MetricCard
          label="Due today"
          value={scoped.filter((row) => row.dueDate === today).length}
          note="Keep today’s collections in view"
          icon="calendar"
        />
      </div>
      <Panel
        title="Collection workbench"
        description={`${rows.length} matching balances`}
      >
        <div className="admin-toolbar">
          <SearchBox
            value={query}
            onChange={setQuery}
            label="Search pending collections"
            placeholder="Order, customer or mobile…"
          />
          <select
            aria-label="Filter collection timing"
            value={timing}
            onChange={(event) => setTiming(event.target.value)}
          >
            {['All', 'Overdue', 'Due today', 'Upcoming'].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </div>
        <DataTable rows={rows} columns={columns} label="Pending collections" />
      </Panel>
      {payId && (
        <PaymentDialog orderId={payId} onClose={() => setPayId(null)} />
      )}
    </>
  )
}
