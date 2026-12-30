import { AdminSkeleton } from '@/components/admin/Primitives'
import { orderOrigin, useOperationsRevision } from '@/features/admin/operations/store'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  PageHeading,
  Panel,
  SearchBox,
} from '@/components/admin/Primitives'
import { Icon } from '@/components/ui/Icon'
import { OrderTable } from '../components/OrderTable'
import { orderDue } from '../utils/orderPricing'
import { money, dayKey } from '@/utils/date'
import { exportCsv } from '@/utils/exportCsv'
import './orders.css'
const statuses = ['All', 'Pending', 'In progress', 'Ready', 'Out for delivery', 'Delivered', 'Cancelled', 'Rejected'] as const
function orderIstDay(value: string) {
  if (!value) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : dayKey(date)
}
export function OrdersPage() {
  useOperationsRevision()
  const [source, setSource] = useState('All'), [confirmation, setConfirmation] = useState('All')
  const admin = useAdmin(),
    [query, setQuery] = useState(''),
    [mode, setMode] = useState('All')
  const [params, setParams] = useSearchParams()
  const status = params.get('status') ?? 'All'
  const queue = params.get('queue') ?? 'all'
  const setFilter = (key: string, value: string) => {
    setParams((current) => {
      const next = new URLSearchParams(current)
      if (value === 'all' || value === 'All') next.delete(key)
      else next.set(key, value)
      return next
    }, { replace: true })
  }
  const scoped = admin.state.orders.filter(
    (row) => admin.branchId === 'all' || row.branchId === admin.branchId,
  )
  const rows = scoped.filter(
    (row) =>
      `${row.id} ${row.backendId ?? ''} ${row.orderNumber ?? ''} ${row.snapshot.customer} ${row.snapshot.branch} ${row.serviceName} ${row.snapshot.phone}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (status === 'All' || row.status === status) &&
      (mode === 'All' || row.mode === mode) &&
      (source === 'All' || orderOrigin(row.id, admin.state.orders.indexOf(row), row.status, row).source === source) &&
      (confirmation === 'All' || orderOrigin(row.id, admin.state.orders.indexOf(row), row.status, row).confirmation === confirmation) &&
      (queue !== 'today' || orderIstDay(row.createdAt) === dayKey()) &&
      (queue !== 'due' || (!!row.dueDate && orderIstDay(row.dueDate) === dayKey() && !['Delivered', 'Cancelled'].includes(row.status))) &&
      (queue !== 'bills' || orderDue(row) > 0),
  )
  return (
    <div className="admin-orders admin-orders-list">
      <PageHeading
        eyebrow=""
        title="Orders"
        description={admin.state.branches.find((branch) => branch.id === admin.branchId)?.name ?? 'All branches'}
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
      <div className="orders-metrics">
        {[
          ['Orders', admin.ordersLoading ? 'Loading…' : scoped.length],
          ['Active', admin.ordersLoading ? 'Loading…' : scoped.filter((row) => !['Delivered', 'Cancelled'].includes(row.status)).length],
          ['Due today', admin.ordersLoading ? 'Loading…' : scoped.filter((row) => !!row.dueDate && orderIstDay(row.dueDate) === dayKey() && !['Delivered', 'Cancelled'].includes(row.status)).length],
          ['Balance due', admin.ordersLoading ? 'Loading…' : money(scoped.reduce((sum, row) => sum + orderDue(row), 0))],
        ].map(([label, value]) => (
          <div className="orders-metric" key={label}>
            <span>{label}</span>
            <strong>{admin.ordersLoading ? <span className="admin-skeleton-bar value" role="status" aria-label={`Loading ${label}`} /> : value}</strong>
          </div>
        ))}
      </div>
      <Panel
        title="Order list"
        description={admin.ordersError || (admin.ordersLoading ? '' : `${rows.length} orders`)}
      >
        {admin.ordersError && <p className="admin-callout" role="alert">{admin.ordersError} <button type="button" className="admin-text-button" onClick={() => void admin.refreshOrders()}>Retry</button></p>}
        <div className="orders-status-tabs" role="group" aria-label="Filter order status">
          {statuses.map((value) => (
            <button
              type="button"
              key={value}
              aria-pressed={status === value}
              onClick={() => setFilter('status', value)}
            >
              {value}
              <span>{value === 'All' ? scoped.length : scoped.filter((row) => row.status === value).length}</span>
            </button>
          ))}
        </div>
        <div className="admin-toolbar orders-filters">
          <SearchBox
            value={query}
            onChange={setQuery}
            label="Search orders"
            placeholder="Order, customer, service or mobile…"
          />
          <select
            aria-label="Filter order queue"
            value={queue}
            onChange={(event) => setFilter('queue', event.target.value)}
          >
            <option value="all">All dates &amp; balances</option>
            <option value="today">Today’s orders</option>
            <option value="due">Due today</option>
            <option value="bills">Pending bills</option>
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
          <select aria-label="Filter order source" value={source} onChange={event => setSource(event.target.value)}><option value="All">All sources</option>{['Customer App', 'Rider Booking', 'Counter'].map(value => <option key={value}>{value}</option>)}</select>
          <select aria-label="Filter confirmation" value={confirmation} onChange={event => setConfirmation(event.target.value)}><option value="All">All confirmations</option><option>Unconfirmed</option><option>Confirmed</option></select>
          <button
            type="button"
            className="admin-text-button"
            onClick={() => {
              setQuery('')
              setParams({}, { replace: true })
              setMode('All')
              setSource('All')
              setConfirmation('All')
            }}
          >
            Reset filters
          </button>
        </div>
        {admin.ordersLoading ? <AdminSkeleton variant="table" /> : <OrderTable key={[admin.branchId, status, queue, query, mode, source, confirmation].join('|')} orders={rows} />}
      </Panel>
    </div>
  )
}
