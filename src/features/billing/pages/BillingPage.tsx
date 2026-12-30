import { AdminSkeleton } from '@/components/admin/Primitives'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { AdminOrder } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  PageHeading,
  Panel,
  MetricCard,
  SearchBox,
  StatusBadge,
} from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { invoiceStatus, orderDue } from '@/features/orders/utils/orderPricing'
import { dayKey, displayDate, money } from '@/utils/date'
export function BillingPage() {
  const admin = useAdmin(),
    [query, setQuery] = useState(''),
    [status, setStatus] = useState('All'),
    [from, setFrom] = useState(''),
    [to, setTo] = useState('')
  const scoped = admin.state.orders.filter(
    (row) => admin.branchId === 'all' || row.branchId === admin.branchId,
  )
  const rows = scoped.filter(
    (row) =>
      `${row.id} ${row.invoiceNumber} ${row.snapshot.customer}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (status === 'All' || invoiceStatus(row) === status) &&
      (!from || dayKey(new Date(row.createdAt)) >= from) &&
      (!to || dayKey(new Date(row.createdAt)) <= to),
  )
  const columns: Column<AdminOrder>[] = [
    {
      key: 'invoice',
      label: 'Invoice',
      render: (row) => (
        <Link to={`/billing/${row.id}`} className="admin-record-link">
          <strong>{row.invoiceNumber || `Draft · ${row.id}`}</strong>
          <small>
            {row.id} · {displayDate(row.createdAt, true)}
          </small>
        </Link>
      ),
    },
    {
      key: 'customer',
      label: 'Billed to',
      render: (row) => (
        <span className="admin-cell-stack">
          <strong>{row.snapshot.customer}</strong>
          <small>{row.snapshot.branch}</small>
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => <StatusBadge status={invoiceStatus(row)} />,
    },
    {
      key: 'total',
      label: 'Total',
      sortValue: (row) => row.total,
      render: (row) => money(row.total),
    },
    {
      key: 'paid',
      label: 'Paid / refunded',
      render: (row) => (
        <span className="admin-cell-stack">
          <strong>{money(row.paid)}</strong>
          <small>{money(row.refunded)} refunded</small>
        </span>
      ),
    },
    {
      key: 'due',
      label: 'Outstanding',
      sortValue: orderDue,
      render: (row) => (
        <strong className={orderDue(row) ? 'admin-amount-due' : ''}>
          {money(orderDue(row))}
        </strong>
      ),
    },
    {
      key: 'action',
      label: 'Details',
      render: (row) => (
        <Link className="admin-text-button" to={`/billing/${row.id}`}>
          Open invoice
        </Link>
      ),
    },
  ]
  return (
    <>
      <PageHeading
        eyebrow="CLEAR BILLS. CONSIDERED COLLECTIONS."
        title="Billing, without the guesswork."
        description="Review draft invoices, recorded payments and outstanding balances."
        actions={
          <Link className="ops-primary-button" to="/payments/collections">
            Pending collections
          </Link>
        }
      />
      <div className="admin-metrics four-metrics">
        <MetricCard
          label="Invoices in view"
          value={admin.ordersLoading ? 'Loading…' : scoped.length}
          note="One invoice record per order"
          icon="receipt"
        />
        <MetricCard
          label="Draft invoices"
          value={admin.ordersLoading ? 'Loading…' : scoped.filter((row) => invoiceStatus(row) === 'Draft').length}
          note="Ready to issue"
          icon="edit"
          tone="pink"
        />
        <MetricCard
          label="Outstanding dues"
          value={admin.ordersLoading ? 'Loading…' : money(scoped.reduce((sum, row) => sum + orderDue(row), 0))}
          note="Voided orders excluded"
          icon="wallet"
          tone="amber"
        />
        <MetricCard
          label="Recorded refunds"
          value={admin.ordersLoading ? 'Loading…' : money(scoped.reduce((sum, row) => sum + row.refunded, 0))}
          note="Original method and wallet credits"
          icon="refresh"
        />
      </div>
      <Panel
        title="Invoice register"
        description={admin.ordersLoading ? '' : `${rows.length} matching invoices`}
      >
        <div className="admin-toolbar">
          <SearchBox
            value={query}
            onChange={setQuery}
            label="Search invoices"
            placeholder="Invoice, order or customer…"
          />
          <select
            aria-label="Filter invoice status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            {[
              'All',
              'Draft',
              'Unpaid',
              'Partially paid',
              'Paid',
              'Partially refunded',
              'Refunded',
              'Void',
            ].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
          <input type="date" aria-label="Booked from date (IST)" value={from} onChange={(event) => setFrom(event.target.value)} />
          <input type="date" aria-label="Booked through date (IST)" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} />
        </div>
        {admin.ordersError && <p role="alert" className="admin-form-error">{admin.ordersError}</p>}
        {admin.ordersLoading ? <AdminSkeleton variant="table" /> : <DataTable key={`${admin.branchId}-${query}-${status}-${from}-${to}`} rows={rows} columns={columns} label="Invoice register" />}
      </Panel>
    </>
  )
}
