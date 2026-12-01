import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  PageHeading,
  Panel,
  MetricCard,
  SearchBox,
} from '@/components/admin/Primitives'
import { Icon } from '@/components/ui/Icon'
import { OrderTable } from '../components/OrderTable'
import { orderDue } from '../utils/orderPricing'
import { money, dayKey } from '@/utils/date'
import { exportCsv } from '@/utils/exportCsv'
export function OrdersPage() {
  const admin = useAdmin(),
    [query, setQuery] = useState(''),
    [status, setStatus] = useState('All'),
    [mode, setMode] = useState('All')
  const scoped = admin.state.orders.filter(
    (row) => admin.branchId === 'all' || row.branchId === admin.branchId,
  )
  const rows = scoped.filter(
    (row) =>
      `${row.id} ${row.snapshot.customer} ${row.serviceName} ${row.snapshot.phone}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (status === 'All' || row.status === status) &&
      (mode === 'All' || row.mode === mode),
  )
  return (
    <>
      <PageHeading
        eyebrow="EVERY ORDER, THOUGHTFULLY CONNECTED"
        title="Fresh starts, from intake to delivery."
        description="Create orders, follow the care journey, and keep every garment accounted for."
        actions={
          <>
            <button
              type="button"
              className="ops-secondary-button"
              onClick={() =>
                exportCsv(
                  'zippy-orders.csv',
                  [
                    'Order',
                    'Customer',
                    'Branch',
                    'Status',
                    'Total INR',
                    'Due INR',
                    'Due date',
                  ],
                  rows.map((row) => [
                    row.id,
                    row.snapshot.customer,
                    row.snapshot.branch,
                    row.status,
                    row.total,
                    orderDue(row),
                    row.dueDate,
                  ]),
                )
              }
            >
              <Icon name="download" size={17} />
              Export
            </button>
            <Link className="ops-primary-button" to="/orders/new">
              <Icon name="plus" size={18} />
              Create order
            </Link>
          </>
        }
      />
      <div className="admin-metrics four-metrics">
        <MetricCard
          label="Orders in view"
          value={scoped.length}
          note="Across the selected branch scope"
          icon="receipt"
        />
        <MetricCard
          label="In the care journey"
          value={
            scoped.filter(
              (row) => !['Delivered', 'Cancelled'].includes(row.status),
            ).length
          }
          note="Pending through out for delivery"
          icon="shirt"
          tone="pink"
        />
        <MetricCard
          label="Due today"
          value={
            scoped.filter(
              (row) =>
                row.dueDate === dayKey() &&
                !['Delivered', 'Cancelled'].includes(row.status),
            ).length
          }
          note="Keep these on schedule"
          icon="calendar"
        />
        <MetricCard
          label="Balance to collect"
          value={money(scoped.reduce((sum, row) => sum + orderDue(row), 0))}
          note="Cancelled orders are excluded"
          icon="wallet"
          tone="amber"
        />
      </div>
      <Panel
        title="Your order book"
        description={`${rows.length} matching orders · Sample data only`}
      >
        <div className="admin-toolbar">
          <SearchBox
            value={query}
            onChange={setQuery}
            label="Search orders"
            placeholder="Order, customer, service or mobile…"
          />
          <select
            aria-label="Filter order status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            {[
              'All',
              'Pending',
              'In progress',
              'Ready',
              'Out for delivery',
              'Delivered',
              'Cancelled',
            ].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
          <select
            aria-label="Filter handover mode"
            value={mode}
            onChange={(event) => setMode(event.target.value)}
          >
            <option value="All">All handover modes</option>
            <option>Pickup &amp; delivery</option>
            <option>Branch drop-off</option>
          </select>
          <button
            type="button"
            className="admin-text-button"
            onClick={() => {
              setQuery('')
              setStatus('All')
              setMode('All')
            }}
          >
            Reset filters
          </button>
        </div>
        <OrderTable orders={rows} />
      </Panel>
    </>
  )
}
